// Supervises the shift process. Rules only, no model: see "Watchmen" and "Orphans" in docs/ARCHITECTURE.md.
//
// What the shift can rely on: it is started as `node src/shift.ts --night <id>` in its own process
// group; exit 0 means the night is done (or that it saw STOP); anything else is a crash.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadConfig, type Config, type WatchdogConfig } from "./config.ts";
import { sonarGate } from "./proof.ts";
import { writeMorningReport } from "./report/morning.ts";
import { appendJsonl, secretValues } from "./state/files.ts";
import { appendLedger, readLedger, type LedgerEntry } from "./state/ledger.ts";
import { finishNight, openNight, type Night } from "./state/night.ts";
import { machineState } from "./tools/machine.ts";
import { recordPid, stopRecorded, terminate } from "./tools/processes.ts";

export const WATCHDOG_UNIT = "_watchdog";
/** Ledger statuses of lines written in the middle of a step. STOP does not count them as a finished step. */
export const INTERIM_STATUSES = ["retry", "switch", "refused", "call", "resumed", "reopened", "fuzzing", "filling", "waiting"];
const MAX_RESTARTS = 3;

export interface WatchdogOptions {
  root: string;
  config: Config;
  /** The shift's command line, without `--night`. */
  shift?: string[];
  pollMs?: number;
  graceMs?: number;
  /** Aborted when the watchdog itself is told to stop. */
  signal?: AbortSignal;
}

export type Outcome = "finished" | "stopped" | "budget" | "gave-up" | "interrupted";

export interface WatchdogResult {
  night?: string;
  outcome: Outcome;
  restarts: number;
}

/** Why supervision of one shift process ended. */
type Cause = "exit" | "stuck" | "budget" | "stop" | "interrupted";
type End = "finished" | "stopped" | "budget" | "interrupted" | "crashed";

interface Context {
  root: string;
  runsDir: string;
  stopFile: string;
  limits: WatchdogConfig;
  night: Night;
  command: string[];
  pollMs: number;
  graceMs: number;
  signal?: AbortSignal;
}

interface Watch {
  pid: number;
  lines: number;
  progressAt: number;
  beatAt?: number;
  /** Finished steps when STOP was first seen. */
  stepsAtStop?: number;
  stopDeadline?: number;
}

const shiftPidFile = (context: Context): string => join(context.runsDir, context.night.night, "shift.pid");

async function stopPorters(context: Context): Promise<void> {
  const nightDir = join(context.runsDir, context.night.night);
  for (const entry of readdirSync(nightDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    await stopRecorded(join(nightDir, entry.name, "porter.pid"), context.night.night, context.graceMs);
  }
}

/** A shift or Porter left by a `kill -9` must be gone before another starts. */
async function stopOrphans(context: Context): Promise<void> {
  await stopRecorded(shiftPidFile(context), context.night.night, context.graceMs);
  await stopPorters(context);
}

function shiftEntries(context: Context): LedgerEntry[] {
  return readLedger(context.runsDir, context.night.night).filter((entry) => entry.unit !== WATCHDOG_UNIT);
}

function beat(context: Context, watch: Watch, last: LedgerEntry | undefined): void {
  const now = Date.now();
  if (watch.beatAt !== undefined && now - watch.beatAt < context.limits.heartbeatSeconds * 1000) return;
  watch.beatAt = now;
  appendJsonl(join(context.runsDir, context.night.night, "heartbeat.jsonl"), {
    ts: new Date(now).toISOString(),
    pid: watch.pid,
    // The last finished step, and how long ago it finished.
    unit: last?.unit ?? null,
    step: last?.step ?? null,
    elapsedSeconds: Math.round((now - watch.progressAt) / 1000),
    ...machineState(context.root),
  });
}

/** True once the step that was running when STOP appeared has finished and the grace time is over. */
function stopDue(context: Context, watch: Watch, entries: LedgerEntry[]): boolean {
  if (!existsSync(context.stopFile)) return false;
  const steps = entries.filter((entry) => !INTERIM_STATUSES.includes(entry.status)).length;
  watch.stepsAtStop ??= steps;
  if (steps > watch.stepsAtStop) watch.stopDeadline ??= Date.now() + context.graceMs;
  return watch.stopDeadline !== undefined && Date.now() >= watch.stopDeadline;
}

/** One look at the running shift; a cause means it must be stopped. */
function inspect(context: Context, watch: Watch): Cause | undefined {
  const entries = shiftEntries(context);
  if (entries.length !== watch.lines) {
    watch.lines = entries.length;
    watch.progressAt = Date.now();
  }
  beat(context, watch, entries.at(-1));
  const { limits, night, signal } = context;
  if (signal?.aborted) return "interrupted";
  if (Date.now() - night.startedAt.getTime() >= limits.nightBudgetSeconds * 1000) return "budget";
  if (Date.now() - watch.progressAt >= limits.stuckStepSeconds * 1000) return "stuck";
  return stopDue(context, watch, entries) ? "stop" : undefined;
}

/** Starts one shift and watches it until it exits or has to be stopped. Leaves nothing running. */
async function superviseShift(context: Context): Promise<{ cause: Cause; exitCode: number | null }> {
  const [program = "", ...args] = context.command;
  const child = spawn(program, [...args, "--night", context.night.night], {
    cwd: context.root,
    detached: true,
    stdio: "inherit",
  });
  const state: { done: boolean; exitCode: number | null } = { done: false, exitCode: null };
  const exited = new Promise<void>((resolve) => {
    const end = (exitCode: number | null): void => {
      Object.assign(state, { done: true, exitCode });
      resolve();
    };
    child.once("exit", end);
    child.once("error", (error) => {
      console.error(`watchdog: cannot start the shift: ${error.message}`);
      end(null);
    });
  });
  const pid = child.pid;
  let cause: Cause | undefined;
  if (pid !== undefined) {
    try {
      recordPid(shiftPidFile(context), pid);
      const watch: Watch = { pid, lines: shiftEntries(context).length, progressAt: Date.now() };
      while (!state.done && cause === undefined) {
        cause = inspect(context, watch);
        if (cause === undefined) await Promise.race([exited, sleep(context.pollMs)]);
      }
    } finally {
      // The whole group, also after a normal exit or an error here: nothing may stay behind.
      await terminate(-pid, context.graceMs);
      rmSync(shiftPidFile(context), { force: true });
    }
  }
  await exited;
  return { cause: cause ?? "exit", exitCode: state.exitCode };
}

function judge(context: Context, cause: Cause, exitCode: number | null): End {
  if (cause === "budget" || cause === "interrupted") return cause;
  if (existsSync(context.stopFile)) return "stopped";
  return cause === "exit" && exitCode === 0 ? "finished" : "crashed";
}

function note(context: Context, step: string, attempt: number, status: string, data: unknown = {}): void {
  const night = context.night.night;
  appendLedger(context.runsDir, { night, unit: WATCHDOG_UNIT, step, attempt, status, data });
}

/** Runs one shift from start to end, with its ledger lines. */
async function launch(context: Context): Promise<End> {
  await stopOrphans(context);
  const earlier = readLedger(context.runsDir, context.night.night).filter((entry) => entry.step === "shift-start");
  const number = earlier.length + 1;
  note(context, "shift-start", number, "started");
  const { cause, exitCode } = await superviseShift(context);
  await stopPorters(context);
  const end = judge(context, cause, exitCode);
  note(context, "shift-exit", number, end, { cause, exitCode });
  return end;
}

export async function runWatchdog(options: WatchdogOptions): Promise<WatchdogResult> {
  const { root, config, signal, pollMs = 1000, graceMs = 10_000 } = options;
  const stopFile = join(root, config.watchdog.stopFile);
  if (existsSync(stopFile)) return { outcome: "stopped", restarts: 0 };
  const runsDir = join(root, config.runsDir);
  const context: Context = {
    root,
    runsDir,
    stopFile,
    limits: config.watchdog,
    night: openNight(runsDir, config.watchdog.nightBudgetSeconds),
    command: options.shift ?? [process.execPath, join(root, "src", "shift.ts")],
    pollMs,
    graceMs,
    signal,
  };
  const night = context.night.night;
  // For `npm run plug`, which only signals processes named in a pid file.
  const pidFile = join(runsDir, night, "watchdog.pid");
  recordPid(pidFile, process.pid);
  try {
    const result = await supervise(context);
    // Also when the shift could not: on a spent budget, or after too many crashes.
    await renderReport(root, night, config);
    return result;
  } finally {
    rmSync(pidFile, { force: true });
  }
}

/** The morning report from the ledger as it stands. No model is called. */
async function renderReport(root: string, night: string, config: Config): Promise<void> {
  try {
    const runsDir = join(root, config.runsDir);
    const sonar = await sonarGate(root);
    writeMorningReport({ runsDir, night, config, secrets: secretValues(process.env), sonar });
  } catch (error) {
    console.error(`watchdog: report: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Runs shifts until one ends the night, or too many have crashed. */
async function supervise(context: Context): Promise<WatchdogResult> {
  const { runsDir } = context;
  const night = context.night.night;
  for (let restarts = 0; ; restarts += 1) {
    const end = await launch(context);
    if (end === "finished" || end === "budget") {
      finishNight(runsDir, night, end === "finished" ? "completed" : "budget");
      return { night, outcome: end, restarts };
    }
    if (end !== "crashed") return { night, outcome: end, restarts };
    if (restarts === MAX_RESTARTS) return { night, outcome: "gave-up", restarts };
  }
}

const EXIT_CODES: Record<Outcome, number> = { finished: 0, stopped: 0, budget: 0, "gave-up": 1, interrupted: 130 };

export async function main(root: string, shift?: string[]): Promise<number> {
  const config = loadConfig(join(root, "moonrust.config.json"));
  const script = join(root, "src", "shift.ts");
  if (shift === undefined && !existsSync(script)) {
    console.error("watchdog: src/shift.ts does not exist yet");
    return 1;
  }
  // The shift has its own process group, so Ctrl-C does not reach it: stop it from here.
  const controller = new AbortController();
  const interrupt = (): void => controller.abort();
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const name of signals) process.on(name, interrupt);
  try {
    const result = await runWatchdog({ root, config, shift, signal: controller.signal });
    console.log(`watchdog: night ${result.night ?? "(none)"}: ${result.outcome}, ${result.restarts} restarts`);
    return EXIT_CODES[result.outcome];
  } finally {
    for (const name of signals) process.off(name, interrupt);
  }
}

if (import.meta.main) {
  process.exitCode = await main(join(import.meta.dirname, ".."));
}
