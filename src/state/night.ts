// Night ids and resume: see "Night, state and resume" in docs/ARCHITECTURE.md.
// runs/<night>/night.json holds the start time; runs/<night>/finished.json is the finished marker.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readIfExists, writeRunFile } from "./files.ts";

export interface Night {
  night: string;
  startedAt: Date;
  resumed: boolean;
}

const NIGHT_ID = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/;

function parts(night: string): { date: string; run: number } {
  const match = NIGHT_ID.exec(night);
  return { date: match?.[1] ?? "", run: Number(match?.[2] ?? 1) };
}

function byAge(a: string, b: string): number {
  const left = parts(a);
  const right = parts(b);
  return left.date.localeCompare(right.date) || left.run - right.run;
}

/** Night folders, oldest first. */
export function listNights(runsDir: string): string[] {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && NIGHT_ID.test(entry.name))
    .map((entry) => entry.name)
    .sort(byAge);
}

/**
 * The night's evidence folder, `runs/<night>/_evidence/`: small files that are committed. The "_" keeps
 * it apart from unit folders.
 */
export function evidenceDir(runsDir: string, night: string): string {
  return join(runsDir, night, "_evidence");
}

/** The local date, as YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function nextNightId(existing: string[], now: Date): string {
  const date = localDate(now);
  const runs = existing.map(parts).filter((night) => night.date === date).map((night) => night.run);
  return runs.length === 0 ? date : `${date}-${Math.max(...runs) + 1}`;
}

const finishedMarker = (runsDir: string, night: string): string => join(runsDir, night, "finished.json");

export function isFinished(runsDir: string, night: string): boolean {
  return existsSync(finishedMarker(runsDir, night));
}

export function finishNight(runsDir: string, night: string, reason: string, now: Date = new Date()): void {
  if (isFinished(runsDir, night)) return;
  writeRunFile(finishedMarker(runsDir, night), `${JSON.stringify({ ts: now.toISOString(), reason })}\n`);
}

export interface NightStatus {
  night: string;
  startedAt: Date | null;
  finished: { ts: string; reason: string } | null;
  /** Not finished and within its budget. A night whose processes were killed still counts. */
  running: boolean;
}

/** The newest night, for readers: unlike `openNight` it writes nothing. */
export function latestNight(runsDir: string, budgetSeconds: number, now: Date = new Date()): NightStatus | undefined {
  const night = listNights(runsDir).at(-1);
  if (night === undefined) return undefined;
  const read = <T>(name: string): T | null => {
    const text = readIfExists(join(runsDir, night, name));
    return text === undefined ? null : (JSON.parse(text) as T);
  };
  const start = read<{ startedAt: string }>("night.json");
  const startedAt = start && new Date(start.startedAt);
  const finished = read<{ ts: string; reason: string }>("finished.json");
  const spent = startedAt !== null && now.getTime() - startedAt.getTime() >= budgetSeconds * 1000;
  return { night, startedAt, finished, running: finished === null && !spent };
}

/** The recorded start of a night; records `now` if a kill came before it was written. */
export function startOf(runsDir: string, night: string, now: Date): Date {
  const path = join(runsDir, night, "night.json");
  const saved = readIfExists(path);
  if (saved !== undefined) return new Date((JSON.parse(saved) as { startedAt: string }).startedAt);
  writeRunFile(path, `${JSON.stringify({ night, startedAt: now.toISOString() })}\n`);
  return now;
}

/**
 * Resumes the newest unfinished night, even after midnight, or starts a new one. An unfinished night
 * whose budget is already spent is marked finished instead, so it cannot swallow the next evening's run.
 */
export function openNight(runsDir: string, budgetSeconds: number, now: Date = new Date()): Night {
  const unfinished = listNights(runsDir).filter((night) => !isFinished(runsDir, night));
  for (const night of unfinished.reverse()) {
    const startedAt = startOf(runsDir, night, now);
    if (now.getTime() - startedAt.getTime() < budgetSeconds * 1000) return { night, startedAt, resumed: true };
    finishNight(runsDir, night, "budget", now);
  }
  const night = nextNightId(listNights(runsDir), now);
  return { night, startedAt: startOf(runsDir, night, now), resumed: false };
}
