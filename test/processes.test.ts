import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { carriesId, commandLine, isAlive, recordPid, stopRecorded, terminate } from "../src/tools/processes.ts";
import { put, tempDir } from "./helpers.ts";

const groups: number[] = [];

afterEach(async () => {
  for (const pid of groups.splice(0)) await terminate(-pid, 0);
});

/** A shell, leading its own group, whose command line carries `id` and which runs `body`. */
function start(id: string, body = "sleep 30 & wait"): number {
  const child = spawn("/bin/sh", ["-c", body, "sh", "--night", id], { detached: true, stdio: "ignore" });
  const pid = child.pid as number;
  groups.push(pid);
  return pid;
}

describe("carriesId", () => {
  it.each([
    "node shift.ts --night 2026-12-19",
    "tirion --session-id porter-2026-12-19-ms-a1 --timeout 2",
  ])("finds the night in %j", (command) => {
    expect(carriesId(command, "2026-12-19")).toBe(true);
  });

  it.each([
    "node shift.ts --night 2026-12-19-2",
    "tirion --session-id porter-2026-12-19-2-ms-a1",
    "sleep 100",
  ])("does not find it in %j", (command) => {
    expect(carriesId(command, "2026-12-19")).toBe(false);
  });

  it("tells attempt 1 from attempt 10, and never matches nothing", () => {
    expect(carriesId("porter-n-ms-a10", "porter-n-ms-a1")).toBe(false);
    expect(carriesId("anything", "")).toBe(false);
  });
});

describe("commandLine", () => {
  it("fails loudly when ps cannot run, instead of reporting an unknown process", () => {
    expect(() => commandLine(process.pid, "/nonexistent/ps")).toThrow(/cannot read the command line/);
  });
});

describe("stopRecorded", () => {
  const pidFile = () => join(tempDir(), "shift.pid");

  it("stops a recorded process and its whole group", async () => {
    const file = pidFile();
    const pid = start("2026-12-19");
    recordPid(file, pid);
    await sleep(100);
    expect(await stopRecorded(file, "2026-12-19", 1000)).toBe("stopped");
    expect(isAlive(-pid)).toBe(false);
    expect(existsSync(file)).toBe(false);
  });

  it("kills what ignores SIGTERM", async () => {
    const file = pidFile();
    const pid = start("2026-12-19", "trap '' TERM; sleep 30 & wait");
    recordPid(file, pid);
    await sleep(100);
    expect(await stopRecorded(file, "2026-12-19", 100)).toBe("stopped");
    expect(isAlive(-pid)).toBe(false);
  });

  it("leaves a process alone whose command line does not carry the id", async () => {
    const file = pidFile();
    const pid = start("2026-12-19-2");
    recordPid(file, pid);
    await sleep(100);
    expect(await stopRecorded(file, "2026-12-19", 100)).toBe("foreign");
    expect(isAlive(pid)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it("reports a process that is already gone", async () => {
    const file = pidFile();
    const pid = start("2026-12-19", "exit 0");
    recordPid(file, pid);
    while (isAlive(pid)) await sleep(10);
    expect(await stopRecorded(file, "2026-12-19")).toBe("gone");
  });

  it.each(["", "abc", "0", "1", "-5", String(process.pid)])("never signals a recorded %j", async (content) => {
    const file = put(tempDir(), "porter.pid", content);
    expect(await stopRecorded(file, "2026-12-19")).toBe("no-record");
  });
});
