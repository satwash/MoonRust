// The Porter's live log, runs/<night>/<unit>/porter-a<n>.log: its stderr, redacted, one timed line each.
// The logs are git-ignored; `copyPorterLogs` keeps the ends of each in the night's evidence folder.
import { appendFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { readIfExists, redactHome, redactKeys, writeRunFile } from "../state/files.ts";

/** Lines kept from each end of a log in the evidence folder. */
export const KEPT_LINES = 100;

export function porterLogPath(unitDir: string, attempt: number): string {
  return join(unitDir, `porter-a${attempt}.log`);
}

export interface PorterLogOptions {
  path: string;
  model: string;
  sessionId: string;
  secrets: string[];
  /** port.rs as this try found it, for `npm run plug`. */
  portSha?: string;
  now?: () => Date;
}

export interface PorterLogWriter {
  push: (chunk: string) => void;
  /** Writes what is left of an unfinished line. */
  end: () => void;
}

const clock = (time: Date): string => time.toTimeString().slice(0, 8);

/**
 * Writes the header of one try and returns the writer for its stderr. Only whole lines are written, so
 * a key split between two chunks is still found. A log that cannot be written never stops the Porter.
 */
export function openPorterLog(options: PorterLogOptions): PorterLogWriter {
  const { path, model, sessionId, secrets, portSha, now = () => new Date() } = options;
  let broken = false;
  const append = (text: string): void => {
    if (broken) return;
    try {
      appendFileSync(path, text);
    } catch (error) {
      broken = true;
      console.error(`porter log: cannot write ${path}: ${(error as Error).message}`);
    }
  };
  const stamp = (lines: string[]): void => {
    if (lines.length === 0) return;
    const time = clock(now());
    append(lines.map((line) => `${time} ${redactHome(redactKeys(line, secrets))}\n`).join(""));
  };

  mkdirSync(dirname(path), { recursive: true });
  const before = readIfExists(path) ?? "";
  // A line cut short by a kill is closed first.
  if (before !== "" && !before.endsWith("\n")) append("\n");
  // "resumed": an earlier try in this log used the same session.
  const state = before.includes(`, session ${sessionId}, `) ? "resumed" : "new";
  stamp([`=== try: time ${now().toISOString()}, model ${model}, session ${sessionId}, ${state} ===`]);
  if (portSha !== undefined) stamp([`port.rs sha256 ${portSha}`]);

  let partial = "";
  return {
    push: (chunk) => {
      const lines = `${partial}${chunk}`.split("\n");
      partial = lines.pop() ?? "";
      stamp(lines);
    },
    end: () => {
      if (partial !== "") stamp([partial]);
      partial = "";
    },
  };
}

function ends(text: string): string {
  const lines = text.replace(/\n$/, "").split("\n");
  const left = lines.length - 2 * KEPT_LINES;
  const kept =
    left > 0 ? [...lines.slice(0, KEPT_LINES), `... ${left} lines left out ...`, ...lines.slice(-KEPT_LINES)] : lines;
  return `${kept.join("\n")}\n`;
}

/** Copies the first and last lines of each of a unit's logs to `<evidence>/<unit>-porter-a<n>.log`. */
export function copyPorterLogs(unitDir: string, evidence: string, unit: string): void {
  if (!existsSync(unitDir)) return;
  for (const name of readdirSync(unitDir).filter((entry) => /^porter-a\d+\.log$/.test(entry))) {
    const text = readIfExists(join(unitDir, name)) ?? "";
    writeRunFile(join(evidence, `${unit}-${name}`), ends(text));
  }
}
