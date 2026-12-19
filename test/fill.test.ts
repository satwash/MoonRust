// Filling the night, with the stand-in Porter, a fake rust-anything and a few seconds of budget.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readIfExists } from "../src/state/files.ts";
import { put } from "./helpers.ts";
import { CRATE, NIGHT, PORT, shiftProject, type FakeCall } from "./shiftProject.ts";

afterEach(() => {
  delete process.env["OMEGA_TOOL_JOURNAL_DIR"];
});

const port = (content: string): FakeCall => ({ write: { [PORT]: `// ${content}\n` } });
const unavailable: FakeCall = {
  result: { outcome: { status: "cancelled" }, error: "HTTP 503 Service Unavailable", model_steps: 0 },
  exit: 143,
};

/** A project whose fill deadline is `seconds` after the night starts. */
function filling(calls: FakeCall[], seconds: number) {
  const made = shiftProject(calls);
  made.config.fill = {
    casesPerRound: 3,
    batchSeconds: 0.5,
    providerRetrySeconds: 0.5,
    reportReserveSeconds: made.config.watchdog.nightBudgetSeconds - seconds,
  };
  const lines = (step: string) => made.ledger().filter((entry) => entry.step === step);
  const batches = () => lines("fuzz").filter((entry) => entry.status !== "fuzzing").map((entry) => entry.data as Batch);
  return {
    ...made,
    lines,
    batches,
    report: () => readIfExists(join(made.runsDir, NIGHT, "MORNING_REPORT.md")) ?? "",
    cases: () => readFileSync(join(made.targets, CRATE, "cases.jsonl"), "utf8"),
  };
}

interface Batch {
  firstSeed: number;
  lastSeed: number;
  rounds: number;
  freshCases: number;
  mismatches: number;
  kept: number;
}

/** The shift as its own process, for the test that kills it. */
function shiftProcess(made: ReturnType<typeof filling>) {
  const options = { root: made.root, night: NIGHT, config: made.config, env: made.env };
  const source = `import { runShift } from ${JSON.stringify(join(import.meta.dirname, "../src/shift.ts"))};
process.exitCode = await runShift(${JSON.stringify(options)});`;
  const entry = put(made.root, "run.mjs", source);
  return () => spawnSync(process.execPath, [entry], { encoding: "utf8" });
}

describe("filling the night", { timeout: 90_000 }, () => {
  it("fuzzes a passed port until the deadline, measures again and writes the report in time", async () => {
    const made = filling([port("PASS")], 4);
    const started = Date.now();
    expect(await made.run()).toBe(0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(3500);
    expect(Date.now() - started).toBeLessThan(made.config.watchdog.nightBudgetSeconds * 1000);

    const batches = made.batches();
    expect(batches.length).toBeGreaterThan(1);
    // Seeds only go up, one per round.
    batches.forEach((batch, index) => {
      expect(batch.firstSeed).toBe((batches[index - 1]?.lastSeed ?? 0) + 1);
      expect(batch.lastSeed).toBe(batch.firstSeed + batch.rounds - 1);
    });
    const seeds = made.rustAnythingCalls().filter((call) => call.command === "fuzz");
    expect(seeds[0]?.args).toBe("fuzz rust/index-rs --json --seed 1 --cases 3 --keep");
    expect(seeds).toHaveLength(batches.at(-1)?.lastSeed ?? 0);
    expect(made.lines("bench-final")).toHaveLength(1);
    expect(made.data("fill-end")).toEqual({ why: "deadline" });
    expect(made.porterCalls()).toHaveLength(1);
    expect(made.report()).toContain("No mismatch was found.");
    expect(made.report()).toContain(`Fuzz rounds: ${seeds.length}. Fresh cases: ${seeds.length * 3}.`);
  });

  it("gives a mismatch one fix attempt, which is verified with the higher expected count", async () => {
    const made = filling([port("PASS FUZZFAIL"), port("PASS")], 5);
    expect(await made.run()).toBe(0);
    expect(made.porterCalls()).toHaveLength(2);
    const fix = made.porterCalls()[1];
    expect(fix?.args).toContain(`porter-${NIGHT}-ms-a2`);
    expect(fix?.task).toContain("(attempt 2 of 4)");
    expect(fix?.task).toContain("fresh inputs found differences");
    expect(made.batches()[0]).toMatchObject({ mismatches: 1, kept: 1 });
    expect(made.data("verify-2")).toMatchObject({ reason: "diff 3/3 and gate passed" });
    expect(made.lines("bench").map((entry) => entry.attempt)).toEqual([1, 2]);
    expect(made.lines("record").map((entry) => [entry.attempt, entry.status])).toEqual([
      [1, "passed"],
      [2, "passed"],
    ]);
    // Fuzzing goes on after the fix.
    expect(made.batches().length).toBeGreaterThan(1);
    expect(made.report()).toContain("Mismatches found: 1. Fixes that passed: 1.");
    expect(made.report()).toContain("Units whose verdict changed: none.");
    expect(made.report()).toContain("ms: fuzz added 1 to its cases.jsonl");
  });

  it("parks a unit whose fix keeps failing, with the failing inputs as the reason", async () => {
    const made = filling([port("PASS FUZZFAIL"), port("PASS STILLWRONG")], 60);
    expect(await made.run()).toBe(0);
    expect(made.porterCalls()).toHaveLength(1 + made.config.porter.maxAttempts);
    expect(made.lines("record").at(-1)).toMatchObject({ attempt: 2, status: "parked" });
    expect(made.data("record")?.["reason"]).toContain('3 fix attempts did not fix: {"fn":"parse","args":["-0"]}');
    expect(made.batches()).toHaveLength(1);
    expect(made.data("fill-end")).toEqual({ why: "nothing" });
    expect(made.report()).toContain("| ms | PARKED |");
    expect(made.report()).toContain("Units whose verdict changed: ms: PASSED → PARKED.");
  });

  it("restores the case file after a kill in the middle of a batch and redoes only that batch", () => {
    const made = filling([port("PASS KILLSHIFT")], 8);
    made.config.fill.batchSeconds = 1;
    const shift = shiftProcess(made);
    expect(shift().signal).toBe("SIGKILL");
    expect(made.cases()).toContain("uncounted");
    expect(made.batches()).toHaveLength(0);

    const again = shift();
    expect(again.status, again.stderr).toBe(0);
    expect(made.cases()).toBe("{}\n{}\n");
    const starts = made.lines("fuzz").filter((entry) => entry.status === "fuzzing");
    expect(starts.map((entry) => entry.attempt)).toEqual(made.batches().map((_, index) => index + 1));
    expect(made.batches()[0]).toMatchObject({ firstSeed: 1, kept: 0 });
    expect(made.porterCalls()).toHaveLength(1);
    expect(made.lines("verify-1")).toHaveLength(1);
    expect(made.lines("bench")).toHaveLength(1);
  });

  it("ends the night at once when no unit passed and none is blocked", async () => {
    const made = filling([{}], 60);
    const started = Date.now();
    expect(await made.run()).toBe(0);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(made.batches()).toHaveLength(0);
    expect(made.data("fill-end")).toEqual({ why: "nothing" });
    expect(made.report()).toContain("Nothing to fill");
  });

  it("is ended by a STOP file, without a last bench", async () => {
    const made = filling([port("PASS")], 3600);
    const running = made.run();
    while (made.batches().length === 0) await new Promise((done) => setTimeout(done, 100));
    put(made.root, "STOP", "");
    expect(await running).toBe(0);
    expect(made.data("fill-end")).toEqual({ why: "stop" });
    expect(made.lines("bench-final")).toHaveLength(0);
    expect(made.report()).toContain("It was ended by the STOP file.");
  });

  it("says so when fuzz itself fails, and keeps no case from it", async () => {
    const made = filling([port("PASS FUZZBROKEN")], 60);
    expect(await made.run()).toBe(0);
    expect(made.batches()).toMatchObject([{ rounds: 0, kept: 0 }]);
    expect(made.cases()).toBe("{}\n{}\n");
    expect(made.report()).toContain("ms: rust-anything fuzz failed");
    expect(made.lines("bench-final")).toHaveLength(1);
  });

  it("tries a unit the provider blocked again", async () => {
    const made = filling([...Array.from({ length: 8 }, () => unavailable), port("PASS")], 8);
    expect(await made.run()).toBe(0);
    expect(made.lines("record").map((entry) => [entry.attempt, entry.status])).toEqual([
      [1, "blocked"],
      [2, "passed"],
    ]);
    expect(made.porterCalls()).toHaveLength(9);
    expect(made.porterCalls()[8]?.task).toContain("(attempt 2 of 4)");
    expect(made.batches().length).toBeGreaterThan(0);
    expect(made.report()).toContain("Units whose verdict changed: ms: BLOCKED (provider) → PASSED.");
  });
});
