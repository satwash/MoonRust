// `npm run proof` on fixture runs/ folders, and the "worth it" verdict of the morning report.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { buildProof, renderBox, renderMarkdown, runProof, sonarGate } from "../src/proof.ts";
import { nightFacts } from "../src/report/facts.ts";
import { appendJsonl } from "../src/state/files.ts";
import { appendLedger, type LedgerEntry } from "../src/state/ledger.ts";
import { put, tempDir } from "./helpers.ts";

const NIGHT = "2026-12-19";
const realConfig = join(import.meta.dirname, "..", "moonrust.config.json");
/** 22:58 local time, so that clock times in the output are the same in every time zone. */
const START = new Date(2026, 11, 19, 22, 58, 0).getTime();
const at = (minutes: number): string => new Date(START + minutes * 60_000).toISOString();
/** The night lasts 7h02m. */
const END = 422;

interface Fixture {
  /** Minutes without heartbeats, from and to. */
  gap?: [number, number];
  restart?: number;
  /** Keyboard input at this minute. */
  input?: number;
  power?: string;
  without?: string[];
}

function night({ gap, restart, input, power = "AC", without = [] }: Fixture = {}) {
  const root = tempDir();
  const config = loadConfig(realConfig);
  const runsDir = join(root, "runs");
  const dir = join(runsDir, NIGHT);
  const has = (name: string): boolean => !without.includes(name);
  put(dir, "keep");
  if (has("night.json")) put(dir, "night.json", JSON.stringify({ startedAt: at(0) }));
  if (has("finished.json")) put(dir, "finished.json", JSON.stringify({ ts: at(END), reason: "completed" }));
  if (has("heartbeat.jsonl")) {
    for (let minute = 0; minute <= END - 2; minute += 5) {
      if (gap && minute > gap[0] && minute < gap[1]) continue;
      const lastInput = input !== undefined && minute >= input ? input : 0;
      appendJsonl(join(dir, "heartbeat.jsonl"), { ts: at(minute), power, hidIdleSeconds: (minute - lastInput) * 60 });
    }
  }
  if (has("ledger.jsonl")) {
    const line = (unit: string, step: string, status: string, minute: number, data: unknown = {}, attempt = 1): void => {
      appendLedger(runsDir, { night: NIGHT, unit, step, attempt, status, data, ts: at(minute) });
    };
    line("_watchdog", "shift-start", "started", 0);
    line("ms", "verify-1", "passed", 10, { cases: { passed: 1193, total: 1193 } });
    line("ms", "bench", "done", 11, { report: [{ fn: "a", speedup: 2.4 }, { fn: "b", speedup: 3 }] });
    line("ms", "record", "passed", 12, { verdict: "PASSED", reason: "diff and gate" });
    if (restart !== undefined) {
      line("_watchdog", "shift-exit", "crashed", restart, {}, 1);
      line("_watchdog", "shift-start", "started", restart + 0.2, {}, 2);
    }
  }
  if (has("shots.jsonl")) {
    appendJsonl(join(dir, "shots.jsonl"), { ts: at(0), file: "~/a.jpg" });
    appendJsonl(join(dir, "shots.jsonl"), { ts: at(END), file: "~/b.jpg" });
    appendJsonl(join(dir, "shots.jsonl"), { ts: at(END), stop: "done" });
  }
  const proof = (sonar: string | undefined = "OK") => buildProof({ runsDir, night: NIGHT, config, sonar });
  const text = (sonar?: string): string => renderMarkdown(proof(sonar ?? "OK")).join("\n");
  return { root, config, runsDir, dir, proof, text };
}

describe("proof", () => {
  it("says NIGHT OK for a good night, with a headline from its files", () => {
    const made = night();
    const text = made.text();
    expect(made.proof().result).toBe("NIGHT OK");
    expect(made.proof().headline).toBe(
      `🌙 MoonRust night ${NIGHT}: 7h02m unattended · no input since 22:58:00 · ms PASSED 1193/1193, speed-up 2.40–3.00× per call · gate OK`,
    );
    expect(text).toContain("✓ ran 22:58:00 -> 06:00:00 (7h02m, completed)");
    expect(text).toContain("✓ heartbeats: 85 (expected about 85) · hash chain: build 04");
    expect(text).toContain("✓ largest gap 5m00s: none over 10 min");
    expect(text).toContain("✓ on AC at every heartbeat");
    expect(text).toContain("– sleep: power.log MISSING (build 04)");
    expect(text).toContain("✓ restarts: 0");
    expect(text).toContain("✓ ledger: 4 lines, no duplicate keys");
    expect(text).toContain("✓ ms: PASSED · tests 1193/1193 · gate passed · speed-up 2.40–3.00× per call");
    expect(text).toContain("✓ Sonar gate: OK (SonarCloud, main, now)");
    expect(text).toContain("– report sent: MISSING");
    expect(text).toContain("✓ screenshots: 2, first 22:58:00, last 06:00:00");
    expect(text.split("\n").at(-1)).toBe("**NIGHT OK**");
    expect(renderBox(made.proof()).at(-1)).toBe("NIGHT OK");
  });

  it("accepts a gap that a restart explains, and fails one without a restart", () => {
    const explained = night({ gap: [60, 90], restart: 89 });
    expect(explained.proof().result).toBe("NIGHT OK");
    expect(explained.text()).toContain("1 over 10 min, each explained by a restart");
    expect(explained.text()).toContain("✓ restarts: 1, each automatic (back in 12 s)");

    const open = night({ gap: [60, 90] });
    expect(open.proof().result).toBe("NIGHT FAILED");
    expect(open.text()).toContain("✗ gap with no restart in the ledger: 30m00s from 23:58:00");
  });

  it("fails on keyboard input at 03:00, on battery, and on a Sleep line", () => {
    const touched = night({ input: 242 });
    expect(touched.proof().result).toBe("NIGHT FAILED");
    expect(touched.text()).toContain("✗ keyboard/mouse input at 03:00:00, during the night");
    expect(touched.proof().headline).toContain("touched at 03:00:00");

    expect(night({ power: "battery" }).text()).toContain("✗ on battery from 22:58:00 until the end");
    const slept = night();
    put(slept.dir, "power.log", "x Sleep  Entering Sleep state\ny Assertions PreventUserIdleSystemSleep\n");
    expect(slept.text()).toContain("✗ 1 Sleep lines in power.log");
    expect(slept.proof().result).toBe("NIGHT FAILED");
  });

  it("lists every input and each battery span, as on a night that was touched often", () => {
    const made = night({ without: ["heartbeat.jsonl"] });
    // Minutes after the start. The last two heartbeats of an input place it a second apart.
    const inputs = [0, 50, 55, 60, 62, 355];
    const battery = (minute: number): boolean => (minute >= 70 && minute < 235) || minute >= 415;
    for (let minute = 0; minute <= END - 2; minute += 5) {
      const last = inputs.findLast((input) => input <= minute) ?? 0;
      const hidIdleSeconds = (minute - last) * 60 + (minute % 10 === 0 ? 1 : 0);
      const power = battery(minute) ? "battery" : "AC";
      appendJsonl(join(made.dir, "heartbeat.jsonl"), { ts: at(minute), power, hidIdleSeconds });
    }
    const text = made.text();
    expect(made.proof().result).toBe("NIGHT FAILED");
    const listed = "23:47:59, 23:53:00, 23:57:59, 23:59:59, 04:52:59";
    expect(text).toContain(`✗ keyboard/mouse input at ${listed}, during the night (times sampled from heartbeats)`);
    expect(text).toContain("✗ on battery from 00:08:00 until 02:53:00, from 05:53:00 until the end");
    expect(made.proof().headline).toContain("first touched at 23:47:59");
  });

  it("lists the first 5 input times and counts the rest", () => {
    const made = night({ without: ["heartbeat.jsonl"] });
    for (let minute = 0; minute <= 50; minute += 5) {
      // From minute 15 on, someone types just before every heartbeat.
      const hidIdleSeconds = minute < 15 ? minute * 60 : 0;
      appendJsonl(join(made.dir, "heartbeat.jsonl"), { ts: at(minute), power: "AC", hidIdleSeconds });
    }
    expect(made.text()).toContain("input at 23:13:00, 23:18:00, 23:23:00, 23:28:00, 23:33:00 and 3 more, during");
  });

  it.each(["night.json", "finished.json", "heartbeat.jsonl", "ledger.jsonl", "shots.jsonl"])(
    "is INCOMPLETE without %s",
    (name) => {
      const made = night({ without: [name] });
      expect(made.proof().result).toBe("NIGHT INCOMPLETE");
      expect(made.text()).toContain("MISSING");
    },
  );

  it("fails on duplicate keys, a failed plug, a manual restart and a Sonar ERROR", () => {
    const made = night({ restart: 100 });
    const line = { ts: at(20), night: NIGHT, unit: "ms", step: "record", attempt: 1, try: 1, status: "passed", data: {} };
    appendJsonl(join(made.runsDir, NIGHT, "ledger.jsonl"), line satisfies LedgerEntry);
    put(made.dir, "plug/030000.json", JSON.stringify({ ts: at(99), pass: false, reasons: ["x"], restartedBy: "enter" }));
    const text = made.text("ERROR");
    expect(text).toContain("✗ ledger: duplicate keys: ms record attempt 1 try 1");
    expect(text).toContain("✗ plug 00:37:00: FAIL, x");
    expect(text).toContain("✗ restarts: 1, 1 not automatic");
    expect(text).toContain("✗ Sonar gate: ERROR");
  });

  it("counts a plug that nobody answered as automatic, and puts it in the headline", () => {
    const made = night({ restart: 100 });
    put(made.dir, "plug/003700.json", JSON.stringify({ ts: at(99), pass: true, backSeconds: 11, restartedBy: "script" }));
    expect(made.proof().result).toBe("NIGHT OK");
    expect(made.text()).toContain("✓ restarts: 1, each automatic (back in 11 s)");
    expect(made.proof().headline).toContain("⚡ plug 00:37:00 -> back in 11 s, nothing redone");
  });

  it("takes the gate from the night's log first", async () => {
    const made = night();
    put(made.root, "sonar-project.properties", "sonar.projectKey=a_b\n");
    appendLedger(made.runsDir, { night: NIGHT, unit: "_sonar", step: "sonar", attempt: 1, status: "done", data: { status: "OK" } });
    const printed: string[] = [];
    const get = async (): Promise<Response> => Promise.reject(new Error("must not ask"));
    const options = { root: made.root, config: made.config, print: (line: string) => printed.push(line), get };
    expect(await runProof(["--md"], options)).toBe(0);
    expect(printed.join("\n")).toContain("Sonar gate: OK (the night's log)");
    expect(await runProof(["2000-01-01"], options)).toBe(2);
    expect(await runProof([], { ...options, root: tempDir() })).toBe(2);
  });

  it("asks SonarCloud for the gate, and gives no value when it cannot", async () => {
    const root = tempDir();
    expect(await sonarGate(root)).toBeUndefined();
    put(root, "sonar-project.properties", "sonar.projectKey=a_b\n");
    const asked: string[] = [];
    const answer = (status: number) => async (url: unknown) => {
      asked.push(String(url));
      return new Response(JSON.stringify({ projectStatus: { status: "OK" } }), { status });
    };
    expect(await sonarGate(root, answer(200) as typeof fetch)).toBe("OK");
    expect(await sonarGate(root, answer(500) as typeof fetch)).toBeUndefined();
    expect(await sonarGate(root, async () => Promise.reject(new Error("offline")))).toBeUndefined();
    expect(asked[0]).toBe("https://sonarcloud.io/api/qualitygates/project_status?projectKey=a_b&branch=main");
  });
});

describe("night times", () => {
  const line = (unit: string, step: string, minute: number, data: unknown = {}, attempt = 1, tried = 1): LedgerEntry => ({
    ts: at(minute), night: NIGHT, unit, step, attempt, try: tried, status: "done", data,
  });
  const ledger = [
    line("_watchdog", "shift-start", 0),
    line("ms", "port-1", 1, { seconds: 2.5 }),
    line("ms", "port-1", 2, { seconds: 14.6 }, 1, 2),
    line("ms", "fuzz", 3),
    line("ms", "fuzz", 8, { seconds: 300 }, 1, 2),
    line("_fill", "fill-end", 404),
    line("_report", "reporter", 420),
  ];

  it("keeps the night, the porting and the fuzzing apart", () => {
    expect(nightFacts(NIGHT, ledger, ["ms"]).times).toEqual({
      nightLength: "6h44m",
      timeSpentPorting: "17s",
      timeSpentFuzzing: "5m00s",
    });
  });

  it("leaves out what the ledger does not hold", () => {
    expect(nightFacts(NIGHT, [], ["ms"]).times).toEqual({});
    const cut = [...ledger, line("ms", "fuzz", 9, {}, 2), line("ms", "port-2", 10)];
    expect(nightFacts(NIGHT, cut.slice(1), ["ms"]).times).toEqual({});
  });
});

describe("worth it", () => {
  const worth = (speeds: unknown[], verdict = "PASSED"): string => {
    const line = (step: string, data: unknown): LedgerEntry => ({
      ts: at(0), night: NIGHT, unit: "ms", step, attempt: 1, try: 1, status: "done", data,
    });
    const report = speeds.map((speedup) => ({ fn: "f", speedup }));
    const ledger = [line("bench", { report }), line("record", { verdict })];
    return nightFacts(NIGHT, ledger, ["ms"]).units[0]?.worthIt ?? "";
  };

  it("keeps the original below 1.1, is faster from 1.2, and says when neither", () => {
    expect(worth([0.29, 0.38, 1.09])).toBe("KEEP the original");
    expect(worth([0.5, 1.2])).toBe("faster (0.50× to 1.20×)");
    expect(worth([0.9, 1.1])).toBe("no clear gain");
    expect(worth([1.199])).toBe("no clear gain");
    expect(worth([])).toBe("MISSING (no speed recorded)");
    expect(worth([0.5, null])).toBe("MISSING (no speed recorded)");
    expect(worth([3], "PARKED")).toBe("not proven");
  });
});
