// `npm run proof [<night>] [-- --md]`: what the night's files prove, one ✓/✗ line per check. Read-only: it
// writes nothing and sends nothing; the one request it can make reads the public SonarCloud gate status.
// ✓ holds, ✗ does not (or its value is MISSING), – is not judged. A missing value is never guessed.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, type Config } from "./config.ts";
import { nightFacts, type UnitFacts } from "./report/facts.ts";
import { clock, duration } from "./show/text.ts";
import { readIfExists, readJsonl, redactHome, redactKeys, secretValues } from "./state/files.ts";
import { readLedger, type LedgerEntry } from "./state/ledger.ts";
import { listNights } from "./state/night.ts";
import { duplicates } from "./tools/plugVerdict.ts";

/** A longer gap between two heartbeats must be explained by a restart. */
const GAP_SECONDS = 600;
/** Input this soon after the start is the owner starting the night. */
const START_GRACE_SECONDS = 600;
/** Heartbeats place the same input a moment apart: times closer than this are one input. */
const SAME_INPUT_MS = 2000;
const LISTED_INPUTS = 5;

export type Mark = "ok" | "fail" | "missing" | "info";

export interface Check {
  mark: Mark;
  text: string;
}

export type ProofResult = "NIGHT OK" | "NIGHT INCOMPLETE" | "NIGHT FAILED";

export interface Proof {
  night: string;
  headline: string;
  checks: Check[];
  result: ProofResult;
}

export interface ProofSource {
  runsDir: string;
  night: string;
  config: Config;
  /** SonarCloud's answer, used when the night's log has none. */
  sonar?: string | undefined;
}

interface Beat {
  ts: string;
  power?: string | null;
  hidIdleSeconds?: number | null;
}

interface Plug {
  ts: string;
  pass?: boolean;
  reasons?: string[];
  backSeconds?: number | null;
  launchd?: boolean;
  restartedBy?: string;
}

interface Files {
  start: number | undefined;
  end: number | undefined;
  reason: string | undefined;
  beats: Beat[];
  ledger: LedgerEntry[];
  plugs: Plug[];
  dir: string;
}

const check = (mark: Mark, text: string): Check => ({ mark, text });
const at = (ms: number): string => clock(new Date(ms));

function json<T>(path: string): T | undefined {
  try {
    const text = readIfExists(path);
    return text === undefined ? undefined : (JSON.parse(text) as T);
  } catch {
    // Half written or edited by hand: the same as missing.
    return undefined;
  }
}

function plugRecords(dir: string): Plug[] {
  const folder = join(dir, "plug");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^\d{6}\.json$/.test(name))
    .flatMap((name) => json<Plug>(join(folder, name)) ?? [])
    .sort((a, b) => a.ts.localeCompare(b.ts));
}

function readNight({ runsDir, night }: ProofSource): Files {
  const dir = join(runsDir, night);
  const time = (value: string | undefined): number | undefined => {
    const ms = Date.parse(value ?? "");
    return Number.isNaN(ms) ? undefined : ms;
  };
  const finished = json<{ ts: string; reason: string }>(join(dir, "finished.json"));
  return {
    dir,
    start: time(json<{ startedAt: string }>(join(dir, "night.json"))?.startedAt),
    end: time(finished?.ts),
    reason: finished?.reason,
    beats: readJsonl<Beat>(join(dir, "heartbeat.jsonl")),
    ledger: readLedger(runsDir, night),
    plugs: plugRecords(dir),
  };
}

function ran({ start, end, reason }: Files): Check {
  if (start === undefined) return check("missing", "ran: MISSING (night.json)");
  if (end === undefined) return check("missing", `ran: ${at(start)} -> MISSING (finished.json: the night did not finish)`);
  return check("ok", `ran ${at(start)} -> ${at(end)} (${duration((end - start) / 1000)}, ${reason})`);
}

function heartbeats({ start, end, beats }: Files, seconds: number): Check {
  if (beats.length === 0) return check("missing", "heartbeats: MISSING");
  const expected = start === undefined || end === undefined ? "MISSING" : String(Math.floor((end - start) / 1000 / seconds) + 1);
  return check("ok", `heartbeats: ${beats.length} (expected about ${expected}) · hash chain: build 04`);
}

const shiftStarts = (ledger: LedgerEntry[]): LedgerEntry[] => ledger.filter((entry) => entry.step === "shift-start");

function gaps({ start, end, beats, ledger }: Files): Check {
  if (beats.length === 0) return check("missing", "gaps: MISSING (no heartbeats)");
  const times = [start, ...beats.map((beat) => Date.parse(beat.ts)), end].filter((time) => time !== undefined);
  const restarted = shiftStarts(ledger)
    .slice(1)
    .map((entry) => Date.parse(entry.ts));
  let largest = 0;
  let explained = 0;
  const open: string[] = [];
  for (let index = 1; index < times.length; index += 1) {
    const from = times[index - 1] ?? 0;
    const to = times[index] ?? 0;
    const seconds = (to - from) / 1000;
    largest = Math.max(largest, seconds);
    if (seconds <= GAP_SECONDS) continue;
    // The restart's first heartbeat follows its ledger line at once.
    if (restarted.some((time) => time > from && time <= to + 5000)) explained += 1;
    else open.push(`${duration(seconds)} from ${at(from)}`);
  }
  if (open.length > 0) return check("fail", `gap with no restart in the ledger: ${open.join(", ")}`);
  const over = explained === 0 ? "none over 10 min" : `${explained} over 10 min, each explained by a restart`;
  return check("ok", `largest gap ${duration(largest)}: ${over}`);
}

interface Input {
  check: Check;
  /** The first input after the start grace period. */
  first?: number;
  /** The last input, when the night was untouched. */
  last?: number;
  untouched: boolean;
}

/** Each input once, oldest first. */
function distinct(times: number[]): number[] {
  const kept: number[] = [];
  for (const time of times.toSorted((a, b) => a - b)) {
    if (time - (kept.at(-1) ?? Number.NEGATIVE_INFINITY) > SAME_INPUT_MS) kept.push(time);
  }
  return kept;
}

function input({ start, beats }: Files): Input {
  const known = beats.filter((beat) => typeof beat.hidIdleSeconds === "number");
  const missing = { check: check("missing", "keyboard/mouse input: MISSING (hidIdleSeconds in the heartbeats)"), untouched: false };
  if (start === undefined || known.length === 0) return missing;
  const seen = known.map((beat) => Date.parse(beat.ts) - (beat.hidIdleSeconds as number) * 1000);
  const during = distinct(seen.filter((time) => time > start + START_GRACE_SECONDS * 1000));
  const [first] = during;
  if (first !== undefined) {
    const more = during.length > LISTED_INPUTS ? ` and ${during.length - LISTED_INPUTS} more` : "";
    const listed = `${during.slice(0, LISTED_INPUTS).map(at).join(", ")}${more}`;
    const text = `keyboard/mouse input at ${listed}, during the night (times sampled from heartbeats)`;
    return { check: check("fail", text), first, untouched: false };
  }
  const last = Math.max(...seen);
  if (known.length < beats.length) return missing;
  return { check: check("ok", `no keyboard/mouse input since ${at(last)}`), last, untouched: true };
}

/** Each stretch on battery: from its first sample until the next AC one. */
function batterySpans(beats: Beat[]): string[] {
  const spans: string[] = [];
  let from: string | undefined;
  for (const { ts, power: source } of beats) {
    if (source === "battery") from ??= ts;
    else if (source === "AC" && from !== undefined) {
      spans.push(`from ${clock(from)} until ${clock(ts)}`);
      from = undefined;
    }
  }
  if (from !== undefined) spans.push(`from ${clock(from)} until the end`);
  return spans;
}

function power({ beats }: Files): Check {
  const spans = batterySpans(beats);
  if (spans.length > 0) return check("fail", `on battery ${spans.join(", ")}`);
  if (beats.length === 0 || beats.some((beat) => beat.power !== "AC")) return check("missing", "AC power: MISSING");
  return check("ok", "on AC at every heartbeat");
}

function sleepLines({ dir }: Files): Check {
  const log = readIfExists(join(dir, "power.log"));
  if (log === undefined) return check("info", "sleep: power.log MISSING (build 04)");
  const slept = log.split("\n").filter((line) => /\bSleep\b/.test(line)).length;
  return check(slept === 0 ? "ok" : "fail", `${slept} Sleep lines in power.log`);
}

interface Restart {
  automatic: boolean;
  seconds: number | null;
}

/** A restart is automatic after a crash the watchdog saw, or after a plug that nobody had to answer. */
function restartOf({ ledger, plugs }: Files, previous: LedgerEntry, next: LedgerEntry): Restart {
  const between = (ts: string): boolean => ts >= previous.ts && ts <= next.ts;
  const plug = plugs.find((entry) => between(entry.ts));
  if (plug) {
    const by = plug.restartedBy ?? (plug.launchd ? "launchd" : "enter");
    return { automatic: by === "launchd" || by === "script", seconds: plug.backSeconds ?? null };
  }
  const exit = ledger.find((entry) => entry.step === "shift-exit" && entry.status === "crashed" && between(entry.ts));
  if (!exit) return { automatic: false, seconds: null };
  return { automatic: true, seconds: Math.round((Date.parse(next.ts) - Date.parse(exit.ts)) / 100) / 10 };
}

function restarts(files: Files): Check {
  const starts = shiftStarts(files.ledger);
  if (starts.length === 0) return check("missing", "restarts: MISSING (no shift-start in the ledger)");
  const made = starts.slice(1).map((next, index) => restartOf(files, starts[index] as LedgerEntry, next));
  if (made.length === 0) return check("ok", "restarts: 0");
  const back = made.map(({ seconds }) => (seconds === null ? "MISSING" : `${seconds} s`)).join(", ");
  const manual = made.filter((restart) => !restart.automatic).length;
  const how = manual === 0 ? "each automatic" : `${manual} not automatic`;
  return check(manual === 0 ? "ok" : "fail", `restarts: ${made.length}, ${how} (back in ${back})`);
}

function plugLines({ plugs }: Files): Check[] {
  return plugs.map((plug) => {
    const back = typeof plug.backSeconds === "number" ? `back in ${plug.backSeconds} s` : "back in MISSING";
    if (plug.pass === true) return check("ok", `plug ${clock(plug.ts)}: PASS, ${back}, nothing redone`);
    if (plug.pass === false) return check("fail", `plug ${clock(plug.ts)}: FAIL, ${(plug.reasons ?? []).join("; ")}`);
    return check("missing", `plug ${clock(plug.ts)}: verdict MISSING`);
  });
}

function ledgerKeys({ ledger }: Files): Check {
  if (ledger.length === 0) return check("missing", "ledger: MISSING");
  const twice = duplicates(ledger);
  if (twice.length > 0) return check("fail", `ledger: duplicate keys: ${twice.join(", ")}`);
  return check("ok", `ledger: ${ledger.length} lines, no duplicate keys`);
}

function gateOf(ledger: LedgerEntry[], unit: string): string {
  const last = ledger.findLast((entry) => entry.unit === unit && /^verify-\d+$/.test(entry.step));
  if (last?.status === "passed") return "gate passed";
  const reason = String((last?.data as { reason?: unknown } | undefined)?.reason ?? "");
  return /gate failed:[^;]*/.exec(reason)?.[0] ?? "gate not reached";
}

function speedRange({ speed }: UnitFacts): string {
  const values = speed.map((row) => Number(row.speedup)).filter((value) => Number.isFinite(value));
  if (values.length === 0) return "MISSING";
  return `${Math.min(...values).toFixed(2)}–${Math.max(...values).toFixed(2)}× per call`;
}

function testsOf({ casesPassed, casesTotal }: UnitFacts): string {
  return casesTotal === undefined ? "MISSING" : `${casesPassed}/${casesTotal}`;
}

const unitMark = (verdict: string): Mark => {
  if (verdict.startsWith("PASSED")) return "ok";
  return verdict === "NOT FINISHED" ? "missing" : "info";
};

function unitLines(units: UnitFacts[], ledger: LedgerEntry[]): Check[] {
  return units.map((unit) => {
    const facts = `tests ${testsOf(unit)} · ${gateOf(ledger, unit.unit)} · speed-up ${speedRange(unit)}`;
    return check(unitMark(unit.verdict), `${unit.unit}: ${unit.verdict} · ${facts}`);
  });
}

/** The night's own log first: a `sonar` ledger line, which the Sonar step of a later build writes. */
const loggedGate = (ledger: LedgerEntry[]): unknown =>
  (ledger.findLast((entry) => entry.step === "sonar")?.data as { status?: unknown } | undefined)?.status;

function sonar(ledger: LedgerEntry[], asked: string | undefined): Check {
  const logged = loggedGate(ledger);
  const status = typeof logged === "string" ? logged : asked;
  const from = typeof logged === "string" ? "the night's log" : "SonarCloud, main, now";
  if (status === "OK") return check("ok", `Sonar gate: OK (${from})`);
  if (status === "ERROR") return check("fail", `Sonar gate: ERROR (${from})`);
  return check("missing", "Sonar gate: MISSING");
}

function screenshots({ dir }: Files): Check {
  const shots = readJsonl<{ ts: string; file?: string }>(join(dir, "shots.jsonl")).filter((line) => line.file !== undefined);
  if (shots.length === 0) return check("missing", "screenshots: MISSING");
  return check("ok", `screenshots: ${shots.length}, first ${clock(shots[0]?.ts)}, last ${clock(shots.at(-1)?.ts)}`);
}

interface HeadlineParts {
  night: string;
  files: Files;
  touched: Input;
  units: UnitFacts[];
  gate: Check;
}

function headline({ night, files, touched, units, gate }: HeadlineParts): string {
  const { start, end, plugs } = files;
  const length = start === undefined || end === undefined ? "length MISSING" : duration((end - start) / 1000);
  const { first, last, untouched } = touched;
  const attended =
    untouched && last !== undefined
      ? [`${length} unattended`, `no input since ${at(last)}`]
      : [length, first === undefined ? "input MISSING" : `first touched at ${at(first)}`];
  const plugged = plugs.map((plug) => {
    const outcome = plug.pass === true ? "nothing redone" : "FAIL";
    return `⚡ plug ${clock(plug.ts)} -> back in ${plug.backSeconds ?? "MISSING"} s, ${outcome}`;
  });
  const results = units.map((unit) => `${unit.unit} ${unit.verdict} ${testsOf(unit)}, speed-up ${speedRange(unit)}`);
  const gateText = { ok: "gate OK", fail: "gate ERROR", missing: "gate MISSING", info: "gate MISSING" }[gate.mark];
  return `🌙 MoonRust night ${night}: ${[...attended, ...plugged, ...results, gateText].join(" · ")}`;
}

function resultOf(checks: Check[]): ProofResult {
  if (checks.some((entry) => entry.mark === "fail")) return "NIGHT FAILED";
  return checks.some((entry) => entry.mark === "missing") ? "NIGHT INCOMPLETE" : "NIGHT OK";
}

export function buildProof(source: ProofSource): Proof {
  const { night, config } = source;
  const files = readNight(source);
  const { units } = nightFacts(night, files.ledger, config.units.map((unit) => unit.id));
  const touched = input(files);
  const gate = sonar(files.ledger, source.sonar);
  const checks = [
    ran(files),
    heartbeats(files, config.watchdog.heartbeatSeconds),
    gaps(files),
    touched.check,
    power(files),
    sleepLines(files),
    restarts(files),
    ...plugLines(files),
    ledgerKeys(files),
    ...unitLines(units, files.ledger),
    gate,
    check("info", "report sent: MISSING (build 04: nothing is sent)"),
    screenshots(files),
  ];
  return { night, headline: headline({ night, files, touched, units, gate }), checks, result: resultOf(checks) };
}

const SIGNS: Record<Mark, string> = { ok: "✓", fail: "✗", missing: "✗", info: "–" };
const lineOf = ({ mark, text }: Check): string => `${SIGNS[mark]} ${text.replaceAll(/\s+/g, " ")}`;

export function renderMarkdown({ headline: first, checks, result }: Proof): string[] {
  return [first, "", ...checks.map((entry) => `- ${lineOf(entry)}`), "", `**${result}**`];
}

export function renderBox({ night, headline: first, checks, result }: Proof): string[] {
  const rule = "─".repeat(60);
  return [`┌${rule}`, `│ Proof of night ${night}`, `│ ${first}`, `├${rule}`, ...checks.map((entry) => `│ ${lineOf(entry)}`), `└${rule}`, result];
}

/** The gate of main on SonarCloud (a public, read-only request), or undefined when it cannot be read. */
export async function sonarGate(root: string, get: typeof fetch = fetch): Promise<string | undefined> {
  const properties = readIfExists(join(root, "sonar-project.properties")) ?? "";
  const key = /^sonar\.projectKey=(\S+)/m.exec(properties)?.[1];
  if (key === undefined) return undefined;
  const url = `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${encodeURIComponent(key)}&branch=main`;
  try {
    const response = await get(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return undefined;
    const status = ((await response.json()) as { projectStatus?: { status?: unknown } }).projectStatus?.status;
    return typeof status === "string" ? status : undefined;
  } catch {
    return undefined;
  }
}

export interface ProofOptions {
  root: string;
  config: Config;
  print?: (line: string) => void;
  get?: typeof fetch;
}

/** Exit 0 only for NIGHT OK. */
export async function runProof(args: string[], options: ProofOptions): Promise<number> {
  const { root, config, print = (line) => console.log(line), get } = options;
  const markdown = args.includes("--md");
  const [asked, ...more] = args.filter((arg) => arg !== "--md");
  const runsDir = join(root, config.runsDir);
  const nights = listNights(runsDir);
  const night = asked ?? nights.at(-1);
  if (more.length > 0 || night === undefined || !nights.includes(night)) {
    print(night === undefined ? "proof: MISSING: no night in runs/" : "usage: npm run proof [-- <night> --md], a night of runs/");
    return 2;
  }
  const source = { runsDir, night, config };
  const logged = typeof loggedGate(readLedger(runsDir, night)) === "string";
  const proof = buildProof({ ...source, sonar: logged ? undefined : await sonarGate(root, get) });
  const lines = markdown ? renderMarkdown(proof) : renderBox(proof);
  print(redactHome(redactKeys(lines.join("\n"), secretValues(process.env))));
  return proof.result === "NIGHT OK" ? 0 : 1;
}

if (import.meta.main) {
  const root = process.env["MOONRUST_ROOT"] ?? join(import.meta.dirname, "..");
  const config = loadConfig(join(root, "moonrust.config.json"));
  process.exitCode = await runProof(process.argv.slice(2), { root, config });
}
