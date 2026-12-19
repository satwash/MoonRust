// The evidence pack of `npm run nightshift`, with a fake ffmpeg.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { appendJsonl } from "../src/state/files.ts";
import { appendLedger } from "../src/state/ledger.ts";
import { buildPack } from "../src/tools/pack.ts";
import { put, script, tempDir } from "./helpers.ts";

const NIGHT = "2026-12-19";
const at = (second: number): string => new Date(Date.UTC(2026, 11, 19, 12, 0, second)).toISOString();

function night(ffmpeg?: string) {
  const root = tempDir();
  const home = join(root, "home");
  const bin = join(root, "bin");
  put(bin, ".keep");
  if (ffmpeg !== undefined) script(bin, "ffmpeg", ffmpeg);
  const runs = join(root, "runs");
  const dir = join(runs, NIGHT);
  put(dir, "night.json", JSON.stringify({ startedAt: at(0) }));
  put(dir, "finished.json", JSON.stringify({ ts: at(500), reason: "completed" }));
  appendLedger(runs, { night: NIGHT, unit: "ms", step: "fetch", attempt: 1, status: "done", ts: at(5) });
  appendJsonl(join(dir, "heartbeat.jsonl"), { ts: at(1), power: "AC", hidIdleSeconds: 1 });
  appendJsonl(join(dir, "shots.jsonl"), { ts: at(2), file: "~/x.jpg" });
  appendJsonl(join(dir, "videos.jsonl"), { ts: at(0), clip: "01-night-start", seconds: 120 });
  appendJsonl(join(dir, "videos.jsonl"), { ts: at(910), clip: "04-morning-proof", seconds: 30 });
  appendJsonl(join(runs, "kill-test.jsonl"), { night: NIGHT, pass: true });
  appendJsonl(join(runs, "kill-test.jsonl"), { night: "2026-12-01", pass: false });
  const clips = join(home, "moonrust-shots", NIGHT, "pack", "clips");
  put(clips, "01-night-start.mov", "a");
  put(clips, "04-morning-proof.mov", "d");
  put(join(home, "moonrust-shots", NIGHT), "timelapse.mp4", "c");
  // A test run before this night has the plug clip.
  put(join(home, "moonrust-shots", "2026-12-18"), "pack/clips/02-plug.mov", "b");
  put(join(runs, "2026-12-18"), "plug/101010.json", JSON.stringify({ ts: at(30), pass: true, backSeconds: 3 }));
  const printed: string[] = [];
  const build = (id = NIGHT) =>
    buildPack(id, {
      root,
      home,
      config: loadConfig(join(import.meta.dirname, "..", "moonrust.config.json")),
      env: { PATH: bin },
      print: (line) => printed.push(line),
    });
  const pack = join(home, "moonrust-shots", NIGHT, "pack");
  const index = (): string => readFileSync(join(pack, "INDEX.md"), "utf8");
  return { root, dir, pack, build, index, text: () => printed.join("\n") };
}

describe("evidence pack", () => {
  it("collects the clips, joins them and keeps the proofs, never a video or image", () => {
    const made = night(`for last; do :; done\nprintf mp4 > "$last"`);
    expect(made.build()).toBe(0);
    expect(made.text()).toContain("4/4 clips");
    expect(existsSync(join(made.pack, "rough-cut.mp4"))).toBe(true);
    expect(readdirSync(made.pack).filter((name) => name.startsWith("title-"))).toEqual([]);
    const index = made.index();
    expect(index).toContain("the plug pulled mid-port (from the run of night 2026-12-18)");
    expect(index).toContain("back in 3 s");
    expect(index).toContain("ms fetch 1/1 done");
    expect(index).toContain("screenshots: 1");
    expect(index).toContain("proof: NIGHT INCOMPLETE");
    expect(readdirSync(join(made.dir, "_evidence")).sort((a, b) => a.localeCompare(b))).toEqual([
      "heartbeat.jsonl", "kill-test.jsonl", "ledger.jsonl", "proof.md", "shots.jsonl", "videos.jsonl",
    ]);
    expect(readFileSync(join(made.dir, "_evidence", "kill-test.jsonl"), "utf8")).not.toContain("2026-12-01");
  });

  it("uses blank title cards when this ffmpeg cannot draw text", () => {
    const made = night(`case "$*" in *drawtext*) exit 1 ;; esac\nfor last; do :; done\nprintf mp4 > "$last"`);
    made.build();
    expect(made.index()).toContain("title cards are blank");
  });

  it("says why there is no rough cut, and refuses an unknown night", () => {
    const none = night();
    none.build();
    expect(none.index()).toContain("Rough cut skipped: ffmpeg is not installed.");
    const broken = night("exit 1");
    broken.build();
    expect(broken.index()).toContain("Rough cut skipped: ffmpeg failed.");
    expect(none.build("../x")).toBe(2);
  });
});
