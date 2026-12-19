// What scripts/shots.sh records: screenshots, tmux pane text and why it stopped. No git command.
//   node src/tools/shotLog.ts running                        prints `<night> <run folder>`; exit 3 if none
//   node src/tools/shotLog.ts shot <night> <image>
//   node src/tools/shotLog.ts pane <night> <HHMMSS> <name>   pane text on stdin
//   node src/tools/shotLog.ts stop <night> <reason>
//   node src/tools/shotLog.ts keep <night>                   copies the pane evidence
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, type Config } from "../config.ts";
import { appendJsonl, readIfExists, readJsonl, redactKeys, secretValues, writeRunFile } from "../state/files.ts";
import { evidenceDir, latestNight } from "../state/night.ts";

export const PANE_NAMES = ["omega", "tirion", "watchmen", "procs"];
const NO_NIGHT = 3;

export interface PaneLine {
  ts: string;
  pane: string;
  lines: number;
  /** Relative to the night's folder. */
  file: string;
}

export function recordShot(nightDir: string, image: string, now: Date = new Date()): void {
  const line = { ts: now.toISOString(), file: image, bytes: statSync(image).size };
  // `appendJsonl` shows the home folder as ~.
  appendJsonl(join(nightDir, "shots.jsonl"), line);
}

export interface PaneText {
  stamp: string;
  pane: string;
  text: string;
  secrets: string[];
}

export function recordPane(nightDir: string, { stamp, pane, text, secrets }: PaneText, now: Date = new Date()): void {
  if (!/^\d{6}$/.test(stamp) || !PANE_NAMES.includes(pane)) throw new Error(`shots: bad pane ${stamp} ${pane}`);
  // The empty rows below the text, and the padding `capture-pane -J` keeps.
  const rows = redactKeys(text, secrets).split("\n").map((row) => row.trimEnd());
  while (rows.at(-1) === "") rows.pop();
  const file = `panes/${stamp}-${pane}.txt`;
  writeRunFile(join(nightDir, file), rows.map((row) => `${row}\n`).join(""));
  appendJsonl(join(nightDir, "panes.jsonl"), { ts: now.toISOString(), pane, lines: rows.length, file });
}

/** The first snapshot of each pane in each hour, counted from `from` (ms). */
export function hourly(lines: PaneLine[], from: number): PaneLine[] {
  const kept = new Map<string, PaneLine>();
  for (const line of lines) {
    const key = `${line.pane} ${Math.floor((Date.parse(line.ts) - from) / 3_600_000)}`;
    if (!kept.has(key)) kept.set(key, line);
  }
  return [...kept.values()];
}

/** Copies panes.jsonl and one snapshot per pane per hour into the night's evidence folder. */
export function keepPanes(runsDir: string, night: string): void {
  const nightDir = join(runsDir, night);
  const index = readIfExists(join(nightDir, "panes.jsonl"));
  if (index === undefined) return;
  const lines = readJsonl<PaneLine>(join(nightDir, "panes.jsonl"));
  const evidence = evidenceDir(runsDir, night);
  writeRunFile(join(evidence, "panes.jsonl"), index);
  const start = readIfExists(join(nightDir, "night.json"));
  const startedAt = start === undefined ? lines[0]?.ts : (JSON.parse(start) as { startedAt: string }).startedAt;
  for (const { file } of hourly(lines, Date.parse(startedAt ?? ""))) {
    const text = /^panes\/\d{6}-[a-z]+\.txt$/.test(file) ? readIfExists(join(nightDir, file)) : undefined;
    if (text !== undefined) writeRunFile(join(evidence, file), text);
  }
}

export interface ShotLogOptions {
  root: string;
  config: Config;
  env: NodeJS.ProcessEnv;
  stdin: () => string;
  write: (text: string) => void;
}

export function shotLog(args: string[], { root, config, env, stdin, write }: ShotLogOptions): number {
  const [command, night = "", first = "", second = ""] = args;
  const runsDir = join(root, config.runsDir);
  if (command === "running") {
    const latest = latestNight(runsDir, config.watchdog.nightBudgetSeconds);
    if (!latest?.running) return NO_NIGHT;
    write(`${latest.night} ${join(runsDir, latest.night)}\n`);
    return 0;
  }
  const nightDir = join(runsDir, night);
  if (command === "shot") recordShot(nightDir, first);
  else if (command === "pane") recordPane(nightDir, { stamp: first, pane: second, text: stdin(), secrets: secretValues(env) });
  else if (command === "stop") appendJsonl(join(nightDir, "shots.jsonl"), { ts: new Date().toISOString(), stop: first });
  else if (command === "keep") keepPanes(runsDir, night);
  else return 2;
  return 0;
}

if (import.meta.main) {
  const root = process.env["MOONRUST_ROOT"] ?? join(import.meta.dirname, "..", "..");
  process.exitCode = shotLog(process.argv.slice(2), {
    root,
    config: loadConfig(join(root, "moonrust.config.json")),
    env: process.env,
    stdin: () => readFileSync(0, "utf8"),
    write: (text) => process.stdout.write(text),
  });
}
