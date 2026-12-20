// `npm run preflight`: is this Mac ready for a night? Read-only: it changes no setting. The one file it
// writes is a test screenshot in the temp folder, which it opens (`--no-open` leaves it closed).
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, type Config } from "./config.ts";
import { launchdLoaded } from "./plug.ts";
import { findProgram } from "./shift.ts";
import { redactHome } from "./state/files.ts";
import { freeGB, parsePower } from "./tools/machine.ts";

export const MIN_FREE_GB = 10;

export interface PreflightOptions {
  root: string;
  config: Config;
  env?: NodeJS.ProcessEnv;
  print?: (line: string) => void;
  launchd?: () => boolean;
  freeDisk?: (folder: string) => number | null;
  /** Where the test screenshot goes. */
  shot?: string;
}

interface Result {
  /** A warning does not stop a night. */
  mark: "✓" | "✗" | "!";
  text: string;
}

const pass = (ok: boolean, text: string): Result => ({ mark: ok ? "✓" : "✗", text });
const warn = (ok: boolean, text: string): Result => ({ mark: ok ? "✓" : "!", text });

/** The program's output, or undefined when it cannot be run. */
function output(env: NodeJS.ProcessEnv, program: string, args: string[]): string | undefined {
  try {
    // By absolute path: a relative PATH entry is never run.
    const path = findProgram(program, env["PATH"]);
    return execFileSync(path, args, { env, encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

function installed(env: NodeJS.ProcessEnv, name: string): boolean {
  try {
    findProgram(name, env["PATH"]);
    return true;
  } catch {
    return false;
  }
}

function settings(env: NodeJS.ProcessEnv): Result[] {
  const power = parsePower(output(env, "pmset", ["-g", "batt"]) ?? "");
  const display = /^[ \t]*displaysleep[ \t]+(\d+)/m.exec(output(env, "pmset", ["-g"]) ?? "")?.[1];
  const saver = output(env, "defaults", ["-currentHost", "read", "com.apple.screensaver", "idleTime"])?.trim();
  const never = (value: string | undefined, unit: string): string => {
    if (value === undefined) return "MISSING (set it to Never once)";
    return value === "0" ? "never" : `after ${value} ${unit} (set Never)`;
  };
  return [
    pass(power === "AC", `power: ${power ?? "MISSING"}`),
    pass(display === "0", `display sleep: ${never(display, "min")}`),
    pass(saver === "0", `screen saver: ${never(saver, "s")}`),
  ];
}

function screenshot(env: NodeJS.ProcessEnv, file: string, open: boolean): Result {
  const taken = output(env, "screencapture", ["-x", "-m", "-t", "jpg", file]) !== undefined;
  if (!taken || !(statSync(file, { throwIfNoEntry: false })?.size ?? 0)) {
    return pass(false, "test screenshot: MISSING (is Screen Recording allowed for this terminal?)");
  }
  const shown = open && output(env, "open", [file]) !== undefined;
  const how = shown ? "opened" : "not opened";
  return pass(true, `test screenshot ${redactHome(file)} ${how}: check that your windows show, not just the wallpaper`);
}

function checks(options: PreflightOptions, open: boolean): Result[] {
  const { root, config, env = process.env, launchd = launchdLoaded, freeDisk = freeGB } = options;
  const free = freeDisk(root);
  const stop = existsSync(join(root, config.watchdog.stopFile));
  const ffmpeg = installed(env, "ffmpeg");
  return [
    ...settings(env),
    pass(free !== null && free >= MIN_FREE_GB, `disk free: ${free ?? "MISSING"} GB (${MIN_FREE_GB} needed)`),
    pass(installed(env, "tmux"), "tmux"),
    pass(installed(env, "jq"), "jq"),
    warn(ffmpeg, ffmpeg ? "ffmpeg" : "ffmpeg is missing (optional: no time-lapse video, no rough cut)"),
    warn(launchd(), "launchd job loaded (build 04; optional)"),
    pass(!stop, stop ? `${config.watchdog.stopFile} file is there: remove it` : "no STOP file"),
    // Only whether it is set: the value is never printed.
    pass(Boolean(env["GEMINI_API_KEY"]), "GEMINI_API_KEY is set"),
    screenshot(env, options.shot ?? join(tmpdir(), `moonrust-preflight-${process.pid}.jpg`), open),
  ];
}

/** Exit 1 when any check is ✗. */
export function runPreflight(args: string[], options: PreflightOptions): number {
  const { print = (line) => console.log(line) } = options;
  const results = checks(options, !args.includes("--no-open"));
  for (const { mark, text } of results) print(`${mark} ${text}`);
  const failed = results.filter((result) => result.mark === "✗").length;
  print(failed === 0 ? "preflight: ready" : `preflight: ${failed} ✗, not ready`);
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, "..");
  const config = loadConfig(join(root, "moonrust.config.json"));
  process.exitCode = runPreflight(process.argv.slice(2), { root, config });
}
