// File writes that survive kill -9, and the redaction of everything that goes under runs/.
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

/** Replaces the home folder with `~`. The repo is public, so runs/ must not name it. */
export function redactHome(text: string, home: string = homedir()): string {
  if (home.length <= 1) return text;
  const escaped = home.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return text.replaceAll(new RegExp(`${escaped}(?![A-Za-z0-9_-])`, "g"), "~");
}

const KEY_SHAPES = [
  /AIza[\w-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_\w{20,}/g,
  /\bsk-[\w-]{20,}/g,
  /(?<=\bBearer )[\w.~+/=-]{8,}/g,
  /(?<=[?&]key=)[^&\s"']+/g,
];

/** The values of the environment variables whose names say they are secrets. */
export function secretValues(env: NodeJS.ProcessEnv): string[] {
  return Object.entries(env).flatMap(([name, value]) =>
    /KEY|TOKEN|SECRET|PASSWORD/i.test(name) && value !== undefined && value.length >= 8 ? [value] : [],
  );
}

/** Replaces the given secrets, and anything shaped like a key, with `<redacted>`. */
export function redactKeys(text: string, secrets: string[] = []): string {
  const known = secrets.reduce((out, secret) => out.replaceAll(secret, "<redacted>"), text);
  return KEY_SHAPES.reduce((out, shape) => out.replaceAll(shape, "<redacted>"), known);
}

export function readIfExists(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** The sha256 of a file's content, or undefined when there is no such file. */
export function fileSha256(path: string): string | undefined {
  const text = readIfExists(path);
  return text === undefined ? undefined : createHash("sha256").update(text).digest("hex");
}

/** Writes to a temp file and renames it, so a reader sees the old content or the new, never half. */
export function atomicWrite(path: string, data: string, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, data, { flush: true });
    if (mode !== undefined) chmodSync(temp, mode);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** `atomicWrite` for files under runs/. */
export function writeRunFile(path: string, text: string): void {
  atomicWrite(path, redactHome(text));
}

/** Appends one redacted line. A line cut short by a kill is closed first, so it spoils only itself. */
export function appendJsonl(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const before = readIfExists(path) ?? "";
  const separator = before === "" || before.endsWith("\n") ? "" : "\n";
  appendFileSync(path, `${separator}${redactHome(JSON.stringify(value))}\n`, { flush: true });
}

/** Every complete line of a JSONL file; lines cut short by a kill are ignored. */
export function readJsonl<T>(path: string): T[] {
  const values: T[] = [];
  for (const line of (readIfExists(path) ?? "").split("\n")) {
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null) values.push(value as T);
    } catch {
      // Empty, or half written.
    }
  }
  return values;
}
