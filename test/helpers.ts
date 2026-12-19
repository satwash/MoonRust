import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";

const made: string[] = [];

afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A fresh folder, removed after the test. Its path has no symlinks, also on macOS. */
export function tempDir(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "moonrust-")));
  made.push(folder);
  return folder;
}

export function put(root: string, path: string, content = ""): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

export function script(root: string, path: string, body: string): string {
  const full = put(root, path, `#!/bin/sh\n${body}\n`);
  chmodSync(full, 0o700);
  return full;
}
