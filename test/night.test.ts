import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { finishNight, isFinished, listNights, nextNightId, openNight } from "../src/state/night.ts";
import { put, tempDir } from "./helpers.ts";

const BUDGET = 23_400;
const evening = new Date(2026, 11, 19, 23, 30);
const afterMidnight = new Date(2026, 11, 20, 1, 0);
const nextEvening = new Date(2026, 11, 20, 23, 30);

describe("night ids", () => {
  it("is the start date, then -2, -3 for further runs that day", () => {
    expect(nextNightId([], evening)).toBe("2026-12-19");
    expect(nextNightId(["2026-12-19"], evening)).toBe("2026-12-19-2");
    expect(nextNightId(["2026-12-19", "2026-12-19-9", "2026-12-18-30"], evening)).toBe("2026-12-19-10");
  });

  it("lists night folders oldest first and ignores everything else", () => {
    const runs = tempDir();
    for (const name of ["2026-12-19-10", "2026-12-19-2", "2026-12-19", "2026-12-18", "other"]) put(runs, `${name}/x`);
    put(runs, "kill-test.jsonl");
    expect(listNights(runs)).toEqual(["2026-12-18", "2026-12-19", "2026-12-19-2", "2026-12-19-10"]);
    expect(listNights(join(runs, "none"))).toEqual([]);
  });
});

describe("openNight", () => {
  it("starts a night and resumes it after midnight", () => {
    const runs = tempDir();
    expect(openNight(runs, BUDGET, evening)).toEqual({ night: "2026-12-19", startedAt: evening, resumed: false });
    expect(openNight(runs, BUDGET, afterMidnight)).toEqual({ night: "2026-12-19", startedAt: evening, resumed: true });
  });

  it("starts a second night once the first is finished", () => {
    const runs = tempDir();
    openNight(runs, BUDGET, evening);
    finishNight(runs, "2026-12-19", "completed", evening);
    expect(openNight(runs, BUDGET, evening).night).toBe("2026-12-19-2");
  });

  it("finishes an unfinished night whose budget is spent", () => {
    const runs = tempDir();
    openNight(runs, BUDGET, evening);
    expect(openNight(runs, BUDGET, nextEvening)).toMatchObject({ night: "2026-12-20", resumed: false });
    expect(isFinished(runs, "2026-12-19")).toBe(true);
  });

  it("records the start of a folder left by a kill before night.json was written", () => {
    const runs = tempDir();
    put(runs, "2026-12-19/ledger.jsonl");
    expect(openNight(runs, BUDGET, afterMidnight)).toEqual({ night: "2026-12-19", startedAt: afterMidnight, resumed: true });
    expect(readFileSync(join(runs, "2026-12-19", "night.json"), "utf8")).toContain(afterMidnight.toISOString());
  });

  it("keeps the first finish reason", () => {
    const runs = tempDir();
    finishNight(runs, "2026-12-19", "completed", evening);
    finishNight(runs, "2026-12-19", "budget", nextEvening);
    expect(readFileSync(join(runs, "2026-12-19", "finished.json"), "utf8")).toContain('"completed"');
  });
});
