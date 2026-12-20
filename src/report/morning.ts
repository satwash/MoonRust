// Renders runs/<night>/MORNING_REPORT.md from the ledger; its Proof section also reads the night's other
// files (`src/proof.ts`). No number comes from anywhere else.
import { join } from "node:path";
import { recordedSummary } from "../agents/reporter.ts";
import { recordedDecision, SHIFT_LEAD_STEP } from "../agents/shiftLead.ts";
import type { Config } from "../config.ts";
import { buildProof, renderMarkdown } from "../proof.ts";
import { redactKeys, writeRunFile } from "../state/files.ts";
import { readLedger, type LedgerEntry } from "../state/ledger.ts";
import { nightFacts, type NightFacts, type UnitFacts } from "./facts.ts";
import { restartTable, whoDidWhat, workflowGraph } from "./trace.ts";

export function reportPath(runsDir: string, night: string): string {
  return join(runsDir, night, "MORNING_REPORT.md");
}

/** One line, safe inside a table cell. */
const flat = (text: string): string => text.replaceAll(/\s+/g, " ").replaceAll("|", "\\|").trim();

function summaryLines(ledger: LedgerEntry[]): string[] {
  const saved = recordedSummary(ledger);
  if (saved?.summary) return [saved.summary, "", "_Written by the Reporter (model); its numbers were checked against the ledger._"];
  if (saved === undefined) return ["_No summary: the Reporter was not asked._"];
  // A rejected summary's number stays in the ledger and out of the report.
  if (ledger.some((entry) => entry.step === "reporter" && entry.status === "rejected")) {
    return ["_No summary: the Reporter's text was rejected (empty, too long, or with a number that is not in the ledger)._"];
  }
  return [`_No summary: ${flat(saved.reason ?? "MISSING")}_`];
}

const casesText = ({ casesPassed, casesTotal }: UnitFacts): string =>
  casesTotal === undefined ? "not recorded" : `${casesPassed}/${casesTotal}`;

function unitTable({ units }: NightFacts): string[] {
  return [
    "| Unit | Verdict | Worth it | Cases passed/total | Attempts verified | Resumes | Porter model requests | Watchman calls |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...units.map(
      (unit) =>
        `| ${unit.unit} | ${unit.verdict} | ${unit.worthIt} | ${casesText(unit)} | ${unit.attempts} | ${unit.resumes} | ${unit.porterModelRequests} | ${unit.watchmanModelCalls} |`,
    ),
    "",
    "\"Worth it\" is per call, measured on the recorded cases, not in an application.",
  ];
}

/** Why each unit ended as it did; a blocked one keeps its provider error as evidence. */
function reasons({ units }: NightFacts): string[] {
  return units.map((unit) => {
    const label = unit.verdict.startsWith("BLOCKED") ? "error evidence: " : "";
    return `- **${unit.unit}: ${unit.verdict}.** ${label}${flat(unit.reason ?? "no reason recorded")}`;
  });
}

function speedTable({ units }: NightFacts): string[] {
  const rows = units.flatMap((unit) =>
    unit.speed.map(
      (row) => `| ${unit.unit} | \`${row.fn}\` | ${row.cases} | ${row.originalNs} | ${row.rustNs} | ${row.speedup}× |`,
    ),
  );
  if (rows.length === 0) return ["No speed was recorded: only a unit that passes is benchmarked."];
  return [
    "| Unit | Function | Cases | Original ns/call | Rust ns/call | Speedup |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ];
}

function shiftLeadNotes(facts: NightFacts, ledger: LedgerEntry[]): string[] {
  const notes = facts.units.flatMap((unit) => {
    const made = recordedDecision(ledger.filter((entry) => entry.unit === unit.unit && entry.step === SHIFT_LEAD_STEP));
    if (!made) return [];
    const hint = made.hint ? ` Hint: ${flat(made.hint)}` : "";
    return [`- **${unit.unit}: ${made.decision}.** ${flat(made.reasoning)}${hint}`];
  });
  return notes.length > 0 ? notes : ["The Shift Lead was not needed."];
}

function restarts(facts: NightFacts, ledger: LedgerEntry[], maxAttempts: number): string[] {
  const tables = facts.units.flatMap((unit) => {
    const table = restartTable(ledger.filter((entry) => entry.unit === unit.unit), maxAttempts);
    return table.length > 0 ? ["", `### ${unit.unit}`, "", ...table] : [];
  });
  const head = `Shift restarts: ${facts.restarts}.`;
  if (tables.length === 0) return [head, "No unit was resumed from a checkpoint."];
  const key =
    "`reused`: the earlier result was kept. `ran again`: in flight or next when the shift died. `ran after`: first run after the resume.";
  return [head, key, ...tables];
}

/** The same values the Reporter is given; one the ledger does not hold has no line. */
function timeLines({ times }: NightFacts): string[] {
  const named: [string, string | undefined][] = [
    ["Night length", times.nightLength],
    ["Time spent porting", times.timeSpentPorting],
    ["Time spent fuzzing", times.timeSpentFuzzing],
  ];
  return named.flatMap(([name, value]) => (value === undefined ? [] : [`- ${name}: ${value}`]));
}

const ENDINGS: Record<string, string> = {
  deadline: "It ran until the fill deadline.",
  stop: "It was ended by the STOP file.",
  nothing: "It ended early: nothing was left to do before the deadline.",
};

function fillLines({ fill, counts }: NightFacts): string[] {
  if (fill === undefined) return ["The fill did not run."];
  const ended = fill.ended === undefined ? "It did not record its end." : (ENDINGS[fill.ended] ?? fill.ended);
  const idle = fill.ended === "nothing" && fill.fuzzRounds === 0 && fill.verdictChanges.length === 0;
  if (idle && counts.passed === 0) {
    return ["Nothing to fill: no unit had passed and none could be retried after a provider error."];
  }
  const found =
    fill.mismatches === 0
      ? "No mismatch was found."
      : `Mismatches found: ${fill.mismatches}. Fixes that passed: ${fill.fixesPassed}.`;
  return [
    `Hours after the first pass: ${fill.hours}. ${ended}`,
    `Fuzz rounds: ${fill.fuzzRounds}. Fresh cases: ${fill.freshCases}.`,
    found,
    `Units whose verdict changed: ${fill.verdictChanges.join("; ") || "none"}.`,
    ...fill.fuzzFailed.map((unit) => `${unit}: rust-anything fuzz failed, so it was not fuzzed further; the ledger has the error.`),
    ...fill.casesKept.map(
      ({ unit, kept }) => `${unit}: fuzz added ${kept} to its cases.jsonl; add that to its expectedCases before another night.`,
    ),
  ];
}

export function renderReport(facts: NightFacts, ledger: LedgerEntry[], maxAttempts: number, proof: string[] = []): string {
  const graphs = facts.units.flatMap((unit) => {
    const graph = workflowGraph(ledger.filter((entry) => entry.unit === unit.unit), maxAttempts);
    return ["", `### ${unit.unit}`, "", "```mermaid", graph.trimEnd(), "```"];
  });
  const section = (title: string, lines: string[]): string[] => ["", `## ${title}`, "", ...lines];
  const times = timeLines(facts);
  return [
    `# Morning report, night ${facts.night}`,
    "",
    ...summaryLines(ledger),
    ...section("Units", [...unitTable(facts), "", ...reasons(facts)]),
    ...section("Speed", speedTable(facts)),
    ...(times.length > 0 ? section("Time", times) : []),
    ...(proof.length > 0 ? section("Proof", proof) : []),
    ...section("Filling the night", fillLines(facts)),
    ...section("Shift Lead", shiftLeadNotes(facts, ledger)),
    ...section("Model calls", [
      `Porter model requests: ${facts.porterModelRequests}. Watchman model calls: ${facts.watchmanModelCalls}.`,
      "Both count the whole night; the Reporter's own call is a watchman call.",
    ]),
    "",
    "## Workflow",
    ...graphs,
    ...section("Who did what", ["```text", ...whoDidWhat(facts.night, ledger), "```"]),
    ...section("Restarts", restarts(facts, ledger, maxAttempts)),
    "",
  ].join("\n");
}

export interface ReportSource {
  runsDir: string;
  night: string;
  config: Config;
  secrets: string[];
  /** SonarCloud's gate, for the Proof section, when the caller asked for it. */
  sonar?: string | undefined;
}

export function reportFacts({ runsDir, night, config }: ReportSource): NightFacts {
  return nightFacts(night, readLedger(runsDir, night), config.units.map((unit) => unit.id));
}

/** Rewritten from the ledger each time, so writing it again after a kill is safe. No model is called. */
export function writeMorningReport(source: ReportSource): void {
  const { runsDir, night, config, secrets } = source;
  const proof = renderMarkdown(buildProof(source));
  const text = renderReport(reportFacts(source), readLedger(runsDir, night), config.porter.maxAttempts, proof);
  writeRunFile(reportPath(runsDir, night), redactKeys(text, secrets));
}
