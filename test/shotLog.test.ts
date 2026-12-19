import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { readJsonl } from "../src/state/files.ts";
import { hourly, keepPanes, recordPane, shotLog, type PaneLine } from "../src/tools/shotLog.ts";
import { put, tempDir } from "./helpers.ts";

const config = loadConfig(join(import.meta.dirname, "..", "moonrust.config.json"));
const START = Date.UTC(2026, 11, 19, 17, 0);
const after = (minutes: number): Date => new Date(START + minutes * 60_000);

describe("pane text", () => {
  it("is saved with the home as ~ and keys redacted", () => {
    const nightDir = tempDir();
    const text = `${homedir()}/repo\nAIzaSyA1234567890abcdefghijklmnop\nmy-own-secret-value   \n\n\n`;
    recordPane(nightDir, { stamp: "230000", pane: "omega", text, secrets: ["my-own-secret-value"] }, after(0));
    expect(readFileSync(join(nightDir, "panes", "230000-omega.txt"), "utf8")).toBe("~/repo\n<redacted>\n<redacted>\n");
    expect(readJsonl(join(nightDir, "panes.jsonl"))).toEqual([
      { ts: after(0).toISOString(), pane: "omega", lines: 3, file: "panes/230000-omega.txt" },
    ]);
  });

  it("refuses a name that is not a pane", () => {
    const nightDir = tempDir();
    expect(() => recordPane(nightDir, { stamp: "230000", pane: "../x", text: "", secrets: [] })).toThrow("bad pane");
  });

  const line = (pane: string, minutes: number): PaneLine => ({
    ts: after(minutes).toISOString(), pane, lines: 1, file: `panes/${String(minutes).padStart(6, "0")}-${pane}.txt`,
  });

  it("selects the first snapshot of each pane in each hour of the night", () => {
    const lines = [line("omega", 1), line("tirion", 1), line("omega", 2), line("omega", 61), line("tirion", 119), line("omega", 121)];
    expect(hourly(lines, START).map((kept) => kept.file)).toEqual([
      "panes/000001-omega.txt",
      "panes/000001-tirion.txt",
      "panes/000061-omega.txt",
      "panes/000119-tirion.txt",
      "panes/000121-omega.txt",
    ]);
  });

  it("copies the index and the hourly snapshots into the evidence folder", () => {
    const runsDir = tempDir();
    const nightDir = join(runsDir, "2026-12-19");
    put(runsDir, "2026-12-19/night.json", JSON.stringify({ startedAt: after(0).toISOString() }));
    for (const [stamp, minutes] of [["230000", 0], ["230100", 1], ["000100", 61]] as const) {
      recordPane(nightDir, { stamp, pane: "omega", text: stamp, secrets: [] }, after(minutes));
    }
    keepPanes(runsDir, "2026-12-19");
    const evidence = join(nightDir, "_evidence");
    expect(readdirSync(join(evidence, "panes")).sort((a, b) => a.localeCompare(b))).toEqual(["000100-omega.txt", "230000-omega.txt"]);
    expect(readJsonl(join(evidence, "panes.jsonl"))).toHaveLength(3);
  });

  it("copies nothing when there was no pane text", () => {
    const runsDir = tempDir();
    keepPanes(runsDir, "2026-12-19");
    expect(existsSync(join(runsDir, "2026-12-19"))).toBe(false);
  });
});

describe("shotLog command", () => {
  function run(root: string, ...args: string[]) {
    let out = "";
    const code = shotLog(args, { root, config, env: {}, stdin: () => "text\n", write: (text) => (out += text) });
    return { code, out };
  }

  it("names the running night, or exits 3", () => {
    const root = tempDir();
    expect(run(root, "running")).toEqual({ code: 3, out: "" });
    put(root, "runs/2026-12-19/night.json", JSON.stringify({ startedAt: new Date().toISOString() }));
    expect(run(root, "running")).toEqual({ code: 0, out: `2026-12-19 ${join(root, "runs", "2026-12-19")}\n` });
    put(root, "runs/2026-12-19/finished.json", JSON.stringify({ ts: new Date().toISOString(), reason: "completed" }));
    expect(run(root, "running").code).toBe(3);
  });

  it("does not take a night whose budget is spent for a running one", () => {
    const root = tempDir();
    put(root, "runs/2026-12-19/night.json", JSON.stringify({ startedAt: "2020-01-01T00:00:00Z" }));
    expect(run(root, "running").code).toBe(3);
  });

  it("records shots, panes and the reason it stopped", () => {
    const root = tempDir();
    const image = put(root, "image.jpg", "abc");
    for (const args of [
      ["shot", "2026-12-19", image],
      ["pane", "2026-12-19", "230000", "procs"],
      ["stop", "2026-12-19", "free disk under 2 GB"],
      ["keep", "2026-12-19"],
    ]) {
      expect(run(root, ...args).code).toBe(0);
    }
    const night = join(root, "runs", "2026-12-19");
    expect(readJsonl(join(night, "shots.jsonl"))).toMatchObject([{ file: image, bytes: 3 }, { stop: "free disk under 2 GB" }]);
    expect(existsSync(join(night, "_evidence", "panes", "230000-procs.txt"))).toBe(true);
    expect(run(root, "nope").code).toBe(2);
  });
});
