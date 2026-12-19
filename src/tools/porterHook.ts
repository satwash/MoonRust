// The Porter's PreToolUse hook: see "Porter hook" in docs/ARCHITECTURE.md. The boundary for its tools.
// Copied to .porter-home/ before each run, so it imports nothing but Node. Usage:
//   node porter-hook.mts   (hook payload on stdin, settings in porter-hook.json next to the script)
// Exit 0 allows the call. Exit 2 refuses it; Tirion ignores every other code, so refusing is the default.
import { appendFileSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

interface Settings {
  /** The whole targets repo: where the Porter may read. */
  targetsDir: string;
  /** The unit's crate: where the Porter may write. */
  crateDir: string;
  /** One line per call, allowed or not. */
  logFile: string;
}

type Input = Record<string, unknown>;

process.exitCode = 2;
process.on("uncaughtException", () => process.exit(2));

class Refusal extends Error {}

function refuse(reason: string): never {
  throw new Refusal(reason);
}

/** The real location of a path, following every symlink in it. */
function realLocation(cwd: string, path: string): string {
  // Spellings that the tool may read differently from us are refused rather than interpreted.
  if (path !== path.trim() || /^[~$]/.test(path) || path.includes("://")) refuse(`unclear path: ${path}`);
  if (path.split(/[\\/]/).includes("..")) refuse(`'..' is not allowed in a path: ${path}`);
  let existing = resolve(cwd, path);
  const missing: string[] = [];
  while (lstatSync(existing, { throwIfNoEntry: false }) === undefined) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  // Throws for a dangling symlink, which refuses the call.
  return join(realpathSync(existing), ...missing);
}

const within = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}${sep}`);

/** Every string under a key that names a path, however deep in the input. */
function pathsIn(value: unknown, key = ""): string[] {
  if (typeof value === "string") return /(?:^|_)(?:paths?|to|destination)$/i.test(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((item) => pathsIn(item, key));
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, item]) => pathsIn(item, name));
}

function checkShell(input: Input): void {
  const permissions = input["sandbox_permissions"] ?? "use_default";
  if (permissions !== "use_default") refuse(`sandbox_permissions ${JSON.stringify(permissions)} is not allowed`);
  const writePaths = input["sandbox_write_paths"];
  const none = writePaths === undefined || writePaths === null || (Array.isArray(writePaths) && writePaths.length === 0);
  if (!none) refuse("sandbox_write_paths is not allowed");
}

function checkWrite(input: Input, cwd: string, settings: Settings): void {
  const paths = pathsIn(input);
  if (paths.length === 0) refuse("no path to check");
  const crate = realpathSync(settings.crateDir);
  const files = ["src/port.rs", "Cargo.toml", "Cargo.lock"].map((name) => join(crate, name));
  const folder = join(crate, "src", "port");
  for (const path of paths) {
    const real = realLocation(cwd, path);
    if (!files.includes(real) && !real.startsWith(`${folder}${sep}`)) {
      refuse(`only src/port.rs, src/port/**, Cargo.toml and Cargo.lock of your crate may be written: ${path}`);
    }
    // A second name for a file elsewhere would pass the path check and change that file.
    const stat = lstatSync(real, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.nlink > 1) refuse(`file has another name elsewhere: ${path}`);
  }
}

function checkRead(input: Input, cwd: string, settings: Settings): void {
  const root = realpathSync(settings.targetsDir);
  // Without a path the tool reads its working folder.
  const paths = pathsIn(input);
  for (const path of paths.length === 0 ? ["."] : paths) {
    if (!within(realLocation(cwd, path), root)) refuse(`outside the targets repo: ${path}`);
  }
}

function checkGlob(input: Input, cwd: string, settings: Settings): void {
  const pattern = input["pattern"];
  if (typeof pattern !== "string" || isAbsolute(pattern) || /\.\.|^[~$]/.test(pattern)) {
    refuse(`glob pattern must be relative, without '..': ${String(pattern)}`);
  }
  checkRead(input, cwd, settings);
}

function checkGrep(input: Input, cwd: string, settings: Settings): void {
  if (JSON.stringify(input["include"] ?? "").includes("..")) refuse("'..' is not allowed in include");
  checkRead(input, cwd, settings);
}

function checkReadSlice(input: Input, cwd: string, settings: Settings): void {
  // Without a path there is nothing to check (a symbol read, say), so it is refused.
  if (pathsIn(input).length === 0) refuse("no path to check");
  checkRead(input, cwd, settings);
}

const CHECKS = new Map<string, (input: Input, cwd: string, settings: Settings) => void>([
  ["Bash", checkShell],
  ["Write", checkWrite],
  ["Edit", checkWrite],
  ["read_slice", checkReadSlice],
  // The name Tirion sometimes gives the same read.
  ["Read", checkReadSlice],
  ["Grep", checkGrep],
  ["Glob", checkGlob],
]);

function isObject(value: unknown): value is Input {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The reason to refuse, or undefined to allow. */
function judge(payload: unknown, settings: Settings): string | undefined {
  try {
    if (!isObject(payload)) refuse("the payload is not an object");
    const { tool_name: tool, tool_input: input, cwd } = payload;
    const check = typeof tool === "string" ? CHECKS.get(tool) : undefined;
    if (check === undefined) refuse(`tool is not allowed: ${String(tool)}`);
    if (!isObject(input) || typeof cwd !== "string" || !isAbsolute(cwd)) refuse("the payload is incomplete");
    check(input, cwd, settings);
    return undefined;
  } catch (error) {
    return error instanceof Refusal ? error.message : `cannot check the call: ${String(error)}`;
  }
}

function main(): void {
  const settings = JSON.parse(readFileSync(join(import.meta.dirname, "porter-hook.json"), "utf8")) as Settings;
  const payload: unknown = JSON.parse(readFileSync(0, "utf8"));
  const reason = judge(payload, settings);
  const call = isObject(payload) ? payload : {};
  const line = { ts: new Date().toISOString(), tool: call["tool_name"], allowed: reason === undefined, reason };
  // Before allowing: a call that cannot be logged is refused.
  appendFileSync(settings.logFile, `${JSON.stringify(line)}\n`);
  if (reason === undefined) process.exitCode = 0;
  else console.error(`moonrust porter hook: refused: ${reason}`);
}

try {
  main();
} catch (error) {
  console.error(`moonrust porter hook: ${error instanceof Error ? error.message : String(error)}`);
}
