import { mkdirSync, readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.ts";
import { listProcesses, parseProcesses, processTree } from "../src/show/procs.ts";
import { renderFrame, watch, type Pane } from "../src/show/watch.ts";
import { duration, fit, paint } from "../src/show/text.ts";
import { put, script, tempDir } from "./helpers.ts";

const realConfig = readFileSync(join(import.meta.dirname, "..", "moonrust.config.json"), "utf8");
const NIGHT = "2026-12-19";
/** Ten minutes into the night, unless a test says otherwise. */
const at = (minutes: number): string => new Date(Date.UTC(2026, 11, 19, 17, 0) + minutes * 60_000).toISOString();
const jsonl = (...lines: unknown[]): string => lines.map((line) => `${JSON.stringify(line)}\n`).join("");

function project(): string {
  const root = tempDir();
  put(root, "moonrust.config.json", realConfig);
  return root;
}

const ledger = (step: string, status: string, extra: Record<string, unknown> = {}) => ({
  ts: at(1), night: NIGHT, unit: "ms", step, attempt: 1, try: 1, status, data: {}, ...extra,
});

/** A night in the middle of its second attempt, resumed once. */
function midNight(): string {
  const root = project();
  const night = `runs/${NIGHT}`;
  put(root, `${night}/night.json`, JSON.stringify({ night: NIGHT, startedAt: at(0) }));
  put(
    root,
    `${night}/ledger.jsonl`,
    jsonl(
      ledger("shift-start", "started", { unit: "_watchdog" }),
      ledger("shift-start", "started", { unit: "_watchdog", attempt: 2 }),
      ledger("port-2", "retry", { attempt: 2 }),
    ),
  );
  put(
    root,
    `${night}/ms/omega-events.jsonl`,
    jsonl(
      { ts: at(1), kind: "workflow.started", resumedAt: ["port-2"], skippedNodeIds: ["start", "fetch", "port-1", "verify-1"] },
      { ts: at(2), kind: "workflow.step.started", nodeId: "port-2" },
      { ts: at(2), kind: "workflow.model.stream", nodeId: "port-2" },
    ),
  );
  const first = put(root, `${night}/ms/porter-a1.log`, "19:00:01 old attempt line\n");
  utimesSync(first, new Date(at(1)), new Date(at(1)));
  const second = put(
    root,
    `${night}/ms/porter-a2.log`,
    "19:02:00 === try: time x, model gemini-3.6-flash, session porter-2026-12-19-ms-a2, new ===\n" +
      "19:02:05 tool: read_slice \u001b[2J\u0007 AIzaSyA1234567890abcdefghijklmnop\n",
  );
  utimesSync(second, new Date(at(2)), new Date(at(2)));
  put(
    root,
    `${night}/heartbeat.jsonl`,
    jsonl(
      { ts: at(0), power: "AC", hidIdleSeconds: 60 },
      { ts: at(5), power: null, hidIdleSeconds: null },
    ),
  );
  put(
    root,
    ".porter-home/hook-log.jsonl",
    jsonl(
      { ts: at(-60), tool: "Bash", allowed: false, reason: "an earlier night" },
      { ts: at(2), tool: "read_slice", allowed: true },
      { ts: at(3), tool: "Write", allowed: false, reason: "outside the crate" },
    ),
  );
  put(root, `${night}/shots.jsonl`, jsonl({ ts: at(8), file: "~/moonrust-shots/a.jpg", bytes: 3 }, { ts: at(9), stop: "x" }));
  return root;
}

const fakePs = (root: string): string =>
  script(
    root,
    "ps",
    `cat <<'END'
  100     1   100 10:00 node --env-file-if-exists=.env src/watchdog.ts
  101   100   101 09:59 /usr/local/bin/node /work/src/shift.ts --night ${NIGHT}
  102   101   102 05:00 tirion --prompt - --session-id porter-${NIGHT}-ms-a2 --resume-existing
  103   102   102 04:00 /usr/local/bin/claude -p
  104     1   104 01:00 vim src/watchdog.ts
  105     1   105 01:00 claude
END`,
  );

function frame(root: string, options: { pane?: Pane; minutes?: number; height?: number; secrets?: string[] } = {}) {
  const { pane, minutes = 10, height = 80, secrets } = options;
  const config = loadConfig(join(root, "moonrust.config.json"));
  const raw = renderFrame({ root, config, pane, secrets, width: 200, height, now: new Date(at(minutes)), ps: fakePs(root) });
  return { raw, text: stripVTControlCharacters(raw.join("\n")), red: raw.filter((line) => line.startsWith("\u001b[31m")) };
}

describe("viewer frames", () => {
  it("shows the header and all four sections", () => {
    const { text, raw } = frame(midNight());
    expect(text).toContain(`MoonRust night ${NIGHT}`);
    expect(text).toContain("elapsed 10m00s / 7h00m · remaining 6h50m");
    expect(text).toContain("report reserve MISSING · STOP file no · restarts 1");
    for (const title of ["OMEGA spine", "TIRION porter", "WATCHMEN", "PROCESSES"]) expect(text).toContain(`── ${title} ──`);
    expect(raw.length).toBeLessThanOrEqual(80);
  });

  it("omega: the running step with its try and model, the resume line and the events", () => {
    const { text } = frame(midNight(), { pane: "omega" });
    expect(text).toMatch(/ms\s+port-2\s+2\s+2\s+gemini-3\.6-flash\s+running/);
    expect(text).toContain("ms: resumed at port-2, skipped 4 done steps");
    expect(text).toContain("ms step.started port-2");
    expect(text).not.toContain("model.stream");
  });

  it("omega: a unit's last ledger line once no step is running", () => {
    const root = midNight();
    put(root, `runs/${NIGHT}/ms/omega-events.jsonl`, jsonl(
      { ts: at(2), kind: "workflow.step.started", nodeId: "verify-1" },
      { ts: at(3), kind: "workflow.step.failed", nodeId: "verify-1", error: "boom" },
    ));
    put(root, `runs/${NIGHT}/ledger.jsonl`, jsonl(ledger("verify-1", "failed")));
    const { text, red } = frame(root, { pane: "omega" });
    expect(text).toMatch(/ms\s+verify-1\s+1\s+1\s+-\s+failed/);
    expect(red.join()).toContain("boom");
  });

  it("tirion: the newest log after a separator, safe to print", () => {
    const { text, raw } = frame(midNight(), { pane: "tirion" });
    expect(text).toContain("following ms/porter-a2.log");
    expect(text.indexOf("old attempt line")).toBeLessThan(text.indexOf("ms attempt 2 · porter-a2.log"));
    expect(text).toContain("<redacted>");
    expect(raw.join()).not.toContain("\u001b[2J");
    expect(raw.join()).not.toContain("\u0007");
  });

  it("watchmen: heartbeats, a stale one and refusals in red", () => {
    const { text, red } = frame(midNight(), { pane: "watchmen", minutes: 20 });
    expect(text).toContain("heartbeats: 2, last 15m00s ago");
    expect(text).toContain("gap -  power AC  idle 1m00s");
    expect(text).toContain("gap 5m00s  power MISSING  idle MISSING");
    expect(text).toContain("watchmen notes: MISSING");
    expect(text).toContain("allow  read_slice");
    expect(text).not.toContain("an earlier night");
    expect(red.join("\n")).toContain("REFUSE Write: outside the crate");
    expect(red.join("\n")).toContain("last 15m00s ago");
  });

  it("watchmen: a fresh heartbeat is not red", () => {
    expect(frame(midNight(), { pane: "watchmen" }).red.join()).not.toContain("heartbeats");
  });

  it("procs: the tree with pid, pgid and elapsed time, and the screenshots", () => {
    const { text } = frame(midNight(), { pane: "procs" });
    expect(text).toContain("screenshots: 1, last 2m00s ago");
    expect(text).toContain("watchdog  pid 100  pgid 100  10:00");
    expect(text).toContain("  shift  pid 101");
    expect(text).toContain("    tirion  pid 102");
    expect(text).toContain("      claude  pid 103");
    expect(text).not.toContain("pid 104");
    expect(text).not.toContain("pid 105");
  });

  it("says MISSING for what a new night does not have yet", () => {
    const root = project();
    put(root, `runs/${NIGHT}/night.json`, JSON.stringify({ night: NIGHT, startedAt: at(0) }));
    put(root, "STOP");
    const { text } = frame(root);
    expect(text).toContain("STOP file yes · restarts MISSING");
    expect(text).toMatch(/ms\s+MISSING/);
    for (const missing of ["omega events: MISSING", "porter log: MISSING", "heartbeats: MISSING", "hook lines: MISSING", "screenshots: MISSING"]) {
      expect(text).toContain(missing);
    }
  });

  it("waits for a night, and keeps the last one on screen", () => {
    expect(frame(project()).text).toContain("waiting for a night");
    const root = midNight();
    put(root, `runs/${NIGHT}/finished.json`, JSON.stringify({ ts: at(8), reason: "completed" }));
    const { text } = frame(root, { minutes: 600 });
    expect(text).toContain(`waiting for a night · last night ${NIGHT}: finished`);
    expect(text).toContain("(completed), ran 8m00s");
    expect(text).toContain("before the night ended");
    expect(text).not.toContain("running");
  });

  it("follows the newest night", () => {
    const root = midNight();
    put(root, `runs/${NIGHT}-2/night.json`, JSON.stringify({ night: `${NIGHT}-2`, startedAt: at(9) }));
    expect(frame(root).text).toContain(`MoonRust night ${NIGHT}-2`);
  });

  it("shows a section that cannot be read, and the others", () => {
    const root = midNight();
    mkdirSync(join(root, `runs/${NIGHT}/ms/porter-a3.log`));
    const { text } = frame(root);
    expect(text).toContain("cannot read:");
    expect(text).toContain("── WATCHMEN ──");
  });
});

describe("watch command", () => {
  const size = () => ({ width: 120, height: 30 });

  it("prints one frame with --once", async () => {
    const root = midNight();
    const written: string[] = [];
    const code = await watch(["--once", "--pane", "tirion"], { root, write: (text) => written.push(text), size, env: {} });
    expect(code).toBe(0);
    expect(written).toHaveLength(1);
    expect(stripVTControlCharacters(written[0] ?? "")).toContain("TIRION porter");
  });

  it("redraws until it is stopped", async () => {
    const root = project();
    const controller = new AbortController();
    const written: string[] = [];
    const write = (text: string): void => {
      if (written.push(text) === 3) controller.abort();
    };
    expect(await watch([], { root, write, size, env: {}, signal: controller.signal, refreshMs: 1, ps: fakePs(root) })).toBe(0);
    expect(written).toHaveLength(3);
    expect(written[1]).toContain("waiting for a night");
  });

  it("refuses unknown arguments", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await watch(["--pane", "nope"], { root: project(), write: () => {} })).toBe(2);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("viewer parts", () => {
  it("redacts before it cuts a line", () => {
    expect(paint({ text: "token abcdefgh12345678 end" }, 12, ["abcdefgh12345678"])).toBe("token <redac");
  });

  it("keeps the newest lines that fit", () => {
    const section = { title: "T", head: [{ text: "h" }], tail: [{ text: "1" }, { text: "2" }, { text: "3" }] };
    expect(fit(section, 4).map((line) => line.text)).toEqual(["── T ──", "h", "2", "3"]);
    expect(fit(section, 2).map((line) => line.text)).toEqual(["── T ──", "h"]);
  });

  it("writes durations", () => {
    expect([duration(5), duration(65), duration(3720)]).toEqual(["5s", "1m05s", "1h02m"]);
  });

  it("reads ps, and says when it cannot", () => {
    expect(parseProcesses("  7  1  7 00:01 node x\n\n")).toEqual([{ pid: 7, ppid: 1, pgid: 7, elapsed: "00:01", command: "node x" }]);
    expect(listProcesses("/nonexistent/ps")).toBeUndefined();
    expect(processTree([])).toEqual([]);
  });
});
