// The viewer's header and four sections. Read-only: every value comes from a file of the night (or from
// `ps`), and a value that is not there is shown as MISSING.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPORTER_STEP, type Summary } from "../agents/reporter.ts";
import { SHIFT_LEAD_STEP, type Decision } from "../agents/shiftLead.ts";
import { CALL_STATUS } from "../agents/watchman.ts";
import type { Config } from "../config.ts";
import { unitIds } from "../report/facts.ts";
import { readIfExists, readJsonl } from "../state/files.ts";
import { ledgerPath, readLedger, type LedgerEntry } from "../state/ledger.ts";
import type { NightStatus } from "../state/night.ts";
import { omegaLogPath } from "../tools/omegaLog.ts";
import { porterLogPath } from "../tools/porterLog.ts";
import { listProcesses, processTree } from "./procs.ts";
import { clock, duration, type Line, type Section } from "./text.ts";

/** A heartbeat older than this is shown in red. */
const STALE_SECONDS = 600;

export interface View {
  root: string;
  config: Config;
  runsDir: string;
  now: Date;
  night: NightStatus | undefined;
  /** The `ps` program. */
  ps?: string;
}

const nightDir = (view: View, night: NightStatus): string => join(view.runsDir, night.night);

/** Now, or when the night ended. */
function end(view: View): number {
  return view.night?.finished ? Date.parse(view.night.finished.ts) : view.now.getTime();
}

function nightLine({ night, config, now }: View): Line {
  const budget = config.watchdog.nightBudgetSeconds;
  if (night === undefined) return { text: "MoonRust · waiting for a night", colour: "yellow" };
  const { startedAt, finished } = night;
  if (!night.running) {
    const how = finished ? `finished ${clock(finished.ts)} (${finished.reason})` : "budget spent, finished.json MISSING";
    const ran = finished && startedAt ? `, ran ${duration((Date.parse(finished.ts) - startedAt.getTime()) / 1000)}` : "";
    return { text: `MoonRust · waiting for a night · last night ${night.night}: ${how}${ran}`, colour: "yellow" };
  }
  const elapsed = startedAt && (now.getTime() - startedAt.getTime()) / 1000;
  const times =
    elapsed === null
      ? "started MISSING"
      : `started ${clock(startedAt)} · elapsed ${duration(elapsed)} / ${duration(budget)} · remaining ${duration(budget - elapsed)}`;
  return { text: `MoonRust night ${night.night} · ${times}`, colour: "bold" };
}

export function header(view: View): Line[] {
  const { night, root, config, runsDir } = view;
  const stop = existsSync(join(root, config.watchdog.stopFile));
  let restarts = "MISSING";
  if (night && existsSync(ledgerPath(runsDir, night.night))) {
    const starts = readLedger(runsDir, night.night).filter((entry) => entry.step === "shift-start").length;
    restarts = String(Math.max(0, starts - 1));
  }
  const text = `report reserve ${duration(config.fill.reportReserveSeconds)} · STOP file ${stop ? "yes" : "no"} · restarts ${restarts}`;
  return [nightLine(view), { text, colour: stop ? "red" : undefined }];
}

interface OmegaEvent {
  ts: string;
  kind: string;
  nodeId?: string;
  status?: string;
  error?: string;
  resumedAt?: string[];
  skippedNodeIds?: string[];
}

/** The model of the newest try in a Porter log. */
function loggedModel(unitDir: string, attempt: number): string {
  const log = readIfExists(porterLogPath(unitDir, attempt)) ?? "";
  return [...log.matchAll(/=== try: time [^,]+, model ([^,]+),/g)].at(-1)?.[1] ?? "MISSING";
}

/** The step that has started and not ended, from the Omega events. */
function inFlight(events: OmegaEvent[]): string | undefined {
  let running: string | undefined;
  for (const { kind, nodeId } of events) {
    if (kind === "workflow.step.started") running = nodeId;
    else if (nodeId === running && /^workflow\.step\.(?:finished|failed|waiting)$/.test(kind)) running = undefined;
  }
  return running;
}

const COLUMNS = [8, 10, 8, 4, 24] as const;
const row = (cells: string[]): string =>
  cells.map((cell, index) => cell.padEnd(COLUMNS[index] ?? 0)).join(" ");

function unitRow(view: View, unitDir: string, lines: LedgerEntry[], events: OmegaEvent[], unit: string): Line {
  const step = view.night?.running ? inFlight(events) : undefined;
  if (step !== undefined && step !== "input") {
    const [, name, number = "1"] = /^(.*?)(?:-(\d+))?$/.exec(step) ?? [];
    const retries = lines.filter((entry) => entry.step === step && entry.status === "retry").length;
    const model = name === "port" ? loggedModel(unitDir, Number(number)) : "-";
    return { text: row([unit, step, number, String(retries + 1), model, "running"]), colour: "yellow" };
  }
  const last = lines.at(-1);
  if (last === undefined) return { text: row([unit, "MISSING", "-", "-", "-", "MISSING"]) };
  const model = (last.data as { model?: string } | null)?.model ?? "-";
  const colours: Record<string, Line["colour"]> = { passed: "green", failed: "red", parked: "red", blocked: "red" };
  const cells = [unit, last.step, String(last.attempt), String(last.try), model, last.status];
  return { text: row(cells), colour: colours[last.status] };
}

function eventLine(unit: string, event: OmegaEvent): Line {
  const what = [event.kind.replace(/^workflow\./, ""), event.nodeId, event.status, event.error].filter(Boolean);
  return { text: `${clock(event.ts)} ${unit} ${what.join(" ")}`, colour: event.error ? "red" : undefined };
}

export function omega(view: View): Section {
  const title = "OMEGA spine";
  const { night, config, runsDir } = view;
  if (night === undefined) return { title, head: [{ text: "waiting for a night" }], tail: [] };
  const ledger = readLedger(runsDir, night.night).filter((entry) => entry.unit !== "_watchdog");
  const units = unitIds(ledger, config.units.map((unit) => unit.id));
  const head: Line[] = [{ text: row(["unit", "step", "attempt", "try", "model", "status"]), colour: "bold" }];
  const events: { unit: string; event: OmegaEvent }[] = [];
  for (const unit of units) {
    const unitDir = join(nightDir(view, night), unit);
    const own = readJsonl<OmegaEvent>(omegaLogPath(unitDir));
    const lines = ledger.filter((entry) => entry.unit === unit);
    head.push(unitRow(view, unitDir, lines, own, unit));
    const resumed = own.findLast((event) => event.kind === "workflow.started");
    if (resumed?.resumedAt) {
      const skipped = resumed.skippedNodeIds?.length ?? "MISSING";
      head.push({ text: `${unit}: resumed at ${resumed.resumedAt.join(", ")}, skipped ${skipped} done steps`, colour: "green" });
    }
    events.push(...own.filter((event) => event.kind !== "workflow.model.stream").map((event) => ({ unit, event })));
  }
  events.sort((a, b) => a.event.ts.localeCompare(b.event.ts));
  const tail = events.length === 0 ? [{ text: "omega events: MISSING" }] : events.map((e) => eventLine(e.unit, e.event));
  return { title, head, tail };
}

interface PorterLog {
  unit: string;
  attempt: string;
  path: string;
  writtenAt: number;
}

/** The night's Porter logs, the one written last at the end. */
function porterLogs(dir: string): PorterLog[] {
  const logs: PorterLog[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).filter((item) => item.isDirectory())) {
    for (const name of readdirSync(join(dir, entry.name))) {
      const attempt = /^porter-a(\d+)\.log$/.exec(name)?.[1];
      const path = join(dir, entry.name, name);
      const stat = attempt === undefined ? undefined : statSync(path, { throwIfNoEntry: false });
      if (attempt && stat) logs.push({ unit: entry.name, attempt, path, writtenAt: stat.mtimeMs });
    }
  }
  return logs.sort((a, b) => a.writtenAt - b.writtenAt || Number(a.attempt) - Number(b.attempt));
}

export function tirion(view: View): Section {
  const title = "TIRION porter";
  const logs = view.night ? porterLogs(nightDir(view, view.night)) : [];
  const current = logs.at(-1);
  if (current === undefined) return { title, head: [{ text: "porter log: MISSING" }], tail: [] };
  const tail = logs.slice(-3).flatMap((log): Line[] => {
    const separator = `──── ${log.unit} attempt ${log.attempt} · porter-a${log.attempt}.log ────`;
    const lines = (readIfExists(log.path) ?? "").replace(/\n$/, "").split("\n");
    return [{ text: separator, colour: "cyan" }, ...lines.map((text) => ({ text }))];
  });
  return { title, head: [{ text: `following ${current.unit}/porter-a${current.attempt}.log`, colour: "bold" }], tail };
}

interface Beat {
  ts: string;
  power?: string | null;
  hidIdleSeconds?: number | null;
}

function heartbeats(view: View, night: NightStatus): Line[] {
  const beats = readJsonl<Beat>(join(nightDir(view, night), "heartbeat.jsonl"));
  const last = beats.at(-1);
  if (last === undefined) return [{ text: "heartbeats: MISSING" }];
  const age = (end(view) - Date.parse(last.ts)) / 1000;
  const stale = age > STALE_SECONDS;
  const first = Math.max(0, beats.length - 4);
  const rows = beats.slice(first).map((beat, index): Line => {
    const previous = beats[first + index - 1];
    const gap = previous ? duration((Date.parse(beat.ts) - Date.parse(previous.ts)) / 1000) : "-";
    const idle = typeof beat.hidIdleSeconds === "number" ? duration(beat.hidIdleSeconds) : "MISSING";
    const text = `${clock(beat.ts)}  gap ${gap}  power ${beat.power ?? "MISSING"}  idle ${idle}`;
    return { text, colour: stale && beat === last ? "red" : undefined };
  });
  const when = view.night?.finished ? "before the night ended" : "ago";
  const summary = `heartbeats: ${beats.length}, last ${duration(age)} ${when}`;
  return [{ text: summary, colour: stale ? "red" : "green" }, ...rows];
}

interface HookLine {
  ts: string;
  tool?: string;
  allowed?: boolean;
  reason?: string;
}

/** The hook log is not per night, so only the lines from this night's time are shown. */
function hookLines(view: View, night: NightStatus): Line[] {
  const path = join(view.root, view.config.porter.homeDir, "hook-log.jsonl");
  if (!existsSync(path)) return [{ text: "hook lines: MISSING" }];
  const from = night.startedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const lines = readJsonl<HookLine>(path).filter((line) => Date.parse(line.ts) >= from && Date.parse(line.ts) <= end(view));
  if (lines.length === 0) return [{ text: "hook lines: none this night" }];
  return lines.map(({ ts, tool, allowed, reason }) =>
    allowed === true
      ? { text: `${clock(ts)} allow  ${tool}` }
      : { text: `${clock(ts)} REFUSE ${tool}: ${reason}`, colour: "red" },
  );
}

/** What the Shift Lead decided and what the Reporter wrote, from the ledger. */
function watchmenNotes(view: View, night: NightStatus): Line[] {
  const lines = readLedger(view.runsDir, night.night).filter(
    (entry) => (entry.step === SHIFT_LEAD_STEP || entry.step === REPORTER_STEP) && entry.status !== CALL_STATUS,
  );
  if (lines.length === 0) return [{ text: "watchmen notes: MISSING" }];
  return lines.map(({ ts, unit, step, status, data }): Line => {
    const at = `${clock(ts)} ${step}`;
    if (step === REPORTER_STEP) {
      const { summary, reason } = data as Summary;
      return { text: `${at} ${status}: ${summary ?? reason}`.replaceAll(/\s+/g, " ") };
    }
    const made = data as Decision;
    const hint = made.hint ? ` · hint: ${made.hint}` : "";
    const text = `${at} ${unit} ${made.decision}: ${made.reasoning}${hint}`.replaceAll(/\s+/g, " ");
    return { text, colour: made.decision === "park" ? "red" : "cyan" };
  });
}

export function watchmen(view: View): Section {
  const title = "WATCHMEN";
  const { night } = view;
  if (night === undefined) return { title, head: [{ text: "waiting for a night" }], tail: [] };
  const head = [...heartbeats(view, night), ...watchmenNotes(view, night)];
  return { title, head, tail: hookLines(view, night) };
}

function screenshots(view: View): Line {
  const path = view.night && join(nightDir(view, view.night), "shots.jsonl");
  if (!path || !existsSync(path)) return { text: "screenshots: MISSING" };
  const shots = readJsonl<{ ts: string; file?: string }>(path).filter((shot) => shot.file !== undefined);
  const last = shots.at(-1);
  const age = last ? `${duration((view.now.getTime() - Date.parse(last.ts)) / 1000)} ago` : "MISSING";
  return { text: `screenshots: ${shots.length}, last ${age}` };
}

export function procs(view: View): Section {
  const processes = listProcesses(view.ps);
  let tree = ["processes: MISSING (cannot run ps)"];
  if (processes) {
    const found = processTree(processes);
    tree = found.length === 0 ? ["0 MoonRust processes"] : found;
  }
  return { title: "PROCESSES", head: [screenshots(view), ...tree.map((text) => ({ text }))], tail: [] };
}
