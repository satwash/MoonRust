// Runs the Porter: one headless Tirion call that writes port.rs. See "Orphans", "Guards" and
// "Provider errors" in docs/ARCHITECTURE.md. The retries, the guard and the ledger are in workflow/port.ts.
import { copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { CommandSubagentRunner } from "@future-agi/omega-core/subagents";
import { LocalSandbox } from "@future-agi/omega-core";
import type { PorterConfig } from "../config.ts";
import { atomicWrite, readIfExists } from "../state/files.ts";
import { openPorterLog } from "./porterLog.ts";
import { writePorterWrapper } from "./porterWrapper.ts";

/** Provider-retry lines on stderr, with no tool call between them, after which Tirion is stopped. */
export const RETRY_LIMIT = 5;
const PROVIDER_ERROR =
  /provider was being retried|provider's last refusal|provider (?:error|at capacity)|\b(?:408|429|500|502|503|504|529)\b|rate.?limit|quota|overloaded|high demand|request timed out/i;

const UNIT_SECONDS: Record<string, number> = { h: 3600, m: 60, s: 1, ms: 0.001 };

/** The delay in "Please retry in 18h28m36.07s", or 0 when the error names none. */
function retryDelaySeconds(error: string): number {
  const delay = /retry in ([\d.hms]+)/i.exec(error)?.[1] ?? "";
  // Number, unit, number, unit, ..., rest. Splitting on the units cannot backtrack.
  const parts = delay.split(/(ms|h|m|s)/);
  let seconds = 0;
  for (let at = 1; at < parts.length; at += 2) seconds += Number(parts[at - 1]) * (UNIT_SECONDS[parts[at] ?? ""] ?? 0);
  return seconds;
}

/** True when waiting cannot help tonight: the daily quota is used up, or the named delay outlasts the night. */
export function quotaGone(error: string, nightBudgetSeconds: number): boolean {
  // Not "daily": Tirion's advice after a per-minute limit can speak of the daily reset too.
  return /per[ _-]?day/i.test(error) || retryDelaySeconds(error) > nightBudgetSeconds;
}

/** Fills `{{name}}` placeholders. Values are not expanded again; an unknown name is an error. */
export function renderPrompt(template: string, values: Record<string, string>): string {
  return template.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`porter: unknown placeholder {{${name}}}`);
    return value;
  });
}

/** `MOONRUST_PORTER_CMD` replaces the Tirion program; a `.mjs` or `.js` file is run with Node. */
export function porterProgram(root: string, env: NodeJS.ProcessEnv): string[] {
  const replacement = env["MOONRUST_PORTER_CMD"];
  if (!replacement) return ["tirion"];
  const path = replacement.includes("/") ? resolve(root, replacement) : replacement;
  return /\.[cm]?js$/.test(path) ? [process.execPath, path] : [path];
}

export interface PorterHomeOptions {
  root: string;
  porter: PorterConfig;
  targetsDir: string;
  crateDir: string;
  /** Absolute path of the real rust-anything. */
  rustAnything: string;
}

export interface PorterHome {
  homeDir: string;
  binDir: string;
  hooksFile: string;
  hookLog: string;
  /** In the crate, because the Porter's sandbox cannot write to the home. */
  refusedLog: string;
}

const quote = (value: string): string => `'${value.replaceAll("'", String.raw`'\''`)}'`;

/** Writes the settings, the hook and the wrapper. Done before every run. */
export function preparePorterHome(options: PorterHomeOptions): PorterHome {
  const { root, porter, targetsDir, crateDir, rustAnything } = options;
  const homeDir = join(root, porter.homeDir);
  const binDir = join(homeDir, "bin");
  const hooksFile = join(homeDir, "hooks.json");
  const hookLog = join(homeDir, "hook-log.jsonl");
  const refusedLog = join(crateDir, ".rust-anything", "porter-refused.log");
  mkdirSync(join(homeDir, "config"), { recursive: true });
  copyFileSync(join(root, porter.settings), join(homeDir, "config", "user-settings.toml"));

  const hook = join(homeDir, "porter-hook.mts");
  const hookSettings = join(homeDir, "porter-hook.json");
  atomicWrite(hook, readFileSync(join(import.meta.dirname, "porterHook.ts"), "utf8"));
  atomicWrite(hookSettings, JSON.stringify({ targetsDir, crateDir, logFile: hookLog }));
  const command = `${[process.execPath, hook].map(quote).join(" ")} || exit 2`;
  const hooks = { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command }] }] };
  atomicWrite(hooksFile, JSON.stringify({ hooks }));

  writePorterWrapper({ binDir, realBin: rustAnything, crateDir, logFile: refusedLog });
  return { homeDir, binDir, hooksFile, hookLog, refusedLog };
}

/** Exactly the variables named in the config, with the Porter's own home and PATH. */
export function porterEnv(names: string[], env: NodeJS.ProcessEnv, home: PorterHome): Record<string, string> {
  const userHome = env["HOME"] ?? "";
  const own: Record<string, string> = {
    PATH: `${home.binDir}:${env["PATH"] ?? ""}`,
    TIRION_HOME: home.homeDir,
    CARGO_HOME: env["CARGO_HOME"] ?? join(userHome, ".cargo"),
    RUSTUP_HOME: env["RUSTUP_HOME"] ?? join(userHome, ".rustup"),
  };
  const entries = names.map((name) => [name, own[name] ?? env[name]] as const);
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry[1] !== undefined));
}

/** The log lines of a hook or wrapper. Not read through a symlink, which could name any file. */
export function logLines(path: string, folder: string): string[] {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || !realpathSync(path).startsWith(`${realpathSync(folder)}${sep}`)) return [];
  return (readIfExists(path) ?? "").split("\n").filter((line) => line !== "");
}

export interface PorterRun {
  program: string[];
  porter: PorterConfig;
  sessionId: string;
  task: string;
  model: string;
  targetsDir: string;
  env: Record<string, string>;
  home: PorterHome;
  pidFile: string;
  /** Where stderr is copied, live, and what to redact from it. */
  log: { path: string; secrets: string[]; portSha?: string };
}

export interface PorterCall {
  exitCode: number;
  /** Tirion's outcome, `stopped` when we stopped it, or `no-result`. */
  outcome: string;
  modelRequests: number | null;
  seconds: number;
  toolCalls: number;
  /** Set when the call failed because of the provider, which is not an attempt. */
  providerError?: string;
  error?: string;
  /** The hook refused these calls. */
  refusals: string[];
  /** Tools were called but the hook logged none of them. */
  hookMissing: boolean;
}

export function porterArgs(run: PorterRun): string[] {
  const { porter, sessionId, model, home, targetsDir } = run;
  const args = [
    ...["--prompt", "-", "--session-id", sessionId, "--resume-existing", "--format", "result-json"],
    ...["--timeout", String(porter.timeoutSeconds), "--max-model-requests", String(porter.maxModelRequests)],
    ...["--access", "auto", "--no-subagents", "--hooks-config", home.hooksFile, "-C", targetsDir],
  ];
  // Only this flag changes the model of a resumed session.
  if (model !== porter.model) args.push("--build-base-model", model);
  return args;
}

// Records the PID, which `exec` keeps, then drops what the sandbox adds to the environment.
const TRAMPOLINE =
  'echo "$$" >"$1" || exit 126; shift; unset TMPDIR TMP TEMP PWD OLDPWD SHLVL _OMEGA_SBX_REAP_ID; exec "$@"';

/**
 * Follows stderr line by line: counts tool calls and provider retries, and stops a Tirion that the
 * provider keeps waiting. `end` must be called when the run is over.
 */
function stderrWatch(firstReplySeconds: number, stop: () => void) {
  const state = { toolLines: 0, retries: 0, stopped: undefined as string | undefined };
  let partial = "";
  const giveUp = (why: string): void => {
    state.stopped ??= why;
    stop();
  };
  const silence = setTimeout(() => giveUp(`stopped: no tool call within ${firstReplySeconds} s`), firstReplySeconds * 1000);
  const end = (): void => clearTimeout(silence);
  const line = (text: string): void => {
    if (text.startsWith("tool:")) {
      end();
      state.toolLines += 1;
      state.retries = 0;
    } else if (text.startsWith("tirion: provider retry")) {
      state.retries += 1;
      if (state.retries === RETRY_LIMIT) giveUp(`stopped after ${RETRY_LIMIT} provider retries: ${text}`);
    }
  };
  const push = (chunk: string): void => {
    const lines = `${partial}${chunk}`.split("\n");
    partial = lines.pop() ?? "";
    lines.forEach(line);
  };
  return { state, push, end };
}

interface TirionReport {
  outcome?: { status?: string; reason?: string };
  error?: string;
  tools?: { calls?: number };
  model_steps?: number;
  usage?: { turn?: { provider_request_attempts?: number } };
}

/** The one JSON object `--format result-json` prints. */
function parseReport(stdout: string): TirionReport | undefined {
  const lines = stdout.trim().split("\n");
  for (const text of [stdout, lines.at(-1) ?? ""]) {
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === "object" && value !== null && "outcome" in value) return value as TirionReport;
    } catch {
      // Not this one.
    }
  }
  return undefined;
}

interface Ending {
  /** Why we stopped Tirion, if we did. */
  stopped: string | undefined;
  timedOut: boolean;
  toolCalls: number;
  report: TirionReport | undefined;
}

/** Why a call is a provider error, or undefined for an ordinary attempt. */
function providerError({ stopped, timedOut, toolCalls, report }: Ending): string | undefined {
  if (stopped !== undefined) return stopped;
  if (report === undefined) return timedOut && toolCalls === 0 ? "no reply before the time limit" : undefined;
  const { status, reason } = report.outcome ?? {};
  const failed = status === "cancelled" || status === "failed";
  if (failed && PROVIDER_ERROR.test(report.error ?? "")) return report.error;
  if (toolCalls > 0) return undefined;
  if (status === "incomplete" && reason === "recovery_exhausted") return "empty reply from the model";
  // The run was ended before the model ever answered: a request that timed out.
  if (failed && report.model_steps === 0) return report.error ?? "no reply from the model";
  return undefined;
}

const refusalOf = (line: string): string[] => {
  const entry = JSON.parse(line) as { tool?: string; allowed?: boolean; reason?: string };
  return entry.allowed === false ? [`${entry.tool}: ${entry.reason}`] : [];
};

/** Runs Tirion once. Throws only when the command cannot be run at all. */
export async function runPorter(run: PorterRun): Promise<PorterCall> {
  const { home, porter, pidFile } = run;
  const logged = logLines(home.hookLog, home.homeDir).length;
  const controller = new AbortController();
  mkdirSync(join(pidFile, ".."), { recursive: true });
  const watch = stderrWatch(porter.firstReplySeconds, () => controller.abort());
  const log = openPorterLog({ ...run.log, model: run.model, sessionId: run.sessionId });
  const running = new CommandSubagentRunner().run({
    task: run.task,
    stdin: run.task,
    profile: {
      id: "porter",
      name: "porter",
      runtime: "code-agent",
      command: "/bin/sh",
      args: ["-c", TRAMPOLINE, "porter", pidFile, ...run.program, ...porterArgs(run)],
    },
    sandbox: new LocalSandbox({ mode: "local", root: run.targetsDir, inheritEnv: false }),
    env: run.env,
    // Tirion has its own limit; this one is for a Tirion that does not come back.
    timeoutMs: (porter.timeoutSeconds + 60) * 1000,
    signal: controller.signal,
    onStderrChunk: (chunk) => {
      log.push(chunk);
      watch.push(chunk);
    },
  });
  const result = await running.finally(() => {
    watch.end();
    log.end();
  });
  rmSync(pidFile, { force: true });
  if (result.exitCode === 126 || result.exitCode === 127) {
    throw new Error(`porter: cannot run ${run.program.join(" ")}: ${result.stderr.slice(-500)}`);
  }

  const lines = logLines(home.hookLog, home.homeDir).slice(logged);
  const report = parseReport(result.stdout);
  const { stopped, toolLines } = watch.state;
  const toolCalls = Math.max(report?.tools?.calls ?? 0, toolLines);
  const provider = providerError({ stopped, timedOut: result.timedOut, toolCalls, report });
  const noResult = report === undefined ? result.stderr.slice(-500) : undefined;
  return {
    exitCode: result.exitCode,
    outcome: stopped !== undefined ? "stopped" : (report?.outcome?.status ?? "no-result"),
    modelRequests: report?.usage?.turn?.provider_request_attempts ?? report?.model_steps ?? null,
    seconds: Math.round(result.durationMs / 100) / 10,
    toolCalls,
    providerError: provider,
    error: (report?.error ?? noResult)?.slice(0, 1000),
    refusals: lines.flatMap(refusalOf),
    hookMissing: toolCalls > 0 && lines.length === 0,
  };
}
