import { appendFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { appendLedger, ledgerPath, readLedger } from "../src/state/ledger.ts";
import { tempDir } from "./helpers.ts";

const line = { night: "2026-12-19", unit: "ms", step: "port-1", attempt: 1, status: "done" };

describe("ledger", () => {
  it("fills in ts, try and data", () => {
    const runs = tempDir();
    expect(appendLedger(runs, line)).toBe(true);
    const [entry] = readLedger(runs, line.night);
    expect(entry).toMatchObject({ ...line, try: 1, data: {} });
    expect(Date.parse(entry?.ts ?? "")).not.toBeNaN();
  });

  it("does not append the same (night, unit, step, attempt, try) twice", () => {
    const runs = tempDir();
    appendLedger(runs, line);
    expect(appendLedger(runs, { ...line, status: "other", data: { n: 1 } })).toBe(false);
    expect(appendLedger(runs, { ...line, try: 2 })).toBe(true);
    expect(appendLedger(runs, { ...line, attempt: 2 })).toBe(true);
    expect(appendLedger(runs, { ...line, step: "verify-1" })).toBe(true);
    expect(appendLedger(runs, { ...line, unit: "fuse" })).toBe(true);
    expect(readLedger(runs, line.night)).toHaveLength(5);
  });

  it("survives a last line truncated by a kill, and lets that step be written again", () => {
    const runs = tempDir();
    appendLedger(runs, line);
    appendFileSync(ledgerPath(runs, line.night), '{"night":"2026-12-19","unit":"ms","step":"verify-1"');
    expect(readLedger(runs, line.night)).toHaveLength(1);
    expect(appendLedger(runs, { ...line, step: "verify-1" })).toBe(true);
    expect(readLedger(runs, line.night).map((entry) => entry.step)).toEqual(["port-1", "verify-1"]);
  });

  it("writes no home folder", () => {
    const runs = tempDir();
    appendLedger(runs, { ...line, data: { error: `${homedir()}/x failed` } });
    expect(readFileSync(ledgerPath(runs, line.night), "utf8")).toContain("~/x failed");
  });
});
