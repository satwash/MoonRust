import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { RefusedCommand, runRustAnything, rustAnythingArgs, type RustAnythingCall } from "../src/tools/rustAnything.ts";
import { script, tempDir } from "./helpers.ts";

const policy = loadConfig(join(import.meta.dirname, "..", "moonrust.config.json")).rustAnything;
const call: RustAnythingCall = { bin: "/opt/rust-anything", command: "diff", crateDir: "/r/crate", policy };

describe("rust-anything arguments", () => {
  it("adds --json where it is supported, once", () => {
    expect(rustAnythingArgs(call)).toEqual(["diff", "/r/crate", "--json"]);
    expect(rustAnythingArgs({ ...call, command: "gate" })).toEqual(["gate", "/r/crate", "--json"]);
    expect(rustAnythingArgs({ ...call, command: "bench", flags: ["--json"] })).toEqual(["bench", "/r/crate", "--json"]);
    expect(rustAnythingArgs({ ...call, command: "build" })).toEqual(["build", "/r/crate"]);
  });

  it.each(["enable", "go", "record", "--force", ""])("refuses the command %j", (command) => {
    expect(() => rustAnythingArgs({ ...call, command })).toThrow(RefusedCommand);
  });

  it.each(policy.forbiddenFlags)("refuses %s, with or without a value", (flag) => {
    expect(() => rustAnythingArgs({ ...call, command: "gate", flags: [flag] })).toThrow(/forbidden flag/);
    expect(() => rustAnythingArgs({ ...call, command: "gate", flags: [`${flag}=1`] })).toThrow(/forbidden flag/);
    expect(() => rustAnythingArgs({ ...call, command: "gate", flags: [flag, "0"] })).toThrow(/forbidden flag/);
  });

  it("refuses a binary found by PATH and a crate that looks like a flag", () => {
    expect(() => rustAnythingArgs({ ...call, bin: "rust-anything" })).toThrow(/absolute path/);
    expect(() => rustAnythingArgs({ ...call, crateDir: "--force" })).toThrow(/looks like a flag/);
  });
});

describe("running rust-anything", () => {
  const fake = (body: string): string => script(tempDir(), "rust-anything", body);

  it("returns the report and a non-zero exit of diff or gate as a result", async () => {
    const bin = fake(`echo '{"passed":0,"total":2}'; echo why >&2; exit 1`);
    for (const command of ["diff", "gate"]) {
      const result = await runRustAnything({ ...call, bin, command });
      expect(result).toMatchObject({ exitCode: 1, stderr: "why\n", report: { passed: 0, total: 2 } });
    }
  });

  it("returns no report for build, or for output that is not JSON", async () => {
    const bin = fake("echo compiled");
    expect(await runRustAnything({ ...call, bin, command: "build" })).toMatchObject({ exitCode: 0, report: undefined });
    expect(await runRustAnything({ ...call, bin })).toMatchObject({ stdout: "compiled\n", report: undefined });
  });

  it("reports a process ended by a signal as no exit code", async () => {
    expect((await runRustAnything({ ...call, bin: fake("kill -9 $$") })).exitCode).toBeNull();
  });

  it("throws when the binary cannot run, and never runs a refused call", async () => {
    await expect(runRustAnything({ ...call, bin: "/nonexistent/rust-anything" })).rejects.toThrow(/ENOENT/);
    const bin = fake("exit 0");
    await expect(runRustAnything({ ...call, bin, flags: ["--force"] })).rejects.toThrow(RefusedCommand);
  });
});
