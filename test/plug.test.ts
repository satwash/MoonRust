import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { bootTime, launchdLoaded, runPlug, type PlugOptions } from "../src/plug.ts";
import { appendJsonl, fileSha256, readJsonl } from "../src/state/files.ts";
import { appendLedger } from "../src/state/ledger.ts";
import { judgePlug, type PlugRecord } from "../src/tools/plugVerdict.ts";
import { isAlive, terminate } from "../src/tools/processes.ts";
import { put, script, tempDir } from "./helpers.ts";

const NIGHT = "2026-12-19";
const SESSION = `porter-${NIGHT}-ms-a1`;
const groups: number[] = [];

afterEach(async () => {
  for (const pid of groups.splice(0)) await terminate(-pid, 0);
});

const later = (seconds = 2): string => new Date(Date.now() + seconds * 1000).toISOString();

/** A night folder with a running watchdog, shift and Porter, seen through a fake `ps`. */
function night(options: { toolLines?: number; watchdogFolder?: string } = {}) {
  const root = tempDir();
  const config = loadConfig(join(import.meta.dirname, "..", "moonrust.config.json"));
  config.targetsDir = "targets";
  const runs = join(root, "runs");
  const dir = join(runs, NIGHT);
  const unitDir = join(dir, "ms");
  const port = put(root, "targets/ts/ms/rust/index-rs/src/port.rs", "fn a() {}\nfn b() {}\n");
  put(dir, "night.json", JSON.stringify({ night: NIGHT, startedAt: new Date().toISOString() }));

  const table: string[] = [];
  const start = (command: string): number => {
    const child = spawn("/bin/sh", ["-c", "sleep 30 & wait"], { detached: true, stdio: "ignore" });
    const pid = child.pid as number;
    groups.push(pid);
    table.push(`${pid} 1 ${pid} 00:01 ${command}`);
    writeFileSync(join(root, "table"), `${table.join("\n")}\n`);
    return pid;
  };
  const pids = {
    watchdog: start(`node ${options.watchdogFolder ?? root}/src/watchdog.ts`),
    shift: start(`node ${root}/src/shift.ts --night ${NIGHT}`),
    porter: start(`node ${root}/test/fake-porter.mjs --session-id ${SESSION} --timeout 9`),
  };
  put(dir, "watchdog.pid", `${pids.watchdog}\n`);
  put(dir, "shift.pid", `${pids.shift}\n`);
  put(unitDir, "porter.pid", `${pids.porter}\n`);
  const header = (ts: string, session: string, state: string) =>
    `10:00:00 === try: time ${ts}, model m, session ${session}, ${state} ===\n10:00:00 port.rs sha256 ${fileSha256(port)}\n`;
  const tools = "10:00:01 tool: read\n".repeat(options.toolLines ?? 3);
  const logFile = put(unitDir, "porter-a1.log", `${header(new Date().toISOString(), SESSION, "new")}${tools}`);

  const line = (unit: string, step: string, attempt: number, status: string): void => {
    appendLedger(runs, { night: NIGHT, unit, step, attempt, status, ts: later() });
  };
  line("_watchdog", "shift-start", 1, "started");
  line("ms", "fetch", 1, "done");

  const ps = script(
    root,
    "ps",
    `if [ "$1" = -A ]; then
  while read -r pid rest; do kill -0 "$pid" 2>/dev/null && echo "$pid $rest"; done <'${root}/table'; exit 0
fi
awk -v p="$5" '$1 == p { $1 = $2 = $3 = $4 = ""; sub(/^ +/, ""); print; found = 1 } END { exit !found }' '${root}/table'`,
  );

  /** What a night that comes back the right way writes. */
  const resume = (session = SESSION, state = "resumed"): void => {
    line("_watchdog", "shift-start", 2, "started");
    appendJsonl(join(unitDir, "omega-events.jsonl"), { ts: later(), kind: "workflow.started", resumedAt: ["port-1"] });
    writeFileSync(logFile, `${readFileSync(logFile, "utf8")}${header(later(), session, state)}`);
    line("ms", "port-1", 1, "done");
  };

  const printed: string[] = [];
  let started = 0;
  const plug = (args: string[] = [], overrides: Partial<PlugOptions> = {}) =>
    runPlug(args, {
      root,
      config,
      ps,
      print: (text) => printed.push(text),
      launchd: () => false,
      waitForEnter: async () => true,
      startNight: () => {
        started += 1;
        resume();
      },
      timeoutMs: 2000,
      pollMs: 10,
      ...overrides,
    });

  return {
    root,
    runs,
    dir,
    port,
    pids,
    plug,
    resume,
    text: () => printed.join("\n"),
    started: () => started,
    results: () => readJsonl<Record<string, unknown>>(join(runs, "kill-test.jsonl")),
  };
}

describe("pulling the plug", () => {
  it("says with --ready whether it could be pulled, and pulls nothing", async () => {
    const early = night({ toolLines: 1 });
    expect(await early.plug(["--ready"])).toBe(1);
    const made = night();
    expect(await made.plug(["--ready"])).toBe(0);
    expect(Object.values(made.pids).every((pid) => isAlive(pid))).toBe(true);
    expect(made.results()).toEqual([]);
  });

  it("starts the night again by itself with --auto, and records that nobody was asked", async () => {
    const made = night();
    const waitForEnter = async (): Promise<boolean> => Promise.reject(new Error("must not ask"));
    expect(await made.plug(["--auto"], { waitForEnter })).toBe(0);
    expect(made.started()).toBe(1);
    expect(made.results()).toMatchObject([{ pass: true, restartedBy: "script" }]);
  });

  it("kills the three processes, starts the night again and passes", async () => {
    const made = night();
    expect(await made.plug()).toBe(0);
    expect(Object.values(made.pids).some((pid) => isAlive(pid))).toBe(false);
    expect(made.text()).toMatch(/PULLING THE PLUG \d\d:\d\d:\d\d/);
    expect(made.text()).toContain("0 MoonRust processes left");
    expect(made.text()).toContain("PASS");
    expect(made.started()).toBe(1);
    const [file = ""] = readdirSync(join(made.dir, "plug"));
    expect(file).toMatch(/^\d{6}\.json$/);
    expect(JSON.parse(readFileSync(join(made.dir, "plug", file), "utf8"))).toMatchObject({
      variant: "live-demo",
      attempt: 1,
      sessionId: SESSION,
      ledgerLines: 2,
      lastKey: "ms fetch 1 1",
      portSha256: fileSha256(made.port),
      portLines: 2,
      pids: made.pids,
      launchd: false,
      left: [],
      pass: true,
    });
    expect(made.results()).toHaveLength(1);
  });

  it("touches nothing when launchd brings the night back", async () => {
    const made = night();
    setTimeout(() => made.resume(), 700);
    const waitForEnter = async (): Promise<boolean> => Promise.reject(new Error("must not ask"));
    expect(await made.plug([], { launchd: () => true, waitForEnter })).toBe(0);
    expect(made.started()).toBe(0);
  });

  it("fails when no ledger line comes, and when the night is not started again", async () => {
    const silent = night();
    expect(await silent.plug([], { startNight: () => {}, timeoutMs: 50 })).toBe(1);
    expect(silent.text()).toContain("no new ledger line after the plug");
    expect(silent.text()).toContain("back in MISSING");

    const left = night();
    expect(await left.plug([], { waitForEnter: async () => false })).toBe(1);
    expect(left.text()).toContain("not started again: no Enter");
    expect(left.results()[0]).toMatchObject({ pass: false, backSeconds: null });
  });

  it.each([
    ["fewer than 3 tool lines", { toolLines: 2 }, "2 tool lines"],
    ["a watchdog of another checkout", { watchdogFolder: "/elsewhere" }, "no watchdog of this folder"],
  ])("refuses with %s, and kills nothing", async (_name, options, why) => {
    const made = night(options);
    expect(await made.plug()).toBe(1);
    expect(made.text()).toContain(why);
    expect(Object.values(made.pids).every((pid) => isAlive(pid))).toBe(true);
  });

  it("does not take a checkout whose name starts with this one's for itself", async () => {
    const made = night();
    const table = readFileSync(join(made.root, "table"), "utf8");
    writeFileSync(join(made.root, "table"), table.replaceAll(`${made.root}/`, `${made.root}-live/`));
    expect(await made.plug()).toBe(1);
    expect(made.text()).toContain("no Porter is running");
  });

  it("refuses with no night, no shift, and arguments it does not know", async () => {
    const made = night();
    put(made.dir, "shift.pid", "999999\n");
    expect(await made.plug()).toBe(1);
    expect(made.text()).toContain("no shift of this folder");
    put(made.dir, "finished.json", JSON.stringify({ ts: later(), reason: "completed" }));
    expect(await made.plug()).toBe(1);
    expect(made.text()).toContain("no night is running");
    expect(await made.plug(["--at", "03:00"])).toBe(2);
  });
});

describe("the power-button test", () => {
  it("marks, keeps the mark current, and passes after a restart", async () => {
    const made = night();
    const power = new AbortController();
    const marking = made.plug(["--mark"], { signal: power.signal });
    writeFileSync(made.port, "fn changed() {}\n");
    await new Promise((done) => setTimeout(done, 200));
    power.abort();
    expect(await marking).toBe(0);
    const mark = JSON.parse(readFileSync(join(made.dir, "plug", "mark.json"), "utf8")) as PlugRecord;
    expect(mark.portSha256).toBe(fileSha256(made.port));

    expect(await made.plug(["--check"], { bootTime: () => 0 })).toBe(1);
    expect(made.text()).toContain("has not restarted");
    expect(await made.plug(["--check"], { bootTime: () => undefined })).toBe(1);

    for (const pid of Object.values(made.pids)) await terminate(-pid, 0);
    expect(await made.plug(["--check"], { bootTime: () => Date.now() + 1000 })).toBe(0);
    expect(made.results()).toMatchObject([{ variant: "power-button", pass: true }]);
  });

  it("says when the Porter ended first, and needs a mark to check", async () => {
    const made = night();
    expect(await made.plug(["--check"])).toBe(1);
    expect(made.text()).toContain("no mark");
    const marking = made.plug(["--mark"]);
    await terminate(-made.pids.porter, 0);
    expect(await marking).toBe(0);
    expect(made.text()).toContain("mark again");
  });
});

describe("plug verdicts", () => {
  const record = (made: ReturnType<typeof night>): PlugRecord => ({
    ts: new Date().toISOString(),
    night: NIGHT,
    unit: "ms",
    attempt: 1,
    sessionId: SESSION,
    ledgerLines: 2,
    lastKey: "ms fetch 1 1",
    portSha256: fileSha256(made.port) ?? null,
    portLines: 2,
    pids: made.pids,
    launchd: false,
  });
  const judge = (made: ReturnType<typeof night>, before: PlugRecord) =>
    judgePlug(made.dir, before, readJsonl(join(made.dir, "ledger.jsonl")));

  it("passes a night that resumed", () => {
    const made = night();
    const before = record(made);
    made.resume();
    expect(judge(made, before)).toEqual({ pass: true, reasons: [] });
  });

  it("gives every reason for a night that did not come back", () => {
    const made = night();
    const { pass, reasons } = judge(made, record(made));
    expect(pass).toBe(false);
    expect(reasons).toEqual([
      "no new ledger line after the plug",
      "1 shift-start lines, at least 2 needed",
      "Omega did not start the workflow again",
      "the Porter was not started again",
    ]);
  });

  it("catches redone work, another session, a reset port.rs and a wrong resume point", () => {
    const made = night();
    const before = { ...record(made), portSha256: "0".repeat(64) };
    const events = join(made.dir, "ms", "omega-events.jsonl");
    appendJsonl(events, { ts: later(), kind: "workflow.started", resumedAt: ["start"] });
    made.resume("porter-other", "new");
    appendJsonl(join(made.dir, "ledger.jsonl"), { night: NIGHT, unit: "ms", step: "fetch", attempt: 1, try: 1 });
    expect(judge(made, before).reasons).toEqual([
      "duplicate ledger line: ms fetch attempt 1 try 1",
      "Omega did not resume at port-1 (resumed at start)",
      `the Porter did not resume session ${SESSION} (got porter-other, new)`,
      "port.rs changed between the kill and the resumed Porter",
    ]);
    expect(judge(made, { ...before, portSha256: null }).reasons).toContain("port.rs sha256 is MISSING");
  });
});

describe("what the Mac says", () => {
  it("reads the boot time and the launchd jobs, and copes with neither", () => {
    const root = tempDir();
    const sysctl = script(root, "sysctl", "echo '{ sec = 1700000000, usec = 1 } date'");
    const launchctl = script(root, "launchctl", "echo '- 0 com.moonrust.night'");
    expect(bootTime(sysctl)).toBe(1_700_000_000_000);
    expect(bootTime("/nonexistent")).toBeUndefined();
    expect(launchdLoaded(launchctl)).toBe(true);
    expect(launchdLoaded("/nonexistent")).toBe(false);
  });
});
