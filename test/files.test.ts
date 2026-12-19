import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appendJsonl, atomicWrite, readIfExists, readJsonl, redactHome, writeRunFile } from "../src/state/files.ts";
import { tempDir } from "./helpers.ts";

describe("redactHome", () => {
  it("replaces the home folder, but not a longer name that starts the same", () => {
    const text = "/home/a/x /home/a /home/ab/y '/home/a': /home/a.";
    expect(redactHome(text, "/home/a")).toBe("~/x ~ /home/ab/y '~': ~.");
  });

  it("treats the folder literally and leaves a root home alone", () => {
    expect(redactHome("/h.me/x /home/x", "/h.me")).toBe("~/x /home/x");
    expect(redactHome("/etc", "/")).toBe("/etc");
  });
});

describe("atomicWrite", () => {
  it("creates folders, replaces the content and leaves no temp file", () => {
    const dir = tempDir();
    const path = join(dir, "a", "b.json");
    atomicWrite(path, "one");
    atomicWrite(path, "two");
    expect(readFileSync(path, "utf8")).toBe("two");
    expect(readdirSync(join(dir, "a"))).toEqual(["b.json"]);
  });

  it("removes the temp file when the rename fails", () => {
    const dir = tempDir();
    mkdirSync(join(dir, "taken", "child"), { recursive: true });
    expect(() => atomicWrite(join(dir, "taken"), "x")).toThrow();
    expect(readdirSync(dir)).toEqual(["taken"]);
  });

  it("redacts what writeRunFile writes", () => {
    const path = join(tempDir(), "report.md");
    writeRunFile(path, `log at ${homedir()}/x`);
    expect(readFileSync(path, "utf8")).toBe("log at ~/x");
  });
});

describe("JSONL", () => {
  it("appends redacted lines", () => {
    const path = join(tempDir(), "runs", "a.jsonl");
    appendJsonl(path, { at: `${homedir()}/crate` });
    appendJsonl(path, { n: 2 });
    expect(readJsonl(path)).toEqual([{ at: "~/crate" }, { n: 2 }]);
  });

  it("ignores a line cut short by a kill and does not glue the next one to it", () => {
    const path = join(tempDir(), "a.jsonl");
    writeFileSync(path, '{"n":1}\n{"n":');
    expect(readJsonl(path)).toEqual([{ n: 1 }]);
    appendJsonl(path, { n: 3 });
    expect(readJsonl(path)).toEqual([{ n: 1 }, { n: 3 }]);
  });

  it("reads a missing file as empty, and reports other read errors", () => {
    const dir = tempDir();
    expect(readJsonl(join(dir, "none"))).toEqual([]);
    expect(() => readIfExists(dir)).toThrow(/EISDIR/);
  });
});
