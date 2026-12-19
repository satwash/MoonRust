// The watchdog -> shift -> tirion process tree, from `ps`.
import { execFileSync } from "node:child_process";

export interface Process {
  pid: number;
  ppid: number;
  pgid: number;
  elapsed: string;
  command: string;
}

export function parseProcesses(output: string): Process[] {
  return output.split("\n").flatMap((line) => {
    const [, pid, ppid, pgid, elapsed = "", command = ""] =
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S.*)$/.exec(line) ?? [];
    return pid === undefined ? [] : [{ pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), elapsed, command }];
  });
}

/** Undefined when `ps` cannot run. */
export function listProcesses(ps = "/bin/ps"): Process[] | undefined {
  try {
    const args = ["-A", "-ww", "-o", "pid=,ppid=,pgid=,etime=,command="];
    const options = { encoding: "utf8", timeout: 5000, maxBuffer: 32 * 1024 * 1024 } as const;
    return parseProcesses(execFileSync(ps, args, { ...options, stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return undefined;
  }
}

/** What a process is to a night, or undefined. An editor that has `watchdog.ts` open is not one. */
function roleOf(command: string): string | undefined {
  const [program = "", ...args] = command.split(/\s+/);
  if (/(?:^|\/)node$/.test(program)) {
    const script = args.find((arg) => /(?:^|\/)src\/(?:watchdog|shift)\.ts$/.test(arg));
    if (script !== undefined) return script.endsWith("watchdog.ts") ? "watchdog" : "shift";
  }
  if (args.some((arg, index) => arg === "--session-id" && /^porter-\d{4}-/.test(args[index + 1] ?? ""))) return "tirion";
  return /(?:^|\/)claude$/.test(program) ? "claude" : undefined;
}

/** One line per process of the night, children indented under their parent. */
export function processTree(processes: Process[]): string[] {
  const byPid = new Map(processes.map((entry) => [entry.pid, entry]));
  // `claude` alone may be anyone's: it only counts below one of ours.
  const ours = (entry: Process): boolean => ![undefined, "claude"].includes(roleOf(entry.command));
  const below = (entry: Process): boolean => {
    const seen = new Set<number>([entry.pid]);
    for (let up = byPid.get(entry.ppid); up && !seen.has(up.pid); up = byPid.get(up.ppid)) {
      if (ours(up)) return true;
      seen.add(up.pid);
    }
    return false;
  };
  const lines: string[] = [];
  const visit = (entry: Process, depth: number): void => {
    const { pid, pgid, elapsed, command } = entry;
    const role = roleOf(command);
    lines.push(`${"  ".repeat(depth)}${role ?? "└"}  pid ${pid}  pgid ${pgid}  ${elapsed}  ${command}`);
    for (const child of processes.filter((other) => other.ppid === pid && other.pid !== pid)) visit(child, depth + 1);
  };
  for (const entry of processes) if (ours(entry) && !below(entry)) visit(entry, 0);
  return lines;
}
