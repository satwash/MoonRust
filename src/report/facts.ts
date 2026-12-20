// What a night's ledger says, as data. The morning report and the Reporter get their numbers from here.
import { CALL_STATUS } from "../agents/watchman.ts";
import { duration } from "../show/text.ts";
import type { LedgerEntry } from "../state/ledger.ts";

export interface SpeedRow {
  fn: string;
  cases: string;
  originalNs: string;
  rustNs: string;
  speedup: string;
}

export interface UnitFacts {
  unit: string;
  verdict: string;
  reason?: string | undefined;
  /** From the last verify that compared anything. */
  casesPassed?: number | undefined;
  casesTotal?: number | undefined;
  /** Attempts that were verified. */
  attempts: number;
  speed: SpeedRow[];
  /** Whether the port is worth it, per call on the recorded cases. */
  worthIt: string;
  /** Times it was resumed from its checkpoint. */
  resumes: number;
  porterModelRequests: number;
  watchmanModelCalls: number;
}

/** The work after the first pass. */
export interface FillFacts {
  /** From the first fill line to the last line of the night's work. */
  hours: string;
  fuzzRounds: number;
  freshCases: number;
  mismatches: number;
  fixesPassed: number;
  verdictChanges: string[];
  /** Units on which `fuzz` itself failed, so they were not fuzzed further. */
  fuzzFailed: string[];
  /** Cases to add to a unit's `expectedCases` before another night. */
  casesKept: { unit: string; kept: number }[];
  /** How the last fill ended; absent when it was cut off. */
  ended?: string | undefined;
}

/** How long things took, from the ledger. A value the ledger does not hold is absent. */
export interface NightTimes {
  /** From the first shift start to the last line of the night's work. */
  nightLength?: string | undefined;
  /** The Porter's runs, added up. */
  timeSpentPorting?: string | undefined;
  /** The fuzz batches, added up. */
  timeSpentFuzzing?: string | undefined;
}

export interface NightFacts {
  night: string;
  times: NightTimes;
  /** Absent when the fill did not run. */
  fill?: FillFacts | undefined;
  units: UnitFacts[];
  counts: { units: number; passed: number; parked: number; blocked: number; unfinished: number };
  /** Times the watchdog started the shift again. */
  restarts: number;
  porterModelRequests: number;
  /** Calls in the ledger so far, the whole night. */
  watchmanModelCalls: number;
}

type Data = Record<string, unknown>;
const dataOf = (entry: LedgerEntry | undefined): Data => (entry?.data ?? {}) as Data;
const isPortStep = (step: string): boolean => /^port-\d+$/.test(step);
const rounded = (value: unknown, places: number): string => (typeof value === "number" ? value.toFixed(places) : "MISSING");

/** The rows of `rust-anything bench --json`. */
function speedRows(report: unknown): SpeedRow[] {
  if (!Array.isArray(report)) return [];
  return (report as Data[]).map((row) => ({
    fn: String(row?.["fn"] ?? "MISSING"),
    cases: String(row?.["cases"] ?? "MISSING"),
    originalNs: rounded(row?.["original_ns"], 1),
    rustNs: rounded(row?.["rust_ns"], 1),
    speedup: rounded(row?.["speedup"], 2),
  }));
}

/** KEEP below 1.1 everywhere, faster from 1.2 somewhere. Judged on the unrounded `bench` numbers. */
function worthIt(verdict: string, report: unknown): string {
  if (!verdict.startsWith("PASSED")) return "not proven";
  const rows = Array.isArray(report) ? (report as Data[]) : [];
  const speeds = rows.map((row) => row?.["speedup"]).filter((value): value is number => typeof value === "number");
  if (speeds.some((speed) => speed >= 1.2)) {
    return `faster (${Math.min(...speeds).toFixed(2)}× to ${Math.max(...speeds).toFixed(2)}×)`;
  }
  if (speeds.length === 0 || speeds.length < rows.length) return "MISSING (no speed recorded)";
  return speeds.every((speed) => speed < 1.1) ? "KEEP the original" : "no clear gain";
}

function porterRequests(lines: LedgerEntry[]): number {
  return lines
    .filter((entry) => isPortStep(entry.step))
    .reduce((sum, entry) => sum + Number(dataOf(entry)["modelRequests"] ?? 0), 0);
}

const foundMismatch = (entry: LedgerEntry): boolean =>
  (entry.step === "fuzz" && entry.status === "mismatch") || (entry.step === "reopen" && dataOf(entry)["why"] === "mismatch");

/** Set when a mismatch came after the last verdict and no verify has passed since. */
function unfixed(lines: LedgerEntry[]): string | undefined {
  const at = lines.findLastIndex(foundMismatch);
  const settled = (entry: LedgerEntry): boolean => entry.step === "record" || entry.status === "passed";
  if (at < 0 || lines.slice(at + 1).some(settled)) return undefined;
  return `fresh inputs found mismatches that are not fixed: ${String(dataOf(lines[at])["inputs"] ?? "MISSING")}`;
}

function unitFacts(unit: string, lines: LedgerEntry[]): UnitFacts {
  const record = lines.findLast((entry) => entry.step === "record");
  const open = unfixed(lines);
  const verified = lines.filter((entry) => /^verify-\d+$/.test(entry.step));
  const cases = dataOf(verified.findLast((entry) => dataOf(entry)["cases"] !== undefined))["cases"] as Data | undefined;
  const lastError = lines.findLast((entry) => entry.step === "error");
  const recorded = record ? String(dataOf(record)["verdict"]) : "NOT FINISHED";
  const verdict = open ? "PARKED" : recorded;
  const bench = dataOf(lines.findLast((entry) => entry.step === "bench" || entry.step === "bench-final"))["report"];
  return {
    unit,
    verdict,
    reason: open ?? (dataOf(record ?? lastError)["reason"] as string | undefined),
    casesPassed: cases?.["passed"] as number | undefined,
    casesTotal: cases?.["total"] as number | undefined,
    attempts: verified.length,
    speed: speedRows(bench),
    worthIt: worthIt(verdict, bench),
    resumes: lines.filter((entry) => entry.step === "resume").length,
    porterModelRequests: porterRequests(lines),
    watchmanModelCalls: lines.filter((entry) => entry.status === CALL_STATUS).length,
  };
}

/** The units of the config first, then any other the ledger names. "_" is the spine's own. */
export function unitIds(ledger: LedgerEntry[], configured: string[]): string[] {
  const seen = ledger.map((entry) => entry.unit).filter((unit) => !unit.startsWith("_"));
  return [...new Set([...configured, ...seen])];
}

/** Passing verifies of attempts that a mismatch started. */
function fixesPassed(lines: LedgerEntry[]): number {
  let fixing = false;
  let fixes = 0;
  for (const entry of lines) {
    if (entry.step === "reopen") fixing = dataOf(entry)["why"] === "mismatch";
    if (fixing && entry.status === "passed" && entry.step.startsWith("verify-")) fixes += 1;
  }
  return fixes;
}

/** The lines about the work itself, not about watching or reporting it. */
const workLines = (ledger: LedgerEntry[]): LedgerEntry[] =>
  ledger.filter((entry) => entry.unit !== "_report" && entry.unit !== "_watchdog");

/** The sum of `data.seconds`, one per group. Absent when there is no group, or one has no time: no partial sum. */
function totalSeconds(lines: LedgerEntry[], group: (entry: LedgerEntry) => string): number | undefined {
  const times = new Map<string, unknown>();
  for (const entry of lines) times.set(group(entry), dataOf(entry)["seconds"] ?? times.get(group(entry)));
  const values = [...times.values()];
  if (values.length === 0 || !values.every((value) => typeof value === "number")) return undefined;
  return values.reduce<number>((sum, value) => sum + (value as number), 0);
}

function nightTimes(ledger: LedgerEntry[]): NightTimes {
  const start = ledger.find((entry) => entry.step === "shift-start");
  const last = workLines(ledger).at(-1);
  const length = start && last ? (Date.parse(last.ts) - Date.parse(start.ts)) / 1000 : undefined;
  // Every call of the Porter is its own line; a fuzz batch is a start line and a result line.
  const porting = totalSeconds(
    ledger.filter((entry) => isPortStep(entry.step)),
    (entry) => `${entry.unit} ${entry.step} ${entry.try}`,
  );
  const fuzzing = totalSeconds(
    ledger.filter((entry) => entry.step === "fuzz"),
    (entry) => `${entry.unit} ${entry.attempt}`,
  );
  const text = (seconds: number | undefined): string | undefined => (seconds === undefined ? undefined : duration(seconds));
  return { nightLength: text(length), timeSpentPorting: text(porting), timeSpentFuzzing: text(fuzzing) };
}

function fillFacts(ledger: LedgerEntry[], units: UnitFacts[]): FillFacts | undefined {
  const start = ledger.find((entry) => entry.step === "fill");
  if (start === undefined) return undefined;
  const work = workLines(ledger);
  const seconds = (Date.parse(work.at(-1)?.ts ?? start.ts) - Date.parse(start.ts)) / 1000;
  const of = (unit: string): LedgerEntry[] => ledger.filter((entry) => entry.unit === unit);
  const total = (lines: LedgerEntry[], key: string): number =>
    lines.filter((entry) => entry.step === "fuzz").reduce((sum, entry) => sum + Number(dataOf(entry)[key] ?? 0), 0);
  const end = ledger.findLast((entry) => entry.step === "fill" || entry.step === "fill-end");
  return {
    hours: (seconds / 3600).toFixed(2),
    fuzzRounds: total(ledger, "rounds"),
    freshCases: total(ledger, "freshCases"),
    mismatches: total(ledger, "mismatches"),
    fixesPassed: units.reduce((sum, { unit }) => sum + fixesPassed(of(unit)), 0),
    verdictChanges: units.flatMap(({ unit, verdict }) => {
      const first = dataOf(of(unit).find((entry) => entry.step === "record"))["verdict"];
      return first === undefined || first === verdict ? [] : [`${unit}: ${String(first)} → ${verdict}`];
    }),
    fuzzFailed: units.flatMap(({ unit }) => (of(unit).some((entry) => entry.step === "fuzz" && entry.status === "error") ? [unit] : [])),
    casesKept: units.flatMap(({ unit }) => {
      const kept = total(of(unit), "kept");
      return kept > 0 ? [{ unit, kept }] : [];
    }),
    ended: end?.step === "fill-end" ? String(dataOf(end)["why"]) : undefined,
  };
}

export function nightFacts(night: string, ledger: LedgerEntry[], configured: string[]): NightFacts {
  const units = unitIds(ledger, configured).map((unit) =>
    unitFacts(unit, ledger.filter((entry) => entry.unit === unit)),
  );
  const verdict = (start: string): number => units.filter((unit) => unit.verdict.startsWith(start)).length;
  return {
    night,
    times: nightTimes(ledger),
    fill: fillFacts(ledger, units),
    units,
    counts: {
      units: units.length,
      passed: verdict("PASSED"),
      parked: verdict("PARKED"),
      blocked: verdict("BLOCKED"),
      unfinished: verdict("NOT FINISHED"),
    },
    restarts: Math.max(0, ledger.filter((entry) => entry.step === "shift-start").length - 1),
    porterModelRequests: porterRequests(ledger),
    watchmanModelCalls: ledger.filter((entry) => entry.status === CALL_STATUS).length,
  };
}
