// Recorded child PIDs. A process is only stopped if its command line shows that we started it.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { readIfExists, writeRunFile } from "../state/files.ts";

export type StopResult = "no-record" | "gone" | "foreign" | "stopped";

export function recordPid(pidFile: string, pid: number): void {
  writeRunFile(pidFile, `${pid}\n`);
}

export function readPid(pidFile: string): number | undefined {
  const pid = Number(readIfExists(pidFile)?.trim());
  // 0 and 1 would signal our own group or init.
  return Number.isInteger(pid) && pid > 1 && pid !== process.pid ? pid : undefined;
}

/** Signal 0 to a PID, or to a whole process group when `target` is negative. */
export function isAlive(target: number): boolean {
  try {
    process.kill(target, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * The command line of `pid`, or "" when there is no such process. Throws if `ps` itself cannot run:
 * taking that for someone else's process would silently switch the orphan rule off.
 */
export function commandLine(pid: number, ps = "/bin/ps"): string {
  const args = ["-ww", "-o", "command=", "-p", String(pid)];
  try {
    return execFileSync(ps, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    if ((error as { status?: number | null }).status === 1) return ""; // ps found no such process.
    throw new Error(`cannot read the command line of process ${pid} with ${ps}`, { cause: error });
  }
}

/** Whether `id` is in the command line, and not only as the start of a later id such as `<night>-2`. */
export function carriesId(command: string, id: string): boolean {
  if (id === "") return false;
  for (let at = command.indexOf(id); at !== -1; at = command.indexOf(id, at + 1)) {
    const rest = command.slice(at + id.length);
    if (!/^(?:\d|-\d+(?:-|\s|$))/.test(rest)) return true;
  }
  return false;
}

function send(target: number, signal: NodeJS.Signals): void {
  try {
    process.kill(target, signal);
  } catch {
    // Already gone.
  }
}

async function goneWithin(target: number, milliseconds: number): Promise<boolean> {
  const deadline = Date.now() + milliseconds;
  while (isAlive(target)) {
    if (Date.now() >= deadline) return false;
    await sleep(20);
  }
  return true;
}

/** SIGTERM, then SIGKILL after `graceMs`. A negative `target` is a process group. */
export async function terminate(target: number, graceMs = 5000): Promise<void> {
  if (!isAlive(target)) return;
  send(target, "SIGTERM");
  if (await goneWithin(target, graceMs)) return;
  send(target, "SIGKILL");
  await goneWithin(target, 1000);
}

/** Stops the process recorded in `pidFile`, with its group if it leads one, if it is still ours. */
export async function stopRecorded(pidFile: string, expectedId: string, graceMs?: number): Promise<StopResult> {
  const pid = readPid(pidFile);
  if (pid === undefined) return "no-record";
  let result: StopResult = "gone";
  if (isAlive(pid)) {
    result = carriesId(commandLine(pid), expectedId) ? "stopped" : "foreign";
  }
  if (result === "stopped") await terminate(isAlive(-pid) ? -pid : pid, graceMs);
  rmSync(pidFile, { force: true });
  return result;
}
