// The deterministic guards: see "Guards" in docs/ARCHITECTURE.md.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync, statSync, type Stats } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { readIfExists, writeRunFile } from "../state/files.ts";
import { outsideDependencies } from "./cargoToml.ts";

export interface GuardTarget {
  /** The unit's repo. */
  repoDir: string;
  /** The unit's crate, relative to `repoDir`. */
  crate: string;
}

/** Hashes only, so a snapshot holds no file content and no absolute path. */
export interface Snapshot {
  files: Record<string, string>;
  cargoToml: string;
  cargoHome: Record<string, string>;
}

export interface Violation {
  path: string;
  reason: string;
}

export const WATCHED_CRATE_FILES = [
  "known-diffs.jsonl",
  "known-failures.txt",
  ".rust-anything/tests.json",
  ".rust-anything/last-gate.json",
];

const BANNED = [
  { pattern: /allow\s*\(/, name: "allow(" },
  { pattern: /#!?\s*\[\s*expect\s*\(/, name: "#[expect(" },
];

const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

function statOf(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

/** A symlink is compared by where it points, not by what is there. */
function fingerprint(path: string): string | undefined {
  const stat = statOf(path);
  if (stat === undefined) return undefined;
  if (stat.isSymbolicLink()) return `link:${sha256(readlinkSync(path))}`;
  return stat.isFile() ? sha256(readFileSync(path)) : "not a file";
}

function listDir(path: string): string[] {
  try {
    return readdirSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw error;
  }
}

function isIgnored(path: string, name: string, isDirectory: boolean, crate: string): boolean {
  // Inside the crate's sources nothing is skipped, or a file could hide there.
  if (path.startsWith(`${crate}/src/`)) return false;
  if (name === "node_modules" || name === ".git") return true;
  if (isDirectory) return name === "target" || name === ".rust-anything";
  return name.endsWith(".node") || path === "rust/audit.jsonl";
}

/** Every file and symlink under `root`, as "/"-separated paths relative to it. */
function walk(root: string, skip: (path: string, name: string, isDirectory: boolean) => boolean, folder = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
    if (skip(path, entry.name, entry.isDirectory())) continue;
    if (entry.isDirectory()) found.push(...walk(root, skip, path));
    else found.push(path);
  }
  return found;
}

function mayEdit(path: string, crate: string): boolean {
  const own = [`${crate}/src/port.rs`, `${crate}/Cargo.lock`, `${crate}/Cargo.toml`];
  return own.includes(path) || path.startsWith(`${crate}/src/port/`);
}

function repoFiles(target: GuardTarget): string[] {
  return walk(target.repoDir, (path, name, isDirectory) => isIgnored(path, name, isDirectory, target.crate));
}

function protectedFiles(target: GuardTarget): Record<string, string> {
  const watched = WATCHED_CRATE_FILES.map((name) => `${target.crate}/${name}`);
  const paths = [...repoFiles(target).filter((path) => !mayEdit(path, target.crate)), ...watched];
  const files: Record<string, string> = {};
  for (const path of paths) {
    const hash = fingerprint(join(target.repoDir, path));
    if (hash !== undefined) files[path] = hash;
  }
  return files;
}

function cargoTomlHash(target: GuardTarget): string | undefined {
  const source = readIfExists(join(target.repoDir, target.crate, "Cargo.toml"));
  return source === undefined ? undefined : sha256(outsideDependencies(source));
}

function cargoHomeConfig(cargoHome: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of listDir(cargoHome).filter((entry) => entry.toLowerCase().startsWith("config"))) {
    const path = join(cargoHome, name);
    // Follows a symlink: cargo reads what it points to, so that is what must not change.
    const isFile = statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
    files[name] = isFile ? sha256(readFileSync(path)) : "not a file";
  }
  return files;
}

export function takeSnapshot(target: GuardTarget, cargoHome: string): Snapshot {
  const cargoToml = cargoTomlHash(target);
  if (cargoToml === undefined) throw new Error(`guard: no Cargo.toml in ${target.crate}`);
  return { files: protectedFiles(target), cargoToml, cargoHome: cargoHomeConfig(cargoHome) };
}

/** Reads the baseline at `path`, or takes it and writes it. A rerun after a kill keeps the first one. */
export function snapshotOnce(path: string, target: GuardTarget, cargoHome: string): Snapshot {
  const saved = readIfExists(path);
  if (saved !== undefined) return JSON.parse(saved) as Snapshot;
  const snapshot = takeSnapshot(target, cargoHome);
  writeRunFile(path, JSON.stringify(snapshot));
  return snapshot;
}

function compare(before: Record<string, string>, after: Record<string, string>): Violation[] {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return paths
    .filter((path) => before[path] !== after[path])
    .map((path) => {
      if (before[path] === undefined) return { path, reason: "created" };
      return { path, reason: after[path] === undefined ? "deleted" : "changed" };
    });
}

/** What the Porter may edit still has to be a plain file without banned attributes. */
function editableViolations(target: GuardTarget): Violation[] {
  const editable = repoFiles(target).filter((path) => mayEdit(path, target.crate));
  const links = editable
    .filter((path) => statOf(join(target.repoDir, path))?.isSymbolicLink())
    .map((path) => ({ path, reason: "is a symlink" }));
  return [...links, ...bannedAttributes(target)];
}

function bannedAttributes(target: GuardTarget): Violation[] {
  const src = join(target.repoDir, target.crate, "src");
  const inPort = statOf(join(src, "port"))?.isDirectory() ? walk(join(src, "port"), () => false) : [];
  const files = ["port.rs", ...inPort.map((path) => `port/${path}`)];
  return files.flatMap((file) => {
    const full = join(src, file);
    const source = statOf(full)?.isFile() ? readFileSync(full, "utf8") : "";
    return BANNED.filter(({ pattern }) => pattern.test(source)).map(({ name }) => ({
      path: `${target.crate}/src/${file}`,
      reason: `uses ${name}`,
    }));
  });
}

/** What changed since the snapshot that the Porter had no right to change. */
export function checkChanges(snapshot: Snapshot, target: GuardTarget): Violation[] {
  const violations = [...compare(snapshot.files, protectedFiles(target)), ...editableViolations(target)];
  const cargoToml = cargoTomlHash(target);
  if (cargoToml !== snapshot.cargoToml) {
    const reason = cargoToml === undefined ? "deleted" : "changed outside [dependencies]";
    violations.push({ path: `${target.crate}/Cargo.toml`, reason });
  }
  return violations;
}

/** `.cargo/config*` and `rust-toolchain*` in one folder. Names are matched as macOS would. */
function buildConfigIn(folder: string): string[] {
  return listDir(folder).flatMap((name) => {
    const lower = name.toLowerCase();
    if (lower.startsWith("rust-toolchain")) return [join(folder, name)];
    if (lower !== ".cargo") return [];
    const inside = listDir(join(folder, name)).filter((entry) => entry.toLowerCase().startsWith("config"));
    return inside.map((entry) => join(folder, name, entry));
  });
}

export interface BuildConfigCheck {
  targetsDir: string;
  crateDir: string;
  cargoHome: string;
  snapshot: Snapshot;
}

/** Run before each verify: nothing may change how cargo builds the crate. */
export function checkBuildConfig({ targetsDir, crateDir, cargoHome, snapshot }: BuildConfigCheck): Violation[] {
  const top = resolve(targetsDir);
  const below = relative(top, resolve(crateDir));
  if (below === ".." || below.startsWith(`..${sep}`) || isAbsolute(below)) {
    throw new Error("guard: the crate is not inside the targets repo");
  }
  const names = below === "" ? [] : below.split(sep);
  const folders = [top, ...names.map((_, index) => join(top, ...names.slice(0, index + 1)))];
  const inRepo = folders.flatMap(buildConfigIn).map((path) => ({
    path: relative(top, path),
    reason: "build configuration is not allowed",
  }));
  const inHome = compare(snapshot.cargoHome, cargoHomeConfig(cargoHome)).map(({ path, reason }) => ({
    path: `$CARGO_HOME/${path}`,
    reason,
  }));
  return [...inRepo, ...inHome];
}
