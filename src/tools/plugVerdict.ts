// PASS or FAIL for a pulled plug, from the night's ledger and logs. Pure reading: nothing is written.
import { join } from "node:path";
import { readIfExists, readJsonl } from "../state/files.ts";
import type { LedgerEntry } from "../state/ledger.ts";
import { omegaLogPath } from "./omegaLog.ts";
import { porterLogPath } from "./porterLog.ts";

/** What was true when the plug was pulled. */
export interface PlugRecord {
  ts: string;
  night: string;
  unit: string;
  attempt: number;
  sessionId: string;
  ledgerLines: number;
  lastKey: string | null;
  portSha256: string | null;
  portLines: number | null;
  pids: { watchdog: number; shift: number; porter: number };
  launchd: boolean;
}

export interface PlugVerdict {
  pass: boolean;
  /** Why it failed; empty on a pass. */
  reasons: string[];
}

/** The ledger line a resumed night is waited for: a unit's, not the watchdog's or a model switch. */
export function nextUnitLine(ledger: LedgerEntry[], record: PlugRecord): LedgerEntry | undefined {
  const bookkeeping = (step: string): boolean => step === "resume" || step.endsWith(".switch") || step.endsWith(".call");
  return ledger.slice(record.ledgerLines).find((entry) => entry.unit !== "_watchdog" && !bookkeeping(entry.step));
}

/** The ledger keys that appear twice. */
export function duplicates(ledger: LedgerEntry[]): string[] {
  const seen = new Set<string>();
  const twice: string[] = [];
  for (const { unit, step, attempt, try: number } of ledger) {
    const key = `${unit} ${step} attempt ${attempt} try ${number}`;
    if (seen.has(key)) twice.push(key);
    seen.add(key);
  }
  return twice;
}

interface OmegaLine {
  ts: string;
  kind: string;
  resumedAt?: string[];
}

function omegaResume(unitDir: string, record: PlugRecord): string | undefined {
  const step = `port-${record.attempt}`;
  const started = readJsonl<OmegaLine>(omegaLogPath(unitDir)).find(
    (event) => event.kind === "workflow.started" && Date.parse(event.ts) > Date.parse(record.ts),
  );
  if (started === undefined) return "Omega did not start the workflow again";
  if (started.resumedAt?.includes(step)) return undefined;
  return `Omega did not resume at ${step} (resumed at ${started.resumedAt?.join(", ") ?? "MISSING"})`;
}

const HEADER = /=== try: time ([^,]+), model [^,]+, session ([^,]+), (new|resumed) ===$/;
const PORT_SHA = /^\S+ port\.rs sha256 ([0-9a-f]{64})$/;

/** The Porter's first try after the plug: same session, and port.rs as it was left. */
function porterResume(unitDir: string, record: PlugRecord): string[] {
  const lines = (readIfExists(porterLogPath(unitDir, record.attempt)) ?? "").split("\n");
  const at = lines.findIndex((line) => Date.parse(HEADER.exec(line)?.[1] ?? "") > Date.parse(record.ts));
  const [, , session, state] = HEADER.exec(lines[at] ?? "") ?? [];
  if (session === undefined) return ["the Porter was not started again"];
  const reasons: string[] = [];
  if (session !== record.sessionId || state !== "resumed") {
    reasons.push(`the Porter did not resume session ${record.sessionId} (got ${session}, ${state})`);
  }
  const sha = PORT_SHA.exec(lines[at + 1] ?? "")?.[1];
  if (sha === undefined || record.portSha256 === null) reasons.push("port.rs sha256 is MISSING");
  else if (sha !== record.portSha256) reasons.push("port.rs changed between the kill and the resumed Porter");
  return reasons;
}

/** The five checks of a resumed night. */
export function judgePlug(nightDir: string, record: PlugRecord, ledger: LedgerEntry[]): PlugVerdict {
  const unitDir = join(nightDir, record.unit);
  const reasons: string[] = [];
  if (nextUnitLine(ledger, record) === undefined) reasons.push("no new ledger line after the plug");
  const starts = ledger.filter((entry) => entry.step === "shift-start").length;
  if (starts < 2) reasons.push(`${starts} shift-start lines, at least 2 needed`);
  reasons.push(...duplicates(ledger).map((key) => `duplicate ledger line: ${key}`));
  const omega = omegaResume(unitDir, record);
  if (omega !== undefined) reasons.push(omega);
  reasons.push(...porterResume(unitDir, record));
  return { pass: reasons.length === 0, reasons };
}
