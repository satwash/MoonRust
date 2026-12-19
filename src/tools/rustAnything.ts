// The spine's only way to run rust-anything. Commands and flags are checked against the config.
import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import type { RustAnythingPolicy } from "../config.ts";

export interface RustAnythingCall {
  /** Absolute path of the real binary, never the Porter's wrapper. */
  bin: string;
  command: string;
  crateDir: string;
  flags?: string[];
  policy: RustAnythingPolicy;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export interface RustAnythingResult {
  args: string[];
  /** Null when a signal ended the process. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** The parsed `--json` report, when there is one. */
  report: unknown;
}

export class RefusedCommand extends Error {}

const WITH_JSON = new Set(["diff", "gate", "bench", "fuzz"]);

/** The argument list for a call, or `RefusedCommand`. */
export function rustAnythingArgs(call: RustAnythingCall): string[] {
  const { bin, command, crateDir, policy, flags = [] } = call;
  if (!isAbsolute(bin)) throw new RefusedCommand(`rust-anything must be given by absolute path, got ${bin}`);
  if (!policy.allowedCommands.includes(command)) throw new RefusedCommand(`command not allowed: ${command}`);
  if (crateDir.startsWith("-")) throw new RefusedCommand(`crate folder looks like a flag: ${crateDir}`);
  const forbidden = flags.find((flag) => policy.forbiddenFlags.includes(flag.split("=", 1)[0] ?? flag));
  if (forbidden !== undefined) throw new RefusedCommand(`forbidden flag: ${forbidden}`);
  const json = WITH_JSON.has(command) && !flags.includes("--json") ? ["--json"] : [];
  return [command, crateDir, ...json, ...flags];
}

function parseReport(command: string, stdout: string): unknown {
  if (!WITH_JSON.has(command)) return undefined;
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
}

/** Runs the call. A non-zero exit is a result; only a refusal or a failure to run throws. */
export async function runRustAnything(call: RustAnythingCall): Promise<RustAnythingResult> {
  const args = rustAnythingArgs(call);
  const options = { env: call.env, cwd: call.cwd, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" as const };
  return new Promise((resolve, reject) => {
    execFile(call.bin, args, options, (error, stdout, stderr) => {
      // A string code (ENOENT, output too large) means there is no exit status to report.
      if (typeof error?.code === "string") {
        // Node's callback type drops the `Error` base; the value itself is one.
        const failure: Error = error;
        return reject(failure);
      }
      const exitCode = error === null ? 0 : (error.code ?? null);
      resolve({ args, exitCode, stdout, stderr, report: parseReport(call.command, stdout) });
    });
  });
}
