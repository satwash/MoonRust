import { spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readIfExists } from "../src/state/files.ts";
import { writePorterWrapper } from "../src/tools/porterWrapper.ts";
import { put, script, tempDir } from "./helpers.ts";

/** A wrapper in front of a fake binary that records its arguments and exits 7. Every path has spaces. */
function fixture() {
  const root = join(tempDir(), "my night's run");
  const reached = join(root, "reached.log");
  const realBin = script(root, "real bin/rust-anything", `echo "$@" >>"$REACHED"; echo out; exit 7`);
  const crateDir = join(root, "targets repo/rust/index rs");
  put(crateDir, "Cargo.toml");
  put(root, "targets repo/rust/other/Cargo.toml");
  const logFile = join(crateDir, ".rust-anything/porter-refused.log");
  const wrapper = writePorterWrapper({ binDir: join(root, "porter home/bin"), realBin, crateDir, logFile });
  const run = (args: string[], cwd = root) =>
    spawnSync(wrapper, args, { cwd, encoding: "utf8", env: { ...process.env, REACHED: reached } });
  return { root, crateDir, logFile, realBin, run, reached: () => readIfExists(reached), log: () => readIfExists(logFile) };
}

describe("Porter wrapper", () => {
  it.each([["build"], ["refresh"], ["diff", "--json"]])("passes %s through with the same exit code", (command, ...flags) => {
    const { crateDir, run, reached, log } = fixture();
    const result = run([command, crateDir, ...flags]);
    expect(result).toMatchObject({ status: 7, stdout: "out\n" });
    expect(reached()).toBe(`${[command, crateDir, ...flags].join(" ")}\n`);
    expect(log()).toBeUndefined();
  });

  it("compares the crate by resolved path", () => {
    const { root, crateDir, run, reached } = fixture();
    symlinkSync(crateDir, join(root, "shortcut"));
    expect(run(["build", "."], crateDir).status).toBe(7);
    expect(run(["build", "targets repo/rust/other/../index rs/"]).status).toBe(7);
    expect(run(["build", "shortcut"]).status).toBe(7);
    expect(reached()?.trim().split("\n")).toHaveLength(3);
  });

  it.each([
    ["gate", (crate: string) => ["gate", crate, "--json"]],
    ["an extra flag", (crate: string) => ["diff", crate, "--json", "--write-known-failures"]],
    ["an extra build flag", (crate: string) => ["build", crate, "--force"]],
    ["refresh with --batch", (crate: string) => ["refresh", crate, "--batch", "parse:str"]],
    ["refresh with --no-batch", (crate: string) => ["refresh", crate, "--no-batch", "parse"]],
    ["refresh with a flag for the crate", () => ["refresh", "--batch=parse:str"]],
    ["refresh of another crate", (crate: string) => ["refresh", join(crate, "../other")]],
    ["refresh without a crate", () => ["refresh"]],
    ["a missing --json", (crate: string) => ["diff", crate]],
    ["a flag before the crate", (crate: string) => ["diff", "--json", crate]],
    ["another crate", (crate: string) => ["build", join(crate, "../other")]],
    ["a crate that does not exist", () => ["build", "nowhere"]],
    ["an empty crate", () => ["build", ""]],
    ["no arguments", () => []],
  ])("refuses %s: exit 1, logged, never reaching the real binary", (_, args) => {
    const { crateDir, run, reached, log } = fixture();
    const result = run(args(crateDir), crateDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("only 'build <crate>'");
    expect(reached()).toBeUndefined();
    expect(log()?.trim().split("\n")).toHaveLength(1);
    expect(log()).toContain(`refused: rust-anything ${args(crateDir).join(" ")}`);
  });

  it("keeps one log line per refusal", () => {
    const { run, log } = fixture();
    run(["a\nb"]);
    run(["c"]);
    expect(log()?.trim().split("\n")).toHaveLength(2);
  });

  it("must be given the real binary, not itself or a name on PATH", () => {
    const { root, crateDir, logFile } = fixture();
    const binDir = join(root, "bin");
    for (const realBin of ["rust-anything", join(binDir, "rust-anything")]) {
      expect(() => writePorterWrapper({ binDir, realBin, crateDir, logFile })).toThrow(/real rust-anything/);
    }
  });
});
