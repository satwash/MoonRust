// The report's three views of the night, built only from the workflow definition and the ledger: the
// graph with each step's mark, who did what, and what a restart reused or ran again.
import { workflowToMermaid } from "@future-agi/omega-core";
import { CALL_STATUS } from "../agents/watchman.ts";
import type { LedgerEntry } from "../state/ledger.ts";
import { stepIds, unitDefinition } from "../workflow/graph.ts";

/** Lines written in the middle of a step: they say nothing about how it ended. */
const INTERIM = ["retry", "switch", "refused", "quota", "reopened", CALL_STATUS];
const MARKS: Record<string, string> = { done: "passed", passed: "passed", parked: "parked", blocked: "blocked", failed: "failed" };

/** How the step ended, from its own lines. */
export function stepMark(lines: LedgerEntry[], step: string): string {
  const own = lines.filter((entry) => entry.step === step);
  const ended = own.findLast((entry) => !INTERIM.includes(entry.status));
  if (ended) return MARKS[ended.status] ?? ended.status;
  return own.length > 0 ? "not finished" : "not run";
}

export function workflowGraph(lines: LedgerEntry[], maxAttempts: number): string {
  const workflow = unitDefinition(maxAttempts);
  const ids = stepIds(maxAttempts);
  const nodes = workflow.nodes.map((node) =>
    ids.includes(node.id) ? { ...node, label: `${node.id}: ${stepMark(lines, node.id)}` } : node,
  );
  return workflowToMermaid({ ...workflow, nodes });
}

/** `port-2.switch` and `port-2` are both attempt 2 of `port`. */
function stepAndAttempt({ step, attempt }: LedgerEntry): { name: string; attempt: number } {
  const [base = step] = step.split(".");
  const numbered = /^(.*)-(\d+)$/.exec(base);
  if (numbered) return { name: numbered[1] as string, attempt: Number(numbered[2]) };
  return { name: base, attempt };
}

/** Who did the work of one attempt, from the lines it left. */
function actor(unit: string, name: string, lines: LedgerEntry[]): string {
  if (unit === "_watchdog") return "Watchdog";
  if (lines.some((entry) => entry.status === CALL_STATUS)) return "Watchman (model)";
  // A port step writes a line only after it has run Tirion, answered or not.
  if (name === "port") return "Tirion (model)";
  return ["fetch", "verify", "bench", "bench-final", "fuzz"].includes(name) ? "tool, no model" : "Omega step";
}

const UNIT_NAMES: Record<string, string> = { _watchdog: "watchdog", _report: "report", _fill: "fill" };

function groupBy<K>(lines: LedgerEntry[], key: (entry: LedgerEntry) => K): Map<K, LedgerEntry[]> {
  const groups = new Map<K, LedgerEntry[]>();
  for (const entry of lines) groups.set(key(entry), [...(groups.get(key(entry)) ?? []), entry]);
  return groups;
}

interface Branch {
  text: string;
  children?: Branch[];
}

function draw(branches: Branch[], indent = ""): string[] {
  return branches.flatMap(({ text, children = [] }, index) => {
    const last = index === branches.length - 1;
    return [`${indent}${last ? "└─" : "├─"} ${text}`, ...draw(children, `${indent}${last ? "   " : "│  "}`)];
  });
}

/** unit → step → attempt. A `resume` line is bookkeeping, shown in the restart table instead. */
export function whoDidWhat(night: string, ledger: LedgerEntry[]): string[] {
  const work = ledger.filter((entry) => entry.step !== "resume");
  const units = [...groupBy(work, (entry) => entry.unit)].map(([unit, unitLines]) => ({
    text: UNIT_NAMES[unit] ?? unit,
    children: [...groupBy(unitLines, (entry) => stepAndAttempt(entry).name)].map(([name, stepLines]) => ({
      text: name,
      children: [...groupBy(stepLines, (entry) => stepAndAttempt(entry).attempt)].map(([attempt, lines]) => {
        const statuses = lines.filter((entry) => entry.status !== CALL_STATUS).map((entry) => entry.status);
        return { text: `attempt ${attempt}: ${statuses.join(", ") || "called"} · ${actor(unit, name, lines)}` };
      }),
    })),
  }));
  return [`night ${night}`, ...draw(units)];
}

interface Resume {
  /** Its place among the unit's lines. */
  at: number;
  resumedAt: string[];
  reused: string[];
}

function cell(step: string, lines: LedgerEntry[], resume: Resume, until: number): string {
  if (resume.reused.includes(step)) return "reused";
  const own = (from: number, to: number): LedgerEntry[] => lines.slice(from, to).filter((entry) => entry.step === step);
  const before = own(0, resume.at);
  const after = own(resume.at + 1, until);
  if (before.some((entry) => !INTERIM.includes(entry.status))) return "reused";
  if (resume.resumedAt.includes(step)) return "ran again";
  if (after.length === 0) return "not run";
  return before.length > 0 ? "ran again" : "ran after";
}

/**
 * One column per resume. `reused`: its result was kept. `ran again`: in flight or next when the shift
 * died. `ran after`: first run, after the restart.
 */
export function restartTable(unitLines: LedgerEntry[], maxAttempts: number): string[] {
  const resumes = unitLines.flatMap((entry, at): Resume[] =>
    entry.step === "resume" ? [{ at, ...(entry.data as Omit<Resume, "at">) }] : [],
  );
  if (resumes.length === 0) return [];
  const heads = resumes.map((_, index) => `resume ${index + 1}`);
  const rows = stepIds(maxAttempts).map((step) => {
    const cells = resumes.map((resume, index) => cell(step, unitLines, resume, resumes[index + 1]?.at ?? unitLines.length));
    return `| ${step} | ${cells.join(" | ")} |`;
  });
  return [`| Step | ${heads.join(" | ")} |`, `| --- |${" --- |".repeat(resumes.length)}`, ...rows];
}
