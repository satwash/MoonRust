// The hook is tested as Tirion runs it: the command from the hooks file, the payload on stdin.
import { spawnSync } from "node:child_process";
import { copyFileSync, linkSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { readIfExists } from "../src/state/files.ts";
import { preparePorterHome } from "../src/tools/porter.ts";
import { put, tempDir } from "./helpers.ts";

const realRoot = join(import.meta.dirname, "..");
const crate = "ts/ms/rust/index-rs";

function fixture() {
  // A space and a quote: the command line has to survive both.
  const root = join(tempDir(), "my night's run");
  const targetsDir = join(root, "targets");
  const crateDir = join(targetsDir, crate);
  put(root, "config/porter-tirion-settings.toml");
  put(crateDir, "src/port.rs");
  put(crateDir, "src/lib.rs");
  put(crateDir, "Cargo.toml");
  put(crateDir, "src/port/a.rs");
  put(targetsDir, "ts/ms/src/index.ts");
  put(root, "outside.txt");
  const porter = loadConfig(join(realRoot, "moonrust.config.json")).porter;
  const home = preparePorterHome({ root, porter, targetsDir, crateDir, rustAnything: "/opt/rust-anything" });
  const { hooks } = JSON.parse(readIfExists(home.hooksFile) ?? "{}");
  const [{ matcher, hooks: [{ command }] }] = hooks.PreToolUse;
  const raw = (input: string) =>
    spawnSync("/bin/sh", ["-c", command as string], { input, encoding: "utf8", cwd: root });
  const call = (tool: string, input: unknown, cwd: string = targetsDir) =>
    raw(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd }));
  const inCrate = (path: string) => join(crateDir, path);
  return { root, targetsDir, crateDir, home, matcher, command: command as string, raw, call, inCrate };
}

type Fixture = ReturnType<typeof fixture>;
type Case = [string, string, (made: Fixture) => unknown];

describe("Porter hook", { timeout: 60_000 }, () => {
  it("is run for every tool", () => {
    const { matcher, command } = fixture();
    expect(matcher).toBe("*");
    expect(command.endsWith("|| exit 2")).toBe(true);
  });

  it.each<Case>([
    ["a shell command", "Bash", () => ({ command: "cargo build --offline" })],
    ["a shell command with the default sandbox", "Bash", () => ({ command: "ls", sandbox_permissions: "use_default", sandbox_write_paths: [] })],
    ["writing port.rs", "Write", ({ inCrate }) => ({ file_path: inCrate("src/port.rs") })],
    ["writing port.rs by a relative path", "Write", () => ({ file_path: `${crate}/src/port.rs` })],
    ["writing a new file under src/port", "Write", ({ inCrate }) => ({ file_path: inCrate("src/port/deep/new.rs") })],
    ["writing Cargo.toml", "Write", ({ inCrate }) => ({ file_path: inCrate("Cargo.toml") })],
    ["writing Cargo.lock", "Write", ({ inCrate }) => ({ file_path: inCrate("Cargo.lock") })],
    ["deleting a file under src/port", "Edit", ({ inCrate }) => ({ file_path: inCrate("src/port/a.rs") })],
    ["reading the original", "read_slice", () => ({ path: "ts/ms/src/index.ts" })],
    ["reading several files", "read_slice", ({ inCrate }) => ({ requests: [{ path: inCrate("src/port.rs") }, { path: "ts/ms/src/index.ts" }] })],
    ["reading under the name Read", "Read", () => ({ file_path: "ts/ms/src/index.ts" })],
    ["searching the repo", "Grep", () => ({ pattern: "a\\.\\.b|/etc", path: "." })],
    ["searching without a path", "Grep", () => ({ pattern: "fn" })],
    ["listing files", "Glob", () => ({ pattern: "**/*.rs" })],
  ])("allows %s", (_, tool, input) => {
    const made = fixture();
    const result = made.call(tool, input(made));
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(readIfExists(made.home.hookLog)).toContain('"allowed":true');
  });

  it.each<Case>([
    ["a command outside the sandbox", "Bash", () => ({ command: "ls", sandbox_permissions: "require_escalated" })],
    ["a command with the network", "Bash", () => ({ command: "ls", sandbox_permissions: "with_network" })],
    ["extra write paths", "Bash", () => ({ command: "ls", sandbox_write_paths: ["/tmp/x"] })],
    ["writing the original", "Write", () => ({ file_path: "ts/ms/src/index.ts" })],
    ["writing a binding", "Write", ({ inCrate }) => ({ file_path: inCrate("src/lib.rs") })],
    ["writing outside the targets repo", "Write", ({ root }) => ({ file_path: join(root, "outside.txt") })],
    ["deleting the original", "Edit", () => ({ file_path: "ts/ms/src/index.ts" })],
    ["a '..' path out of the crate", "Write", ({ inCrate }) => ({ file_path: `${inCrate("src/port")}/../lib.rs` })],
    ["a '..' path out of the repo", "Write", () => ({ file_path: "../outside.txt" })],
    ["a '~' path", "Write", () => ({ file_path: "~/x" })],
    ["a padded path", "Write", ({ root }) => ({ file_path: ` ${join(root, "outside.txt")}` })],
    ["a patch with one bad file", "Write", ({ inCrate }) => ({ file_path: inCrate("src/port.rs"), operations: [{ path: "ts/ms/src/index.ts" }] })],
    ["a write without a path", "Write", () => ({ content: "x" })],
    ["reading outside", "read_slice", ({ root }) => ({ path: join(root, "outside.txt") })],
    ["reading by '..'", "read_slice", () => ({ path: "../outside.txt" })],
    ["one outside file among several", "read_slice", ({ root }) => ({ requests: [{ path: "ts" }, { path: join(root, "outside.txt") }] })],
    ["a read without a path", "read_slice", () => ({ symbol_id: "x" })],
    ["Read outside", "Read", ({ root }) => ({ file_path: join(root, "outside.txt") })],
    ["Read by '..'", "Read", () => ({ path: "../outside.txt" })],
    ["Read without a path", "Read", () => ({ symbol_id: "x" })],
    ["searching outside", "Grep", () => ({ pattern: "x", path: "/etc" })],
    ["searching outside among several", "Grep", () => ({ pattern: "x", path: ["ts", "/etc"] })],
    ["listing outside by path", "Glob", () => ({ pattern: "*", path: "/etc" })],
    ["listing outside by pattern", "Glob", () => ({ pattern: "../**" })],
    ["listing an absolute pattern", "Glob", () => ({ pattern: "/etc/*" })],
    ["another tool", "apply_patch", () => ({})],
    ["a web fetch", "webfetch", () => ({ url: "https://example.invalid" })],
  ])("refuses %s", (_, tool, input) => {
    const made = fixture();
    const result = made.call(tool, input(made));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("refused");
    expect(readIfExists(made.home.hookLog)).toContain('"allowed":false');
  });

  it("refuses symlinks that leave the crate, also dangling ones", () => {
    const { root, inCrate, call } = fixture();
    symlinkSync(join(root, "outside.txt"), inCrate("src/port/file.rs"));
    symlinkSync(root, inCrate("src/port/folder"));
    symlinkSync(join(root, "nowhere"), inCrate("src/port/dangling.rs"));
    for (const path of ["src/port/file.rs", "src/port/folder/x.rs", "src/port/dangling.rs"]) {
      expect(call("Write", { file_path: inCrate(path) }).status, path).toBe(2);
    }
    expect(call("read_slice", { path: inCrate("src/port/file.rs") }).status).toBe(2);
    rmSync(inCrate("src/port.rs"));
    symlinkSync(inCrate("src/lib.rs"), inCrate("src/port.rs"));
    expect(call("Write", { file_path: inCrate("src/port.rs") }).status).toBe(2);
  });

  it("refuses a file that has another name elsewhere", () => {
    const { root, inCrate, call } = fixture();
    linkSync(join(root, "outside.txt"), inCrate("src/port/hard.rs"));
    expect(call("Write", { file_path: inCrate("src/port/hard.rs") }).status).toBe(2);
  });

  it.each([
    ["no input", ""],
    ["broken JSON", "{"],
    ["not an object", "[]"],
    ["no tool name", "{}"],
    ["no tool input", JSON.stringify({ tool_name: "Bash", cwd: "/" })],
    ["no working folder", JSON.stringify({ tool_name: "Bash", tool_input: {} })],
  ])("exits 2 on %s", (_, input) => {
    expect(fixture().raw(input).status).toBe(2);
  });

  it("exits 2 without its settings file, and on a crash", () => {
    const made = fixture();
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" }, cwd: made.targetsDir });
    const settings = join(made.home.homeDir, "porter-hook.json");
    const script = join(made.home.homeDir, "porter-hook.mts");
    const saved = readIfExists(settings) ?? "";
    rmSync(settings);
    expect(made.raw(payload).status).toBe(2);
    writeFileSync(settings, saved);

    // The log cannot be written: nothing is allowed unlogged.
    mkdirSync(made.home.hookLog);
    expect(made.raw(payload).status).toBe(2);
    rmSync(made.home.hookLog, { recursive: true });
    expect(made.raw(payload).status).toBe(0);

    writeFileSync(settings, "{");
    expect(made.raw(payload).status).toBe(2);
    // A script that does not load exits 1, which Tirion would ignore.
    writeFileSync(script, "this is not a script");
    expect(made.raw(payload).status).toBe(2);
    rmSync(script);
    copyFileSync(settings, script);
    expect(made.raw(payload).status).toBe(2);
  });
});
