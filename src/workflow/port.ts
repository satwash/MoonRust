// The `port-n` step: the Porter, its provider retries, the guard and the ledger.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { recordedDecision } from "../agents/shiftLead.ts";
import { fileSha256, secretValues } from "../state/files.ts";
import { readLedger } from "../state/ledger.ts";
import { checkChanges, snapshotOnce, type Snapshot } from "../tools/guard.ts";
import { logLines, porterEnv, preparePorterHome, quotaGone, renderPrompt, runPorter, type PorterCall, type PorterHome } from "../tools/porter.ts";
import { porterLogPath } from "../tools/porterLog.ts";
import { stopRecorded } from "../tools/processes.ts";
import {
  baselinePath,
  episode,
  guardTarget,
  note,
  porterCargoHome,
  unitLines,
  unitState,
  type UnitContext,
} from "./context.ts";

/** The files the recording was made from, relative to the targets repo. */
function originalFiles(context: UnitContext): string {
  const path = join(context.crateDir, "recorded-from.json");
  const recorded = JSON.parse(readFileSync(path, "utf8")) as { file_sha256?: Record<string, string> };
  const files = Object.keys(recorded.file_sha256 ?? {});
  if (files.length === 0) throw new Error(`porter: ${path} names no original files`);
  return files.map((file) => join(context.unit.repo, file)).join("`, `");
}

/** The latest evidence before this attempt: a failed verify's, or what the fill found on fresh inputs. */
function failureBefore(context: UnitContext, attempt: number): string {
  const evidenceOf = (data: unknown): string | undefined => (data as { evidence?: string }).evidence;
  const line = unitLines(context).findLast(
    (entry) => /^(verify-\d+|reopen)$/.test(entry.step) && entry.attempt <= attempt && evidenceOf(entry.data),
  );
  if (line === undefined) return "";
  const head =
    line.step === "reopen"
      ? "The port passed the recorded cases, but fresh inputs found differences; they are in cases.jsonl now."
      : "The previous attempt did not pass.";
  return `${head} What verify found:\n\n${evidenceOf(line.data)}`;
}

/** The Shift Lead's hint, for the attempt it decided on. */
function hintFor(context: UnitContext, attempt: number): string {
  const hint = attempt === 3 ? recordedDecision(unitLines(context))?.hint : undefined;
  return hint ? `\n\nHint from the Shift Lead: ${hint}` : "";
}

function renderTask(context: UnitContext, attempt: number): string {
  return renderPrompt(readFileSync(join(context.root, "prompts", "porter.md"), "utf8"), {
    unit: context.unit.id,
    attempt: String(attempt),
    lastAttempt: String(episode(context)?.last ?? context.config.porter.maxAttempts),
    originalFiles: originalFiles(context),
    crateDir: context.crate,
    failure: `${failureBefore(context, attempt)}${hintFor(context, attempt)}`,
  });
}

/** Moves the wrapper's refused calls from the crate into the ledger. */
function moveRefusals(context: UnitContext, home: PorterHome, step: string, attempt: number): void {
  const lines = logLines(home.refusedLog, context.crateDir);
  if (lines.length > 0) {
    const name = `${step}.refused`;
    const earlier = unitLines(context).filter((entry) => entry.step === name).length;
    const data = { lines: lines.slice(0, 50), count: lines.length };
    note(context, { step: name, attempt, try: earlier + 1, status: "refused", data });
  }
  rmSync(home.refusedLog, { force: true });
}

interface Attempt {
  attempt: number;
  step: string;
  task: string;
  baseline: Snapshot;
  /** Provider errors so far; also how far the retry schedule has got, after a kill too. */
  failed: number;
}

/** One Tirion run with everything written before it and collected after it. */
async function callPorter(context: UnitContext, at: Attempt, model: string): Promise<{ call: PorterCall; violations: string[] }> {
  const { config, unit, night } = context;
  const home = preparePorterHome({ ...context, porter: config.porter });
  const call = await runPorter({
    program: context.porterProgram,
    porter: config.porter,
    sessionId: `porter-${night}-${unit.id}-a${at.attempt}`,
    task: at.task,
    model,
    targetsDir: context.targetsDir,
    env: porterEnv(config.porter.env, context.env, home),
    home,
    pidFile: join(context.unitDir, "porter.pid"),
    log: {
      path: porterLogPath(context.unitDir, at.attempt),
      secrets: secretValues(context.env),
      portSha: fileSha256(join(context.crateDir, "src", "port.rs")),
    },
  });
  moveRefusals(context, home, at.step, at.attempt);
  // Also after a failed call: Tirion may have edited files before the error.
  const violations = checkChanges(at.baseline, guardTarget(context)).map(({ path, reason }) => `${path} ${reason}`);
  return { call, violations };
}

/** The models whose quota is used up, as any unit of this night found it. */
function modelsGone(context: UnitContext): Set<string> {
  const lines = readLedger(context.runsDir, context.night).filter((entry) => entry.status === "quota");
  return new Set(lines.map((entry) => (entry.data as { model: string }).model));
}

function noteModelGone(context: UnitContext, at: Attempt, model: string, reason: string): void {
  if (modelsGone(context).has(model)) return;
  const name = `${at.step}.quota`;
  const earlier = unitLines(context).filter((entry) => entry.step === name).length;
  note(context, { step: name, attempt: at.attempt, try: earlier + 1, status: "quota", data: { model, reason } });
}

/** The failed calls of this attempt that used this model. */
function failedOn(context: UnitContext, step: string, model: string): number {
  const retries = unitLines(context).filter((entry) => entry.step === step && entry.status === "retry");
  return retries.filter((entry) => (entry.data as { model: string }).model === model).length;
}

/** Writes the line for one call. True when the same attempt has to be tried again. */
function settle(context: UnitContext, at: Attempt, model: string, call: PorterCall, violations: string[]): boolean {
  const { fallbackModel, providerBackoffSeconds } = context.config.porter;
  const line = { step: at.step, attempt: at.attempt, try: at.failed + 1 };
  const data = { model, ...call, hookMissing: undefined };
  const end = (status: string, reason?: string): false => {
    note(context, { ...line, status, data: { ...data, reason } });
    return false;
  };
  const { providerError } = call;
  const gone = providerError !== undefined && quotaGone(providerError, context.config.watchdog.nightBudgetSeconds);
  // Before the guard's verdict: a parked unit's quota is just as used up.
  if (gone) noteModelGone(context, at, model, providerError);
  if (violations.length > 0) return end("parked", `guard: ${violations.slice(0, 10).join("; ")}`);
  if (call.hookMissing) return end("parked", "the Porter used tools but its hook logged none of them");
  if (providerError === undefined) return end("done");
  // The primary model's calls, then as many on the fallback. A used-up quota ends a model's turn at once.
  const spent = gone || failedOn(context, at.step, model) >= providerBackoffSeconds.length;
  if (spent && model === fallbackModel) return end("blocked", `provider: ${providerError}`);
  note(context, { ...line, status: "retry", data });
  return true;
}

/** Waits and picks the model for the next call. */
async function nextModel(context: UnitContext, at: Attempt): Promise<string> {
  const { model, fallbackModel, providerBackoffSeconds } = context.config.porter;
  const spent = modelsGone(context).has(model) || failedOn(context, at.step, model) > providerBackoffSeconds.length;
  const next = spent ? fallbackModel : model;
  const failed = failedOn(context, at.step, next);
  if (failed > 0) await sleep((providerBackoffSeconds[failed - 1] ?? 0) * 1000);
  if (!spent) return model;
  const data = { from: model, to: fallbackModel };
  note(context, { step: `${at.step}.switch`, attempt: at.attempt, status: "switch", data });
  return fallbackModel;
}

/** Does nothing when the unit already passed, was parked or is blocked, or this attempt already ran. */
export async function portStep(context: UnitContext, attempt: number): Promise<void> {
  const step = `port-${attempt}`;
  const done = unitLines(context).some((entry) => entry.step === step && entry.status === "done");
  if (done || unitState(context).status !== "open") return;
  const session = `porter-${context.night}-${context.unit.id}`;
  await stopRecorded(join(context.unitDir, "porter.pid"), session);
  const baseline = snapshotOnce(baselinePath(context, attempt), guardTarget(context), porterCargoHome(context));
  const task = renderTask(context, attempt);
  let again = true;
  while (again) {
    const failed = unitLines(context).filter((entry) => entry.step === step && entry.status === "retry").length;
    const at = { attempt, step, task, baseline, failed };
    const model = await nextModel(context, at);
    const { call, violations } = await callPorter(context, at, model);
    again = settle(context, at, model, call, violations);
  }
}
