// What a night's ledger says, as data. The morning report and the Reporter get their numbers from here.
import { CALL_STATUS } from "../agents/watchman.ts";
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
  /** Times it was resumed from its checkpoint. */
  resumes: number;
  porterModelRequests: number;
  watchmanModelCalls: number;
}

export interface NightFacts {
  night: string;
  units: UnitFacts[];
  counts: { units: number; passed: number; parked: number; blocked: number; unfinished: number };
  /** Times the watchdog started the shift again. */
  restarts: number;
  porterModelRequests: number;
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

function porterRequests(lines: LedgerEntry[]): number {
  return lines
    .filter((entry) => isPortStep(entry.step))
    .reduce((sum, entry) => sum + Number(dataOf(entry)["modelRequests"] ?? 0), 0);
}

function unitFacts(unit: string, lines: LedgerEntry[]): UnitFacts {
  const record = lines.find((entry) => entry.step === "record");
  const verified = lines.filter((entry) => /^verify-\d+$/.test(entry.step));
  const cases = dataOf(verified.findLast((entry) => dataOf(entry)["cases"] !== undefined))["cases"] as Data | undefined;
  const lastError = lines.findLast((entry) => entry.step === "error");
  return {
    unit,
    verdict: record ? String(dataOf(record)["verdict"]) : "NOT FINISHED",
    reason: (dataOf(record ?? lastError)["reason"] as string | undefined) ?? undefined,
    casesPassed: cases?.["passed"] as number | undefined,
    casesTotal: cases?.["total"] as number | undefined,
    attempts: verified.length,
    speed: speedRows(dataOf(lines.find((entry) => entry.step === "bench"))["report"]),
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

export function nightFacts(night: string, ledger: LedgerEntry[], configured: string[]): NightFacts {
  const units = unitIds(ledger, configured).map((unit) =>
    unitFacts(unit, ledger.filter((entry) => entry.unit === unit)),
  );
  const verdict = (start: string): number => units.filter((unit) => unit.verdict.startsWith(start)).length;
  return {
    night,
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
