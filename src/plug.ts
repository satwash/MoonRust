// `npm run plug`: kill -9 the night while the Porter is writing, start it again, and check that nothing was
// redone. Only processes named in the night's pid files, with this folder in their command line, are
// signalled (and what they started). `--mark` and `--check` do the same around a real power cut.
// For `npm run nightshift`: `--ready` only says whether the plug could be pulled now, and `--auto` pulls
// it and starts the night again without asking.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { listProcesses, type Process } from "./show/procs.ts";
import { loadConfig, type Config } from "./config.ts";
import { appendJsonl, fileSha256, readIfExists, writeRunFile } from "./state/files.ts";
import { readLedger, type LedgerEntry } from "./state/ledger.ts";
import { latestNight } from "./state/night.ts";
import { judgePlug, nextUnitLine, type PlugRecord, type PlugVerdict } from "./tools/plugVerdict.ts";
import { porterLogPath } from "./tools/porterLog.ts";
import { commandLine, isAlive, readPid } from "./tools/processes.ts";

/** Tool lines the attempt must have logged, so that the plug is pulled in the middle of real work. */
export const TOOL_LINES_NEEDED = 3;

export interface PlugOptions {
  root: string;
  config: Config;
  /** The `ps` program. */
  ps?: string;
  print?: (line: string) => void;
  launchd?: () => boolean;
  /** When the Mac started, in ms since 1970. */
  bootTime?: () => number | undefined;
  /** False when the input ended without Enter. */
  waitForEnter?: () => Promise<boolean>;
  startNight?: () => void;
  /** How long to wait for the next ledger line. */
  timeoutMs?: number;
  pollMs?: number;
  /** Ends `--mark`. */
  signal?: AbortSignal;
}

type Plug = Required<Omit<PlugOptions, "signal">> & { runsDir: string; signal?: AbortSignal; auto?: boolean };

function output(program: string, args: string[]): string | undefined {
  try {
    return execFileSync(program, args, { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

/** The launchd job is build 04's: any loaded job with the project's name counts. */
export const launchdLoaded = (launchctl = "/bin/launchctl"): boolean => /moonrust/i.test(output(launchctl, ["list"]) ?? "");

export function bootTime(sysctl = "/usr/sbin/sysctl"): number | undefined {
  const seconds = /\bsec = (\d+)/.exec(output(sysctl, ["-n", "kern.boottime"]) ?? "")?.[1];
  return seconds === undefined ? undefined : Number(seconds) * 1000;
}

function waitForEnter(): Promise<boolean> {
  const input = createInterface({ input: process.stdin });
  return new Promise((done) => {
    let pressed = false;
    input.once("line", () => {
      pressed = true;
      input.close();
    });
    input.once("close", () => done(pressed));
  });
}

/** What `npm run night` does, in its own process group so that leaving the plug does not end the night. */
function startNight(root: string): void {
  const args = ["--env-file-if-exists=.env", join(root, "src", "watchdog.ts")];
  // The night keeps the Mac awake, as it did before the plug.
  const awake = "/usr/bin/caffeinate";
  const [program, prefix] = existsSync(awake) ? [awake, ["-is", process.execPath]] : [process.execPath, []];
  const child = spawn(program, [...prefix, ...args], { cwd: root, detached: true, stdio: "inherit" });
  child.on("error", (error) => console.error(`plug: cannot start the night: ${error.message}`));
  child.unref();
}

function withDefaults(options: PlugOptions): Plug {
  return {
    ps: "/bin/ps",
    print: (line) => console.log(line),
    launchd: launchdLoaded,
    bootTime,
    waitForEnter,
    startNight: () => startNight(options.root),
    timeoutMs: 15 * 60_000,
    pollMs: 500,
    ...options,
    runsDir: join(options.root, options.config.runsDir),
  };
}

/** A refusal: the plug is not pulled. */
class Refused extends Error {}

/** The PID in a pid file, if it is alive and its command line is `wanted` and names this folder. */
function ownProcess(plug: Plug, pidFile: string, wanted: RegExp): number | undefined {
  const pid = readPid(pidFile);
  if (pid === undefined || !isAlive(pid)) return undefined;
  const command = commandLine(pid, plug.ps);
  // With the "/", so that a checkout named like this one plus a suffix is not taken for it.
  return command.includes(`${plug.root}/`) && wanted.test(command) ? pid : undefined;
}

interface Porter {
  unit: string;
  attempt: number;
  sessionId: string;
  pid: number;
}

function runningPorter(plug: Plug, night: string): Porter | undefined {
  const nightDir = join(plug.runsDir, night);
  for (const entry of readdirSync(nightDir, { withFileTypes: true }).filter((item) => item.isDirectory())) {
    const unit = entry.name;
    const session = new RegExp(`--session-id (porter-${night}-${unit.replaceAll(".", String.raw`\.`)}-a(\\d+))(?:\\s|$)`);
    const pid = ownProcess(plug, join(nightDir, unit, "porter.pid"), session);
    if (pid === undefined) continue;
    const [, sessionId = "", attempt = ""] = session.exec(commandLine(pid, plug.ps)) ?? [];
    if (sessionId !== "") return { unit, attempt: Number(attempt), sessionId, pid };
  }
  return undefined;
}

function portFile(plug: Plug, id: string): string {
  const unit = plug.config.units.find((entry) => entry.id === id);
  if (unit === undefined) throw new Refused(`unit ${id} is not in the config`);
  return join(resolve(plug.root, plug.config.targetsDir), unit.repo, unit.crate, "src", "port.rs");
}

/** The parts of a record that change while the night runs. */
function snapshot(plug: Plug, night: string, unit: string) {
  const ledger = readLedger(plug.runsDir, night);
  const last = ledger.at(-1);
  const port = portFile(plug, unit);
  const text = readIfExists(port);
  return {
    ts: new Date().toISOString(),
    ledgerLines: ledger.length,
    lastKey: last ? `${last.unit} ${last.step} ${last.attempt} ${last.try}` : null,
    portSha256: fileSha256(port) ?? null,
    portLines: text === undefined ? null : text.split("\n").length - (text.endsWith("\n") ? 1 : 0),
  };
}

/** Everything about a night whose Porter is mid-port, or a refusal. */
function midPort(plug: Plug): PlugRecord {
  const night = latestNight(plug.runsDir, plug.config.watchdog.nightBudgetSeconds);
  if (!night?.running) throw new Refused("no night is running");
  const porter = runningPorter(plug, night.night);
  if (porter === undefined) throw new Refused("no Porter is running: the plug is only pulled mid-port");
  const { unit, attempt, sessionId } = porter;
  const nightDir = join(plug.runsDir, night.night);
  const log = readIfExists(porterLogPath(join(nightDir, unit), attempt)) ?? "";
  const tools = log.split("\n").filter((line) => /^\S+ tool:/.test(line)).length;
  if (tools < TOOL_LINES_NEEDED) {
    throw new Refused(`the Porter has ${tools} tool lines in this attempt, ${TOOL_LINES_NEEDED} are needed`);
  }
  const watchdog = ownProcess(plug, join(nightDir, "watchdog.pid"), /\/src\/watchdog\.ts(?:\s|$)/);
  if (watchdog === undefined) throw new Refused("no watchdog of this folder in watchdog.pid (start it with npm run night)");
  const shift = ownProcess(plug, join(nightDir, "shift.pid"), new RegExp(`/src/shift\\.ts --night ${night.night}(?:\\s|$)`));
  if (shift === undefined) throw new Refused("no shift of this folder in shift.pid");
  return {
    ...snapshot(plug, night.night, unit),
    night: night.night,
    unit,
    attempt,
    sessionId,
    pids: { watchdog, shift, porter: porter.pid },
    launchd: plug.launchd(),
  };
}

function descendants(processes: Process[], roots: number[]): number[] {
  const found = new Set(roots);
  let size = 0;
  while (size !== found.size) {
    size = found.size;
    for (const { pid, ppid } of processes) if (found.has(ppid)) found.add(pid);
  }
  return [...found];
}

function killNow(target: number): boolean {
  try {
    process.kill(target, "SIGKILL");
    return true;
  } catch {
    return false;
  }
}

/** What is left of the night: anything that was signalled, and any night process of this folder. */
function survivors(plug: Plug, signalled: number[]): string[] {
  const ofNight = /\/src\/(?:watchdog|shift)\.ts(?:\s|$)|--session-id porter-\d{4}-/;
  const listed = listProcesses(plug.ps);
  if (listed === undefined) return ["MISSING: cannot run ps"];
  return listed
    .filter(({ pid, command }) => signalled.includes(pid) || (command.includes(`${plug.root}/`) && ofNight.test(command)))
    .filter(({ pid }) => isAlive(pid))
    .map(({ pid, command }) => `pid ${pid} ${command}`);
}

async function pull(plug: Plug, { pids }: PlugRecord): Promise<string[]> {
  const processes = listProcesses(plug.ps);
  if (processes === undefined) throw new Refused("cannot run ps");
  // Listed before the kill: afterwards an orphan no longer shows who started it.
  const tree = descendants(processes, [pids.watchdog, pids.shift, pids.porter]);
  const banner = `██  PULLING THE PLUG ${new Date().toTimeString().slice(0, 8)}  ██`;
  plug.print(["█".repeat(banner.length), banner, "█".repeat(banner.length)].join("\n"));
  // The watchdog first, so that it cannot start another shift.
  killNow(pids.watchdog);
  if (!killNow(-pids.shift)) killNow(pids.shift);
  if (!killNow(-pids.porter)) killNow(pids.porter);
  // What they started in a process group of its own.
  for (const pid of tree) if (isAlive(pid)) killNow(pid);
  let left = survivors(plug, tree);
  for (let tries = 0; left.length > 0 && tries < 25; tries += 1) {
    await sleep(200);
    left = survivors(plug, tree);
  }
  plug.print([`${left.length} MoonRust processes left`, ...left].join("\n"));
  return left;
}

interface Return {
  /** From `from` to the new shift-start line. */
  backSeconds: number | null;
  /** Who started the night again; only "launchd" and "script" need no person. */
  restartedBy: "launchd" | "script" | "enter" | "someone" | "nobody";
  problem?: string;
}

/**
 * Brings the night back if nothing else does (launchd, or someone who already started it), then waits for
 * the next ledger line. `from` is when the wait for a new watchdog began.
 */
async function bringBack(plug: Plug, record: PlugRecord, from: number): Promise<Return> {
  const ledger = (): LedgerEntry[] => readLedger(plug.runsDir, record.night);
  const started = () => ledger().slice(record.ledgerLines).find((entry) => entry.step === "shift-start");
  const running = ownProcess(plug, join(plug.runsDir, record.night, "watchdog.pid"), /\/src\/watchdog\.ts(?:\s|$)/);
  let since = from;
  let restartedBy: Return["restartedBy"] = record.launchd ? "launchd" : "someone";
  if (record.launchd) plug.print("launchd is loaded: not touching anything, waiting for a new watchdog");
  else if (!started() && running === undefined) {
    plug.print(plug.auto ? "starting the night again" : "Press Enter to start the night again (npm run night)");
    if (!plug.auto && !(await plug.waitForEnter())) {
      return { backSeconds: null, restartedBy: "nobody", problem: "the night was not started again: no Enter" };
    }
    restartedBy = plug.auto ? "script" : "enter";
    since = Date.now();
    plug.startNight();
  }
  const deadline = Date.now() + plug.timeoutMs;
  plug.print("waiting for the next ledger line");
  while (nextUnitLine(ledger(), record) === undefined && Date.now() < deadline) await sleep(plug.pollMs);
  const start = started();
  return { backSeconds: start ? Math.round((Date.parse(start.ts) - since) / 100) / 10 : null, restartedBy };
}

const plugDir = (plug: Plug, night: string): string => join(plug.runsDir, night, "plug");

const stamp = (ts: string): string => new Date(ts).toTimeString().slice(0, 8).replaceAll(":", "");

interface Result {
  variant: "live-demo" | "power-button";
  record: PlugRecord;
  verdict: PlugVerdict;
  backSeconds: number | null;
  left: string[] | null;
  restartedBy: Return["restartedBy"];
}

/** Prints PASS or FAIL and writes it to the plug's file and to runs/kill-test.jsonl. */
function report(plug: Plug, { variant, record, verdict, backSeconds, left, restartedBy }: Result): number {
  const file = join(plugDir(plug, record.night), `${stamp(record.ts)}.json`);
  const data = { variant, ...record, left, backSeconds, restartedBy, ...verdict };
  writeRunFile(file, `${JSON.stringify(data, null, 2)}\n`);
  appendJsonl(join(plug.runsDir, "kill-test.jsonl"), { ...data, finishedAt: new Date().toISOString() });
  const back = backSeconds === null ? "MISSING" : `${backSeconds} s`;
  plug.print(`night ${record.night}, ${record.unit} attempt ${record.attempt}: back in ${back}`);
  plug.print(verdict.pass ? "PASS: resumed, nothing redone" : ["FAIL", ...verdict.reasons.map((r) => `  - ${r}`)].join("\n"));
  return verdict.pass ? 0 : 1;
}

/** Waits for the night to come back, judges it and reports. */
async function finish(plug: Plug, variant: Result["variant"], record: PlugRecord, from: number, left: string[] | null): Promise<number> {
  const { backSeconds, restartedBy, problem } = await bringBack(plug, record, from);
  const verdict = judgePlug(join(plug.runsDir, record.night), record, readLedger(plug.runsDir, record.night));
  const extra = [...(problem ? [problem] : []), ...(left ?? []).map((line) => `still running after the kill: ${line}`)];
  const reasons = [...extra, ...verdict.reasons];
  const verdictNow = { pass: reasons.length === 0, reasons };
  return report(plug, { variant, record, verdict: verdictNow, backSeconds, left, restartedBy });
}

async function demo(plug: Plug): Promise<number> {
  const before = midPort(plug);
  const file = join(plugDir(plug, before.night), `${stamp(before.ts)}.json`);
  writeRunFile(file, `${JSON.stringify({ variant: "live-demo", ...before }, null, 2)}\n`);
  const left = await pull(plug, before);
  // Taken again now that nothing can write: this is the state the night has to resume from.
  const record = { ...before, ...snapshot(plug, before.night, before.unit), ts: before.ts };
  return finish(plug, "live-demo", record, Date.now(), left);
}

/** Records the night, and keeps the record current until the power goes. */
async function mark(plug: Plug): Promise<number> {
  const first = midPort(plug);
  const file = join(plugDir(plug, first.night), "mark.json");
  const write = (): void => writeRunFile(file, `${JSON.stringify({ ...first, ...snapshot(plug, first.night, first.unit) })}\n`);
  write();
  plug.print("Marked. Leave this running and cut the power now; after logging in run: npm run plug -- --check");
  while (!plug.signal?.aborted && isAlive(first.pids.porter)) {
    await sleep(plug.pollMs);
    if (isAlive(first.pids.porter)) write();
  }
  if (!plug.signal?.aborted) plug.print("The Porter ended before the power did: mark again while it is mid-port.");
  return 0;
}

async function check(plug: Plug): Promise<number> {
  const night = latestNight(plug.runsDir, plug.config.watchdog.nightBudgetSeconds);
  const text = night && readIfExists(join(plugDir(plug, night.night), "mark.json"));
  if (text === undefined) throw new Refused("no mark for the newest night: run npm run plug -- --mark first");
  const record = JSON.parse(text) as PlugRecord;
  const boot = plug.bootTime();
  if (boot === undefined) throw new Refused("cannot tell when the Mac started: boot time MISSING");
  if (boot <= Date.parse(record.ts)) throw new Refused("the Mac has not restarted since the mark");
  return finish(plug, "power-button", record, boot, null);
}

/** Refused (exit 1) until the plug could be pulled; nothing is touched. */
async function ready(plug: Plug): Promise<number> {
  midPort(plug);
  plug.print("ready: the Porter is mid-port");
  return 0;
}

const MODES: Record<string, (plug: Plug) => Promise<number>> = {
  "": demo,
  "--auto": (plug) => demo({ ...plug, auto: true }),
  "--ready": ready,
  "--mark": mark,
  "--check": check,
};

export async function runPlug(args: string[], options: PlugOptions): Promise<number> {
  const plug = withDefaults(options);
  const name = args.join(" ");
  const mode = Object.hasOwn(MODES, name) ? MODES[name] : undefined;
  if (mode === undefined) {
    plug.print("usage: npm run plug [-- --auto | --ready | --mark | --check]  (--at is not built)");
    return 2;
  }
  try {
    return await mode(plug);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    plug.print(`plug refused: ${error.message}`);
    return 1;
  }
}

if (import.meta.main) {
  const root = join(import.meta.dirname, "..");
  const config = loadConfig(join(root, "moonrust.config.json"));
  process.exitCode = await runPlug(process.argv.slice(2), { root, config });
}
