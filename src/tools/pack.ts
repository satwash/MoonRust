// `node src/tools/pack.ts <night>`, run by scripts/nightshift.sh: the evidence pack in
// ~/moonrust-shots/<night>/pack/ (clips, rough cut, INDEX.md) and the committable proofs, copied into the
// night's evidence folder. Videos and images are never copied into the repo. No git command.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadConfig, type Config } from "../config.ts";
import { buildProof, renderMarkdown, sonarGate, type Proof } from "../proof.ts";
import { findProgram } from "../shift.ts";
import { clock, duration } from "../show/text.ts";
import { readIfExists, readJsonl, redactHome, redactKeys, secretValues, writeRunFile } from "../state/files.ts";
import { readLedger, type LedgerEntry } from "../state/ledger.ts";
import { evidenceDir, listNights } from "../state/night.ts";

export const CLIPS = ["01-night-start.mov", "02-plug.mov", "03-timelapse.mp4", "04-morning-proof.mov"];
const PLUG_CLIP = "02-plug.mov";
const FPS = 30;
/** Ledger lines listed under one clip. */
const LISTED = 10;

export interface PackOptions {
  root: string;
  config: Config;
  home?: string;
  env?: NodeJS.ProcessEnv;
  print?: (line: string) => void;
  sonar?: string | undefined;
}

interface Video {
  ts: string;
  clip: string;
  seconds: number;
}

interface Plug {
  ts: string;
  pass?: boolean;
  backSeconds?: number | null;
  reasons?: string[];
}

interface Pack {
  night: string;
  runsDir: string;
  shotsDir: string;
  dir: string;
  clips: string;
  /** The night the plug clip comes from: this one, or the latest test run that has one. */
  plugNight: string;
}

const present = (path: string): boolean => (statSync(path, { throwIfNoEntry: false })?.size ?? 0) > 0;

/** Puts the time-lapse and, when this run has none, an earlier plug clip next to the recorded ones. */
function gather(root: string, config: Config, home: string, night: string): Pack {
  const shotsRoot = join(home, "moonrust-shots");
  const shotsDir = join(shotsRoot, night);
  const dir = join(shotsDir, "pack");
  const clips = join(dir, "clips");
  mkdirSync(clips, { recursive: true });
  const timelapse = join(shotsDir, "timelapse.mp4");
  if (present(timelapse)) copyFileSync(timelapse, join(clips, "03-timelapse.mp4"));
  let plugNight = night;
  if (!present(join(clips, PLUG_CLIP))) {
    const clipOf = (other: string): string => join(shotsRoot, other, "pack", "clips", PLUG_CLIP);
    const earlier = readdirSync(shotsRoot)
      .filter((other) => /^\d{4}-\d{2}-\d{2}(?:-\d+)?$/.test(other) && other !== night && present(clipOf(other)))
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
      .at(-1);
    if (earlier !== undefined) {
      copyFileSync(clipOf(earlier), join(clips, PLUG_CLIP));
      plugNight = earlier;
    }
  }
  return { night, runsDir: join(root, config.runsDir), shotsDir, dir, clips, plugNight };
}

function plugsOf(runsDir: string, night: string): { name: string; text: string; plug: Plug }[] {
  const folder = join(runsDir, night, "plug");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^\d{6}\.json$/.test(name))
    .sort((a, b) => a.localeCompare(b))
    .flatMap((name) => {
      const text = readIfExists(join(folder, name)) ?? "";
      try {
        return [{ name, text, plug: JSON.parse(text) as Plug }];
      } catch {
        return [];
      }
    });
}

const videos = (pack: Pack): Video[] => readJsonl<Video>(join(pack.runsDir, pack.night, "videos.jsonl"));
const shots = (pack: Pack) =>
  readJsonl<{ ts: string; file?: string }>(join(pack.runsDir, pack.night, "shots.jsonl")).filter((line) => line.file);

function nightTimes(pack: Pack): { start: string | undefined; seconds: number | undefined } {
  const read = (name: string): Record<string, string> => {
    const text = readIfExists(join(pack.runsDir, pack.night, name));
    return text === undefined ? {} : (JSON.parse(text) as Record<string, string>);
  };
  const start = read("night.json")["startedAt"];
  const end = read("finished.json")["ts"];
  const seconds = (Date.parse(end ?? "") - Date.parse(start ?? "")) / 1000;
  return { start, seconds: Number.isNaN(seconds) ? undefined : seconds };
}

/** The 2 s title card before a clip; its times and durations come from the logs. */
export function title(pack: Pack, clip: string): string {
  if (clip === CLIPS[0]) return `${clock(nightTimes(pack).start)}, night starts`;
  if (clip === PLUG_CLIP) return `${clock(plugsOf(pack.runsDir, pack.plugNight).at(-1)?.plug.ts)} plug pulled`;
  if (clip === CLIPS[2]) {
    const { seconds } = nightTimes(pack);
    const count = shots(pack).length;
    const length = seconds === undefined ? "MISSING" : duration(seconds);
    return `${length} in ${count === 0 ? "MISSING" : Math.ceil(count / FPS)} s`;
  }
  return `${clock(videos(pack).find((video) => clip.startsWith(video.clip))?.ts)} proof`;
}

/** Joins the clips with a title card before each; `text` off leaves the cards black. */
function ffmpegArgs(pack: Pack, clips: string[], text: boolean, out: string): string[] {
  const inputs: string[] = [];
  const filters: string[] = [];
  clips.forEach((clip, index) => {
    inputs.push("-f", "lavfi", "-t", "2", "-i", `color=c=black:s=1920x1080:r=${FPS}`, "-i", join(pack.clips, clip));
    const card = join(pack.dir, `title-${index}.txt`);
    writeFileSync(card, title(pack, clip));
    const draw = `drawtext=textfile=${card}:fontcolor=white:fontsize=64:x=(w-text_w)/2:y=(h-text_h)/2,`;
    filters.push(
      `[${2 * index}:v]${text ? draw : ""}setsar=1,format=yuv420p[c${index}]`,
      `[${2 * index + 1}:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=${FPS},setsar=1,format=yuv420p[v${index}]`,
    );
  });
  const parts = clips.map((_, index) => `[c${index}][v${index}]`).join("");
  filters.push(`${parts}concat=n=${2 * clips.length}:v=1:a=0[out]`);
  return ["-y", "-loglevel", "error", ...inputs, "-filter_complex", filters.join(";"), "-map", "[out]", "-c:v", "libx264", out];
}

/** What became of the rough cut, in one sentence. */
function roughCut(pack: Pack, env: NodeJS.ProcessEnv, clips: string[]): string {
  if (clips.length === 0) return "Rough cut skipped: there are no clips.";
  let ffmpeg: string;
  try {
    ffmpeg = findProgram("ffmpeg", env["PATH"]);
  } catch {
    return "Rough cut skipped: ffmpeg is not installed.";
  }
  const out = join(pack.dir, "rough-cut.mp4");
  try {
    for (const text of [true, false]) {
      try {
        execFileSync(ffmpeg, ffmpegArgs(pack, clips, text, out), { env, stdio: "ignore" });
        const cards = text ? "" : " Its title cards are blank: this ffmpeg could not draw text.";
        return `rough-cut.mp4: the ${clips.length} clips in order, a 2 s title card before each.${cards}`;
      } catch {
        rmSync(out, { force: true });
      }
    }
    return "Rough cut skipped: ffmpeg failed.";
  } finally {
    for (let index = 0; index < clips.length; index += 1) rmSync(join(pack.dir, `title-${index}.txt`), { force: true });
  }
}

const ledgerLine = ({ ts, unit, step, attempt, try: number, status }: LedgerEntry): string =>
  `${clock(ts)} ${unit} ${step} ${attempt}/${number} ${status}`;

/** Ledger lines written while the clip was recorded, a minute of grace on either side. */
function during(pack: Pack, video: Video | undefined): string[] {
  if (video === undefined) return ["MISSING (videos.jsonl)"];
  const from = Date.parse(video.ts) - 60_000;
  const to = from + video.seconds * 1000 + 120_000;
  const lines = readLedger(pack.runsDir, pack.night).filter((entry) => {
    const time = Date.parse(entry.ts);
    return time >= from && time <= to;
  });
  return lines.length === 0 ? ["no ledger line in this time"] : lines.slice(0, LISTED).map(ledgerLine);
}

interface Entry {
  shows: string;
  start: string;
  length: string;
  logs: string[];
}

function entryOf(pack: Pack, clip: string, proof: Proof): Entry {
  const video = videos(pack).find((line) => clip.startsWith(line.clip));
  const recorded = { start: clock(video?.ts), length: video ? `up to ${video.seconds} s` : "MISSING" };
  if (clip === CLIPS[0]) return { ...recorded, shows: "the night starting in `npm run show`", logs: during(pack, video) };
  if (clip === PLUG_CLIP) {
    const plug = plugsOf(pack.runsDir, pack.plugNight).at(-1)?.plug;
    const other = pack.plugNight === pack.night ? "" : ` (from the run of night ${pack.plugNight})`;
    const verdict = plug
      ? `plug ${clock(plug.ts)}: pass ${plug.pass ?? "MISSING"}, back in ${plug.backSeconds ?? "MISSING"} s ${(plug.reasons ?? []).join("; ")}`
      : "plug JSON MISSING";
    const start = other ? clock(plug?.ts) : recorded.start;
    return { start, length: recorded.length, shows: `the plug pulled mid-port${other}`, logs: [verdict.trim()] };
  }
  if (clip === CLIPS[2]) {
    const taken = shots(pack);
    const span = `screenshots: ${taken.length}, ${clock(taken[0]?.ts)} to ${clock(taken.at(-1)?.ts)}`;
    return { start: clock(taken[0]?.ts), length: `${(taken.length / FPS).toFixed(1)} s`, shows: "the night as a time-lapse", logs: [span] };
  }
  return { ...recorded, shows: "`npm run proof` in the morning", logs: [`proof: ${proof.result}`] };
}

function index(pack: Pack, clips: string[], proof: Proof, cut: string): string {
  const entries = CLIPS.flatMap((clip) => {
    if (!clips.includes(clip)) return ["", `## ${clip}`, "", "MISSING: not recorded."];
    const { shows, start, length, logs } = entryOf(pack, clip, proof);
    return ["", `## ${clip}`, "", `Start ${start} · length ${length} · ${shows}`, "", "```text", ...logs, "```"];
  });
  return [`# Evidence pack, night ${pack.night}`, "", proof.headline, "", cut, ...entries, ""].join("\n");
}

/** Copies the committable proofs into runs/<night>/_evidence/. */
function keep(pack: Pack, proof: Proof, secrets: string[]): string[] {
  const nightDir = join(pack.runsDir, pack.night);
  const evidence = evidenceDir(pack.runsDir, pack.night);
  const kept: string[] = [];
  const write = (name: string, text: string | undefined): void => {
    if (text === undefined || text === "") return;
    writeRunFile(join(evidence, name), redactKeys(text, secrets));
    kept.push(name);
  };
  for (const name of ["ledger.jsonl", "heartbeat.jsonl", "shots.jsonl", "videos.jsonl", "power.log"]) {
    write(name, readIfExists(join(nightDir, name)));
  }
  for (const { name, text } of plugsOf(pack.runsDir, pack.night)) write(`plug-${name}`, text);
  const tests = readJsonl<{ night?: string }>(join(pack.runsDir, "kill-test.jsonl")).filter((line) => line.night === pack.night);
  write("kill-test.jsonl", tests.map((line) => `${JSON.stringify(line)}\n`).join(""));
  write("proof.md", `${renderMarkdown(proof).join("\n")}\n`);
  return kept;
}

export function buildPack(night: string, options: PackOptions): number {
  const { root, config, home = homedir(), env = process.env, print = (line) => console.log(line), sonar } = options;
  if (!listNights(join(root, config.runsDir)).includes(night)) {
    print("usage: node src/tools/pack.ts <night>, a night of runs/");
    return 2;
  }
  const pack = gather(root, config, home, night);
  const proof = buildProof({ runsDir: pack.runsDir, night, config, sonar });
  const clips = CLIPS.filter((clip) => present(join(pack.clips, clip)));
  const cut = roughCut(pack, env, clips);
  writeFileSync(join(pack.dir, "INDEX.md"), redactHome(index(pack, clips, proof, cut), home));
  const kept = keep(pack, proof, secretValues(env));
  print(`pack: ${clips.length}/${CLIPS.length} clips. ${cut}`);
  print(`pack: ~/moonrust-shots/${night}/pack · kept in runs/${night}/_evidence: ${kept.join(", ")}`);
  return 0;
}

if (import.meta.main) {
  const root = process.env["MOONRUST_ROOT"] ?? join(import.meta.dirname, "..", "..");
  const config = loadConfig(join(root, "moonrust.config.json"));
  process.exitCode = buildPack(process.argv[2] ?? "", { root, config, sonar: await sonarGate(root) });
}
