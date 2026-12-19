import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { loadConfig, type WatchdogConfig } from "../src/config.ts";
import { readJsonl } from "../src/state/files.ts";
import { appendLedger, readLedger } from "../src/state/ledger.ts";
import { isFinished, openNight } from "../src/state/night.ts";
import { isAlive, recordPid, terminate } from "../src/tools/processes.ts";
import { main, runWatchdog, type WatchdogOptions } from "../src/watchdog.ts";
import { put, tempDir } from "./helpers.ts";

const realConfig = join(import.meta.dirname, "..", "moonrust.config.json");
const ledgerModule = join(import.meta.dirname, "..", "src", "state", "ledger.ts");

/**
 * A project whose shift is a fake: a Node script with `root`, `night`, `run` (1 on the first start),
 * `step(name, status)` and `hang()` in scope.
 */
function project(body: string, limits: Partial<WatchdogConfig> = {}) {
  const root = tempDir();
  const config = loadConfig(realConfig);
  Object.assign(config.watchdog, limits);
  const shift = put(
    root,
    "shift.mjs",
    `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { appendLedger } from ${JSON.stringify(ledgerModule)};
const root = ${JSON.stringify(root)};
const night = process.argv[process.argv.indexOf("--night") + 1];
appendFileSync(root + "/starts", process.pid + "\\n");
const run = readFileSync(root + "/starts", "utf8").trim().split("\\n").length;
let steps = 0;
const step = (name, status = "done") =>
  appendLedger(root + "/runs", { night, unit: "ms", step: name, attempt: run, try: ++steps, status });
const hang = () => setInterval(() => {}, 1000);
const background = () => {
  const child = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
  writeFileSync(root + "/child", String(child.pid));
  child.unref();
};
${body}
`,
  );
  const options: WatchdogOptions = { root, config, shift: [process.execPath, shift], pollMs: 20, graceMs: 300 };
  const runsDir = join(root, "runs");
  const starts = (): number[] => (existsSync(join(root, "starts")) ? readFileSync(join(root, "starts"), "utf8").trim().split("\n").map(Number) : []);
  const childPid = (): number => Number(readFileSync(join(root, "child"), "utf8"));
  return { root, runsDir, options, config, starts, childPid };
}

const ledgerOf = (runsDir: string, night: string) =>
  readLedger(runsDir, night).map((entry) => `${entry.unit}:${entry.step}:${entry.status}`);

async function until(condition: () => boolean): Promise<void> {
  for (let waited = 0; !condition(); waited += 20) {
    if (waited > 5000) throw new Error("timed out waiting");
    await sleep(20);
  }
}

describe("watchdog", { timeout: 20_000 }, () => {
  it("runs a shift to the end, marks the night finished and writes a heartbeat", async () => {
    const { runsDir, options, starts } = project(`step("start"); step("record"); background();`);
    const result = await runWatchdog(options);
    const night = result.night as string;
    expect(result).toMatchObject({ outcome: "finished", restarts: 0 });
    expect(isFinished(runsDir, night)).toBe(true);
    expect(starts()).toHaveLength(1);
    expect(ledgerOf(runsDir, night)).toEqual([
      "_watchdog:shift-start:started",
      "ms:start:done",
      "ms:record:done",
      "_watchdog:shift-exit:finished",
    ]);
    const [beat] = readJsonl<Record<string, unknown>>(join(runsDir, night, "heartbeat.jsonl"));
    expect(beat).toMatchObject({ pid: starts()[0] });
    expect(Object.keys(beat ?? {})).toEqual([
      ...["ts", "pid", "unit", "step", "elapsedSeconds"],
      ...["hidIdleSeconds", "power", "diskFreeGB"],
    ]);
    expect(beat?.["diskFreeGB"]).toBeGreaterThan(0);
    expect(existsSync(join(runsDir, night, "shift.pid"))).toBe(false);
  });

  it("records its own pid while it runs, for `npm run plug`", async () => {
    const { root, runsDir, options } = project(
      `writeFileSync(root + "/seen", readFileSync(root + "/runs/" + night + "/watchdog.pid", "utf8"));`,
    );
    const result = await runWatchdog(options);
    expect(readFileSync(join(root, "seen"), "utf8")).toBe(`${process.pid}\n`);
    expect(existsSync(join(runsDir, result.night as string, "watchdog.pid"))).toBe(false);
  });

  it("leaves nothing the shift started running", async () => {
    const { options, childPid } = project(`background();`);
    await runWatchdog(options);
    await until(() => !isAlive(childPid()));
    expect(isAlive(childPid())).toBe(false);
  });

  it("restarts a crashed shift", async () => {
    const { runsDir, options } = project(`step("start"); if (run < 3) process.exit(1);`);
    const result = await runWatchdog(options);
    expect(result).toMatchObject({ outcome: "finished", restarts: 2 });
    expect(ledgerOf(runsDir, result.night as string).filter((line) => line.includes("crashed"))).toHaveLength(2);
  });

  it("gives up after 3 restarts and leaves the night to be resumed", async () => {
    const { runsDir, options, starts } = project(`process.kill(process.pid, "SIGKILL");`);
    const result = await runWatchdog(options);
    expect(result).toMatchObject({ outcome: "gave-up", restarts: 3 });
    expect(starts()).toHaveLength(4);
    expect(isFinished(runsDir, result.night as string)).toBe(false);

    const again = await runWatchdog(options);
    expect(again.night).toBe(result.night);
    expect(ledgerOf(runsDir, again.night as string).filter((line) => line.includes("shift-start"))).toHaveLength(8);
  });

  it("counts a shift that cannot be started as a crash", async () => {
    const { options } = project("");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runWatchdog({ ...options, shift: ["/nonexistent/node"] });
    expect(result).toMatchObject({ outcome: "gave-up", restarts: 3 });
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("stops a stuck step with its whole process group, then restarts", async () => {
    const { runsDir, options, starts, childPid } = project(
      `step("start"); if (run === 1) { background(); hang(); }`,
      { stuckStepSeconds: 2 },
    );
    const result = await runWatchdog(options);
    expect(result).toMatchObject({ outcome: "finished", restarts: 1 });
    expect(isAlive(starts()[0] as number)).toBe(false);
    await until(() => !isAlive(childPid()));
    const exit = readLedger(runsDir, result.night as string).find((entry) => entry.step === "shift-exit");
    expect(exit?.data).toMatchObject({ cause: "stuck" });
  });

  it("does not call a step stuck while ledger lines keep coming", async () => {
    const { options } = project(
      `for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 400)); step("s" + i); }`,
      { stuckStepSeconds: 2 },
    );
    expect(await runWatchdog(options)).toMatchObject({ outcome: "finished", restarts: 0 });
  });

  it("ends the night when the budget is spent", async () => {
    const { runsDir, options, starts } = project(`hang();`, { nightBudgetSeconds: 2 });
    const result = await runWatchdog(options);
    expect(result).toMatchObject({ outcome: "budget", restarts: 0 });
    expect(isFinished(runsDir, result.night as string)).toBe(true);
    expect(isAlive(starts()[0] as number)).toBe(false);
  });

  it("does not start while the STOP file is there", async () => {
    const { root, options, starts, runsDir } = project("");
    put(root, "STOP");
    expect(await runWatchdog(options)).toEqual({ outcome: "stopped", restarts: 0 });
    expect(starts()).toEqual([]);
    expect(existsSync(runsDir)).toBe(false);
  });

  it("on STOP lets the running step finish, then stops without finishing the night", async () => {
    const { root, runsDir, options, starts } = project(
      `writeFileSync(root + "/STOP", "");
await new Promise((r) => setTimeout(r, 300));
step("port-1", "retry");
await new Promise((r) => setTimeout(r, 600));
step("port-1");
hang();`,
    );
    const result = await runWatchdog(options);
    expect(result).toMatchObject({ outcome: "stopped", restarts: 0 });
    expect(ledgerOf(runsDir, result.night as string)).toContain("ms:port-1:done");
    expect(isFinished(runsDir, result.night as string)).toBe(false);
    expect(isAlive(starts()[0] as number)).toBe(false);
    expect(existsSync(join(root, "STOP"))).toBe(true);
  });

  it("does not finish or restart a shift that exits on STOP", async () => {
    const { options } = project(`writeFileSync(root + "/STOP", "");`);
    expect(await runWatchdog(options)).toMatchObject({ outcome: "stopped", restarts: 0 });
  });

  it("stops the shift when the watchdog is told to stop", async () => {
    const { runsDir, options, starts } = project(`hang();`);
    const controller = new AbortController();
    const running = runWatchdog({ ...options, signal: controller.signal });
    await until(() => starts().length === 1);
    controller.abort();
    const result = await running;
    expect(result.outcome).toBe("interrupted");
    expect(isAlive(starts()[0] as number)).toBe(false);
    expect(isFinished(runsDir, result.night as string)).toBe(false);
  });

  it("stops the orphan shift and Porter of its night first, and nothing else", async () => {
    const { runsDir, options, config } = project("");
    const { night } = openNight(runsDir, config.watchdog.nightBudgetSeconds);
    const orphan = (...args: string[]): number => {
      const child = spawn("/bin/sh", ["-c", "sleep 30 & wait", "sh", ...args], { detached: true, stdio: "ignore" });
      return child.pid as number;
    };
    const shift = orphan("--night", night);
    const porter = orphan("--session-id", `porter-${night}-ms-a1`);
    const foreign = orphan("unrelated");
    recordPid(join(runsDir, night, "shift.pid"), shift);
    recordPid(join(runsDir, night, "ms", "porter.pid"), porter);
    recordPid(join(runsDir, night, "other", "porter.pid"), foreign);
    appendLedger(runsDir, { night, unit: "ms", step: "start", attempt: 1, status: "done" });
    await sleep(100);
    try {
      expect(await runWatchdog(options)).toMatchObject({ night, outcome: "finished" });
      expect([isAlive(shift), isAlive(porter), isAlive(foreign)]).toEqual([false, false, true]);
      expect(readdirSync(join(runsDir, night, "ms"))).toEqual([]);
    } finally {
      await terminate(-foreign, 100);
    }
  });
});

describe("watchdog command", { timeout: 20_000 }, () => {
  function command(body: string) {
    const made = project(body);
    put(made.root, "moonrust.config.json", readFileSync(realConfig, "utf8"));
    return made;
  }

  it("exits 0 for a finished night and 1 when it gives up", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const finished = command("");
    expect(await main(finished.root, finished.options.shift)).toBe(0);
    const failing = command("process.exit(2);");
    expect(await main(failing.root, failing.options.shift)).toBe(1);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("gave-up, 3 restarts"));
    log.mockRestore();
  });

  it("says so when there is no shift to run", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { root } = command("");
    expect(await main(root)).toBe(1);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("src/shift.ts"));
    errors.mockRestore();
  });
});
