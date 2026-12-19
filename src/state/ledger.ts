// runs/<night>/ledger.jsonl: one line per finished step, retry or model switch.
import { join } from "node:path";
import { appendJsonl, readJsonl } from "./files.ts";

export interface LedgerEntry {
  ts: string;
  night: string;
  unit: string;
  step: string;
  attempt: number;
  /** 1 unless a call is repeated after a provider error. */
  try: number;
  status: string;
  data: unknown;
}

export type NewLedgerEntry = Omit<LedgerEntry, "ts" | "try" | "data"> & Partial<Pick<LedgerEntry, "ts" | "try" | "data">>;

export function ledgerPath(runsDir: string, night: string): string {
  return join(runsDir, night, "ledger.jsonl");
}

export function readLedger(runsDir: string, night: string): LedgerEntry[] {
  return readJsonl<LedgerEntry>(ledgerPath(runsDir, night));
}

function keyOf(entry: Pick<LedgerEntry, "night" | "unit" | "step" | "attempt" | "try">): string {
  return JSON.stringify([entry.night, entry.unit, entry.step, entry.attempt, entry.try]);
}

/** Appends the line unless its (night, unit, step, attempt, try) is already there. True if appended. */
export function appendLedger(runsDir: string, entry: NewLedgerEntry): boolean {
  const line: LedgerEntry = {
    ts: entry.ts ?? new Date().toISOString(),
    night: entry.night,
    unit: entry.unit,
    step: entry.step,
    attempt: entry.attempt,
    try: entry.try ?? 1,
    status: entry.status,
    data: entry.data ?? {},
  };
  const key = keyOf(line);
  if (readLedger(runsDir, line.night).some((existing) => keyOf(existing) === key)) return false;
  appendJsonl(ledgerPath(runsDir, line.night), line);
  return true;
}
