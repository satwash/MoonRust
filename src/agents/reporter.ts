// The Reporter: once a night, a short summary of the ledger. It writes no number of its own.
import type { ModelProvider } from "@future-agi/omega-core";
import { agent } from "@future-agi/omega-core/framework";
import type { NightFacts } from "../report/facts.ts";
import { appendLedger, readLedger, type LedgerEntry } from "../state/ledger.ts";
import { safeData, WATCHMAN, watchmanProvider, type Reply, type Watchmen } from "./watchman.ts";

export const REPORTER_STEP = "reporter";
/** The ledger unit of lines about the whole night's report. */
export const REPORT_UNIT = "_report";
export const SUMMARY_WORDS = 120;

export const reporterAgent = agent({
  id: REPORTER_STEP,
  name: "Reporter",
  model: WATCHMAN,
  tools: [],
  instructions: [
    "You get the facts of one night of porting functions to Rust, taken from its ledger, as JSON.",
    `Write a plain summary of at most ${SUMMARY_WORDS} words for the person who reads it in the morning.`,
    "Use only numbers that are in the facts, written as they are there. Do not add, divide, round or estimate.",
    "times.nightLength is the whole night. times.timeSpentPorting and times.timeSpentFuzzing are parts of it; never use one for another.",
    "A time that is not in the facts is not known: say nothing about it.",
    "watchmanModelCalls counts the whole night, your own call included.",
    "A speedup below 1 means the Rust version is slower. Do not claim more than the facts say.",
    "Reply with the summary only.",
  ].join("\n"),
}).spec;

const WORD_NUMBERS = [
  ...["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"],
  ...["thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"],
];
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1000, million: 1_000_000, twice: 2, double: 2, triple: 3,
};

/** Every number in the text, written in digits or as a word. "one" is left out: it is mostly not a count. */
function numbersIn(text: string): number[] {
  const digits = (text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []).map((found) => Number(found.replaceAll(",", "")));
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((word) => {
    const index = WORD_NUMBERS.indexOf(word);
    if (index >= 0) return word === "one" ? [] : [index];
    return Object.hasOwn(TENS, word) ? [TENS[word] as number] : [];
  });
  return [...digits, ...words];
}

/**
 * What the Reporter is given. Its own call is logged after the facts are read, so it is added here: the count
 * is then the report's "Model calls" one. That is the only watchman count it gets, and the only hours are
 * those in `times`.
 */
export function reporterFacts({ units, fill, watchmanModelCalls, ...night }: NightFacts) {
  return {
    ...night,
    units: units.map(({ watchmanModelCalls: _, ...unit }) => unit),
    fill: fill && { ...fill, hours: undefined },
    watchmanModelCalls: watchmanModelCalls + 1,
  };
}

export type ReporterFacts = ReturnType<typeof reporterFacts>;

/** Why the summary cannot be used; undefined when it can. */
export function summaryProblem(summary: string, facts: ReporterFacts): string | undefined {
  const count = summary.split(/\s+/).filter(Boolean).length;
  if (count === 0) return "it is empty";
  if (count > SUMMARY_WORDS) return "it is too long";
  // Names with digits in them are not numbers: the night id, unit ids and function names.
  const names = [facts.night, ...facts.units.flatMap((unit) => [unit.unit, ...unit.speed.map((row) => row.fn)])];
  const strip = (text: string): string => names.reduce((out, name) => out.replaceAll(name, " "), text);
  const known = new Set(numbersIn(strip(JSON.stringify(facts))));
  const invented = numbersIn(strip(summary)).filter((number) => !known.has(number));
  return invented.length === 0 ? undefined : `it has a number that is not in the ledger: ${invented.join(", ")}`;
}

export interface Summary {
  summary?: string;
  /** Why there is none. */
  reason?: string;
}

export function recordedSummary(ledger: LedgerEntry[]): Summary | undefined {
  return ledger.find((entry) => entry.unit === REPORT_UNIT && entry.step === REPORTER_STEP)?.data as Summary | undefined;
}

export function reporterModel(watchmen: Watchmen, facts: ReporterFacts): ModelProvider {
  const { runsDir, night } = watchmen;
  return watchmanProvider(
    watchmen,
    { unit: REPORT_UNIT, step: REPORTER_STEP, attempt: 1 },
    {
      recorded: () => {
        const saved = recordedSummary(readLedger(runsDir, night));
        return saved && (saved.summary ?? saved.reason);
      },
      settle: ({ text, error }: Reply) => {
        const problem = text === undefined ? undefined : summaryProblem(text, facts);
        const status = text === undefined ? "unavailable" : problem ? "rejected" : "done";
        const data =
          status === "done" ? { summary: text } : { reason: problem ?? error, rejected: text?.slice(0, 2000) };
        appendLedger(runsDir, {
          night,
          unit: REPORT_UNIT,
          step: REPORTER_STEP,
          attempt: 1,
          status,
          data: safeData(watchmen, data),
        });
        return text ?? error ?? "no summary";
      },
    },
  );
}
