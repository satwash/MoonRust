// Fills the night after the first pass: fuzz the passed ports, have the Porter fix what that finds, measure
// again, and retry units the provider blocked. Which step comes next is read from the ledger, so a restart
// runs no finished batch, attempt or bench again. See "Filling the night" in docs/ARCHITECTURE.md.
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { OmegaRuntime, ToolRegistry } from "@future-agi/omega-core";
import { defineWorkflow, inputStep, tool, toolStep } from "@future-agi/omega-core/framework";
import { AgentWorkflowRunner } from "@future-agi/omega-core/workflow";
import { atomicWrite, readIfExists, secretValues } from "../state/files.ts";
import { readLedger, type LedgerEntry } from "../state/ledger.ts";
import { startOf } from "../state/night.ts";
import { diffEvidence } from "../tools/evidence.ts";
import { appendOmegaEvent } from "../tools/omegaLog.ts";
import { episode, note, unitLines, unitState, type Episode, type UnitContext } from "./context.ts";
import { portStep } from "./port.ts";
import { benchStep, recordStep, rustAnything, verifyAttempt } from "./steps.ts";

/** The ledger unit of lines about the fill as a whole. */
export const FILL_UNIT = "_fill";
export const FINAL_BENCH_STEP = "bench-final";
/** What `--keep` changes: the cases, and the recording's count and hash of them. */
const KEPT_FILES = ["cases.jsonl", "recorded-from.json"];
const INPUTS_CAP = 600;

interface Fill {
  units: UnitContext[];
  stop: () => boolean;
  /** Milliseconds since the epoch. */
  deadline: number;
  /** Units a step of which could not be run: left for a later shift. */
  broken: Set<string>;
}

interface Batch {
  firstSeed: number;
  lastSeed?: number;
  kept?: number;
  inputs?: string;
}

const batchOf = (entry: LedgerEntry): Batch => entry.data as Batch;
const fuzzLines = (context: UnitContext): LedgerEntry[] => unitLines(context).filter((entry) => entry.step === "fuzz");

/** The batch that was started and has no result: the shift died in it. */
function pendingBatch(context: UnitContext): LedgerEntry | undefined {
  const lines = fuzzLines(context);
  const ended = new Set(lines.filter((entry) => entry.status !== "fuzzing").map((entry) => entry.attempt));
  return lines.find((entry) => !ended.has(entry.attempt));
}

const savedPath = (context: UnitContext, file: string): string => join(context.unitDir, "fuzz-saved", file);

function copy(from: string, to: string): void {
  const text = readIfExists(from);
  if (text !== undefined) atomicWrite(to, text);
}

function saveCases(context: UnitContext): void {
  for (const file of KEPT_FILES) copy(join(context.crateDir, file), savedPath(context, file));
}

/** Takes out the cases that no ledger line counts. */
function restoreCases(context: UnitContext): void {
  for (const file of KEPT_FILES) copy(savedPath(context, file), join(context.crateDir, file));
}

function caseCount(context: UnitContext): number {
  return (readIfExists(join(context.crateDir, "cases.jsonl")) ?? "").split("\n").filter(Boolean).length;
}

/** Runs one step as an Omega workflow. No journal or checkpoint: the ledger says what is done. */
async function omegaStep(context: UnitContext, id: string, run: () => unknown): Promise<void> {
  const tools = new ToolRegistry();
  tools.register(
    tool({
      name: "step",
      description: `Moonrust fill step ${id}`,
      inputSchema: {},
      annotations: { idempotent: true },
      execute: async () => {
        await run();
        return {};
      },
    }),
  );
  const steps = [inputStep(), toolStep(id, "step")];
  const { workflow } = defineWorkflow({ id: "moonrust-fill", name: "moonrust-fill", steps });
  const secrets = secretValues(context.env);
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools }),
    journal: false,
    onEvent: (event) => appendOmegaEvent(context.unitDir, event, secrets),
  });
  const result = await runner.run(workflow, { input: { unit: context.unit.id, night: context.night } });
  if (result.status === "failed") {
    const step = result.steps.find((entry) => entry.status === "failed");
    throw new Error(`${id}: ${step?.error ?? result.statusReason ?? "failed"}`);
  }
}

interface Round {
  cases: number;
  mismatches: unknown[];
  failed: number;
}

/** One `fuzz` round, or why it gave no result. */
async function fuzzRound(context: UnitContext, seed: number): Promise<Round | string> {
  const cases = String(context.config.fill.casesPerRound);
  const result = await rustAnything(context, "fuzz", ["--seed", String(seed), "--cases", cases, "--keep"]);
  const report = (result.report ?? {}) as { cases?: unknown; failed?: unknown; mismatches?: unknown };
  const mismatches = Array.isArray(report.mismatches) ? (report.mismatches as unknown[]) : [];
  const failed = typeof report.failed === "number" ? Math.max(report.failed, mismatches.length) : undefined;
  // A failing exit with nothing mismatched is not a clean round.
  if (typeof report.cases !== "number" || failed === undefined || (result.exitCode !== 0 && failed === 0)) {
    return `rust-anything fuzz, exit ${result.exitCode}: ${`${result.stdout}${result.stderr}`.slice(-2000)}`;
  }
  return { cases: report.cases, mismatches, failed };
}

function failingInputs(mismatches: unknown[]): string {
  const inputs = mismatches.map((item) => {
    const { fn, args } = (item ?? {}) as { fn?: unknown; args?: unknown };
    return JSON.stringify(args === undefined ? item : { fn, args });
  });
  return inputs.join(", ").slice(0, INPUTS_CAP);
}

/** Seeds only go up across the night. A batch that was cut off is replayed from its own first seed. */
function nextSeed(context: UnitContext): number {
  const lines = readLedger(context.runsDir, context.night).filter((entry) => entry.step === "fuzz");
  return 1 + Math.max(0, ...lines.map((entry) => batchOf(entry).lastSeed ?? 0));
}

/** Consecutive rounds on one unit until `end`, a mismatch, an error or STOP. */
async function fuzzBatch(context: UnitContext, stop: () => boolean, end: number): Promise<void> {
  const pending = pendingBatch(context);
  const batch = pending?.attempt ?? new Set(fuzzLines(context).map((entry) => entry.attempt)).size + 1;
  const firstSeed = pending ? batchOf(pending).firstSeed : nextSeed(context);
  if (pending === undefined) {
    saveCases(context);
    note(context, { step: "fuzz", attempt: batch, status: "fuzzing", data: { firstSeed } });
  }
  const started = Date.now();
  const before = caseCount(context);
  const until = Math.min(started + context.config.fill.batchSeconds * 1000, end);
  const total = { rounds: 0, freshCases: 0, mismatches: 0 };
  let seed = firstSeed;
  let inputs: string | undefined;
  let error: string | undefined;
  do {
    const round = await fuzzRound(context, seed);
    if (typeof round === "string") {
      error = round;
      restoreCases(context);
      break;
    }
    total.rounds += 1;
    total.freshCases += round.cases;
    total.mismatches += round.failed;
    if (round.failed > 0) inputs = failingInputs(round.mismatches);
    seed += 1;
  } while (total.mismatches === 0 && Date.now() < until && !stop());
  const found = total.mismatches > 0 ? "mismatch" : "done";
  const data = {
    firstSeed,
    // A failed round used its seed too.
    lastSeed: error === undefined ? seed - 1 : seed,
    ...total,
    kept: error === undefined ? Math.max(0, caseCount(context) - before) : 0,
    seconds: (Date.now() - started) / 1000,
    inputs,
    error,
  };
  note(context, { step: "fuzz", attempt: batch, try: 2, status: error === undefined ? found : "error", data });
}

/** A mismatch that no `reopen` line has answered yet. */
function unanswered(context: UnitContext): LedgerEntry | undefined {
  const answered = new Set(
    unitLines(context).filter((entry) => entry.step === "reopen").map((entry) => (entry.data as Episode).batch),
  );
  return fuzzLines(context).find((entry) => entry.status === "mismatch" && !answered.has(entry.attempt));
}

/** The number after the last attempt of this unit. */
function nextAttempt(context: UnitContext): number {
  const attempts = unitLines(context).map((entry) => Number(/^port-(\d+)$/.exec(entry.step)?.[1] ?? 0));
  return 1 + Math.max(0, ...attempts);
}

function reopen(context: UnitContext, attempt: number, data: Episode): void {
  note(context, { step: "reopen", attempt, status: "reopened", data });
}

/** New attempts for a mismatch, with the grouped mismatches as a failed diff gives them. */
async function reopenMismatch(context: UnitContext, found: LedgerEntry): Promise<void> {
  const { report } = await rustAnything(context, "diff");
  const { inputs } = batchOf(found);
  const attempt = nextAttempt(context);
  const last = attempt + context.config.porter.maxAttempts - 1;
  const evidence = report === undefined ? `Failing inputs: ${inputs}` : diffEvidence(report);
  reopen(context, attempt, { why: "mismatch", last, batch: found.attempt, inputs, evidence });
}

/** The blocked call was no attempt, so the new one does not count against the limit. */
function reopenBlocked(context: UnitContext): void {
  const earlier = episode(context);
  const attempt = nextAttempt(context);
  const last = (earlier?.last ?? context.config.porter.maxAttempts) + 1;
  const why = earlier?.why ?? "provider";
  reopen(context, attempt, { why, last, batch: earlier?.batch, inputs: earlier?.inputs });
}

/** True while a unit has a mismatch or a reopened run of attempts that is not recorded. */
function hasWork(context: UnitContext): boolean {
  if (unanswered(context)) return true;
  const open = episode(context);
  return open !== undefined && !unitLines(context).some((entry) => entry.step === "record" && entry.attempt === open.first);
}

/** The next step of a unit that `hasWork`. */
async function advance(context: UnitContext, deadline: number): Promise<void> {
  const found = unanswered(context);
  if (found) return omegaStep(context, "reopen", () => reopenMismatch(context, found));
  const { first } = episode(context) as Episode & { first: number };
  const lines = unitLines(context);
  const has = (step: string, status?: string): boolean =>
    lines.some((entry) => entry.step === step && (status === undefined || entry.status === status));
  const { status } = unitState(context);
  if (status === "open") {
    let attempt = first;
    while (has(`verify-${attempt}`)) attempt += 1;
    if (has(`port-${attempt}`, "done")) {
      return omegaStep(context, `verify-${attempt}`, () => verifyAttempt(context, attempt));
    }
    // The Porter is not left running past the deadline.
    const { porter } = context.config;
    const timeoutSeconds = Math.min(porter.timeoutSeconds, Math.max(1, Math.ceil((deadline - Date.now()) / 1000)));
    const limited = { ...context, config: { ...context.config, porter: { ...porter, timeoutSeconds } } };
    return omegaStep(context, `port-${attempt}`, () => portStep(limited, attempt));
  }
  const measured = lines.some((entry) => entry.step === "bench" && entry.attempt === first);
  if (status === "passed" && !measured) return omegaStep(context, "bench", () => benchStep(context, first));
  return omegaStep(context, "record", () => recordStep(context, first));
}

/** When a unit the provider blocked is to be tried again; undefined for any other unit. */
function retryAt(context: UnitContext): number | undefined {
  if (unitState(context).status !== "blocked") return undefined;
  const line = unitLines(context).findLast((entry) => entry.status === "blocked") as LedgerEntry;
  return Date.parse(line.ts) + context.config.fill.providerRetrySeconds * 1000;
}

const passed = (context: UnitContext): boolean => unitState(context).status === "passed";
const fuzzable = (context: UnitContext): boolean =>
  passed(context) && !fuzzLines(context).some((entry) => entry.status === "error");

/** The time the last benches took, with a margin: fuzzing ends that long before the deadline. */
function benchMilliseconds(units: UnitContext[]): number {
  return units.filter(passed).reduce((sum, context) => {
    const line = unitLines(context).findLast((entry) => entry.step === "bench");
    return sum + ((line?.data as { seconds?: number } | undefined)?.seconds ?? 0) * 1500;
  }, 0);
}

/** `note` for the fill as a whole. */
const atFill = (context: UnitContext): UnitContext => ({ ...context, unit: { ...context.unit, id: FILL_UNIT } });

/** Waiting for a retry time, with a line often enough that the watchdog does not call it stuck. */
async function waitUntil(fill: Fill, context: UnitContext, time: number): Promise<void> {
  const earlier = readLedger(context.runsDir, context.night).filter((entry) => entry.step === "wait").length;
  const data = { until: new Date(time).toISOString() };
  note(atFill(context), { step: "wait", attempt: earlier + 1, status: "waiting", data });
  const end = Math.min(time, Date.now() + context.config.fill.batchSeconds * 1000);
  while (Date.now() < end && !fill.stop()) await sleep(Math.max(0, Math.min(1000, end - Date.now())));
}

const usable = (fill: Fill): UnitContext[] => fill.units.filter((context) => !fill.broken.has(context.unit.id));

/** Runs one thing for one unit; a failure sets that unit aside and not the others' night. */
async function attemptFor(fill: Fill, context: UnitContext, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`shift: fill: unit ${context.unit.id}: ${reason}`);
    fill.broken.add(context.unit.id);
    const earlier = unitLines(context).filter((entry) => entry.step === "error").length;
    note(context, { step: "error", try: earlier + 1, status: "error", data: { reason: reason.slice(0, 2000) } });
  }
}

/** One step of the fill. False when nothing is left to do. */
async function turn(fill: Fill): Promise<boolean> {
  const units = usable(fill);
  const open = units.find(hasWork);
  if (open) {
    await attemptFor(fill, open, () => advance(open, fill.deadline));
    return true;
  }
  const due = units.find((context) => (retryAt(context) ?? Infinity) <= Date.now());
  if (due) {
    await attemptFor(fill, due, () => omegaStep(due, "reopen", () => reopenBlocked(due)));
    return true;
  }
  const end = fill.deadline - benchMilliseconds(units);
  // The least fuzzed first, so that the units take turns.
  const [next] = units.filter(fuzzable).sort((a, b) => fuzzLines(a).length - fuzzLines(b).length);
  if (next && Date.now() < end) {
    await attemptFor(fill, next, () => omegaStep(next, "fuzz", () => fuzzBatch(next, fill.stop, end)));
    return true;
  }
  const [blocked] = units
    .flatMap((context) => {
      const at = retryAt(context);
      return at !== undefined && at < end ? [{ context, at }] : [];
    })
    .sort((a, b) => a.at - b.at);
  if (!blocked) return false;
  await waitUntil(fill, blocked.context, blocked.at);
  return true;
}

/** Why the fill ended. `nothing`: there was nothing more to do before the deadline. */
async function loop(fill: Fill): Promise<"stop" | "deadline" | "nothing"> {
  for (;;) {
    if (fill.stop()) return "stop";
    if (Date.now() >= fill.deadline) return "deadline";
    if (!(await turn(fill))) break;
  }
  // Out of fuzzing time, or nothing was ever left to fuzz.
  return usable(fill).some(fuzzable) ? "deadline" : "nothing";
}

/** Once more for each passed unit, just before the deadline. */
async function finalBenches(fill: Fill): Promise<void> {
  for (const context of usable(fill).filter(passed)) {
    if (fill.stop()) return;
    const bench = (): Promise<void> => benchStep(context, 1, FINAL_BENCH_STEP);
    await attemptFor(fill, context, () => omegaStep(context, FINAL_BENCH_STEP, bench));
  }
}

/** False when a unit's step could not be run: a later shift takes it up again. */
export async function runFill(units: UnitContext[], stop: () => boolean): Promise<boolean> {
  const [first] = units;
  if (first === undefined) return true;
  // Before anything else reads a case file, and even with no time left.
  for (const context of units) if (pendingBatch(context)) restoreCases(context);
  const { runsDir, night, config } = first;
  const seconds = config.watchdog.nightBudgetSeconds - config.fill.reportReserveSeconds;
  const deadline = startOf(runsDir, night, new Date()).getTime() + seconds * 1000;
  if (stop() || Date.now() >= deadline) return true;
  const fill: Fill = { units, stop, deadline, broken: new Set() };
  const whole = atFill(first);
  const run = unitLines(whole).filter((entry) => entry.step === "fill").length + 1;
  note(whole, { step: "fill", attempt: run, status: "filling", data: { deadline: new Date(deadline).toISOString() } });
  const why = await loop(fill);
  // "nothing" with a passed unit left is a unit whose fuzz failed: it is still measured.
  if (why !== "stop") await finalBenches(fill);
  note(whole, { step: "fill-end", attempt: run, status: "done", data: { why } });
  return fill.broken.size === 0;
}
