import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, parseConfig } from "../src/config.ts";

it("takes a shorter night budget from the environment", () => {
  const path = new URL("../moonrust.config.json", import.meta.url).pathname;
  expect(loadConfig(path, {}).watchdog.nightBudgetSeconds).toBe(25_200);
  expect(loadConfig(path, { MOONRUST_NIGHT_BUDGET_SECONDS: "900" }).watchdog.nightBudgetSeconds).toBe(900);
  expect(() => loadConfig(path, { MOONRUST_NIGHT_BUDGET_SECONDS: "15m" })).toThrow("not a number");
});
import { put, tempDir } from "./helpers.ts";

const file = join(import.meta.dirname, "..", "moonrust.config.json");

/** The real config with one value replaced, addressed as "a.b.0.c". */
function changed(path: string, value: unknown): unknown {
  const config = JSON.parse(readFileSync(file, "utf8"));
  const keys = path.split(".");
  const last = keys.pop() as string;
  let at = config;
  for (const key of keys) at = at[key];
  at[last] = value;
  return config;
}

describe("config", () => {
  it("loads the real moonrust.config.json", () => {
    const config = loadConfig(file);
    expect(config.units).toEqual([{ id: "ms", repo: "ts/ms", crate: "rust/index-rs", expectedCases: 1193 }]);
    expect(config.watchdog.stuckStepSeconds).toBe(1800);
    expect(config.rustAnything.forbiddenFlags).toContain("--force");
    expect(config.porter.providerBackoffSeconds).toEqual([30, 60, 120]);
    expect(config.porter.firstReplySeconds).toBe(180);
  });

  it.each([
    ["targetsDir", "", /root\.targetsDir/],
    ["runsDir", "../elsewhere", /root\.runsDir/],
    ["runsDir", "/tmp/runs", /root\.runsDir/],
    ["units", [], /root\.units/],
    ["units.0", "ms", /units\[0\] must be an object/],
    ["units.0.id", "../ms", /units\[0\]\.id/],
    ["units.0.id", "_report", /units\[0\]\.id/],
    ["units.0.crate", "a/../../b", /units\[0\]\.crate/],
    ["units.0.expectedCases", 1.5, /expectedCases must be a whole number/],
    ["porter.maxAttempts", 0, /maxAttempts must be a positive number/],
    ["porter.env", ["HOME", 3], /porter\.env/],
    ["porter.firstReplySeconds", 0, /firstReplySeconds/],
    ["porter.providerBackoffSeconds", [-1], /providerBackoffSeconds/],
    ["watchdog.stopFile", "..", /stopFile/],
    ["watchdog", null, /root\.watchdog must be an object/],
    ["rustAnything.allowedCommands", [], /allowedCommands/],
    ["fill", undefined, /root\.fill must be an object/],
    ["fill.casesPerRound", 0.5, /casesPerRound must be a whole number/],
    ["fill.batchSeconds", 0, /batchSeconds/],
    ["fill.providerRetrySeconds", "3600", /providerRetrySeconds/],
    ["fill.reportReserveSeconds", -1, /reportReserveSeconds/],
  ])("rejects %s = %j", (path, value, message) => {
    expect(() => parseConfig(changed(path, value))).toThrow(message);
  });

  it("rejects two units with one id", () => {
    const unit = { id: "ms", repo: "ts/ms", crate: "rust/index-rs", expectedCases: 1 };
    expect(() => parseConfig(changed("units", [unit, unit]))).toThrow(/unique ids/);
  });

  it("fails on a missing or broken file", () => {
    const dir = tempDir();
    expect(() => loadConfig(join(dir, "none.json"))).toThrow(/ENOENT/);
    expect(() => loadConfig(put(dir, "bad.json", "{"))).toThrow(SyntaxError);
  });
});
