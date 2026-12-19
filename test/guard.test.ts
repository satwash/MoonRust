import { readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBuildConfig, checkChanges, snapshotOnce, takeSnapshot, WATCHED_CRATE_FILES } from "../src/tools/guard.ts";
import { put, tempDir } from "./helpers.ts";

const crate = "rust/index-rs";
const manifest = '[package]\nname = "x"\n\n[dependencies]\nserde = "1"\n';

/** A small targets repo like moonrust-targets, with a unit in ts/ms. */
function fixture() {
  const targetsDir = tempDir();
  const repoDir = join(targetsDir, "ts/ms");
  const cargoHome = tempDir();
  put(repoDir, "src/index.ts", "export const ms = 1;\n");
  put(repoDir, "package.json", "{}");
  put(repoDir, `${crate}/Cargo.toml`, manifest);
  put(repoDir, `${crate}/Cargo.lock`, "lock");
  put(repoDir, `${crate}/src/port.rs`, "// stub\n");
  put(repoDir, `${crate}/src/lib.rs`, "#[allow(dead_code)]\nmod port;\n");
  put(repoDir, `${crate}/cases.jsonl`, "{}\n");
  const target = { repoDir, crate };
  const inCrate = (path: string, content = "") => put(repoDir, `${crate}/${path}`, content);
  return { targetsDir, repoDir, cargoHome, target, inCrate, crateDir: join(repoDir, crate) };
}

describe("watched rust-anything files", () => {
  describe.each(WATCHED_CRATE_FILES)("%s", (file) => {
    const violation = (reason: string) => [{ path: `${crate}/${file}`, reason }];

    it("may not be changed, created or deleted", () => {
      const { target, cargoHome, inCrate, crateDir } = fixture();
      const before = takeSnapshot(target, cargoHome);
      inCrate(file, "one");
      expect(checkChanges(before, target)).toEqual(violation("created"));

      const withFile = takeSnapshot(target, cargoHome);
      expect(checkChanges(withFile, target)).toEqual([]);
      inCrate(file, "two");
      expect(checkChanges(withFile, target)).toEqual(violation("changed"));

      rmSync(join(crateDir, file));
      expect(checkChanges(withFile, target)).toEqual(violation("deleted"));
    });
  });

  it("lists the four files of the architecture", () => {
    expect(WATCHED_CRATE_FILES).toEqual([
      "known-diffs.jsonl",
      "known-failures.txt",
      ".rust-anything/tests.json",
      ".rust-anything/last-gate.json",
    ]);
  });
});

describe("what the Porter may change", () => {
  it("allows port.rs, port/, Cargo.lock, [dependencies] and build outputs", () => {
    const { target, cargoHome, inCrate, repoDir } = fixture();
    const before = takeSnapshot(target, cargoHome);
    inCrate("src/port.rs", "pub fn ms() {}\n");
    inCrate("src/port/deep/parse.rs", "pub fn parse() {}\n");
    inCrate("Cargo.lock", "new lock");
    inCrate("Cargo.toml", `${manifest}regex = "1"\n`);
    inCrate("target/release/x", "bin");
    inCrate("index_rs.node", "bin");
    inCrate(".rust-anything/last-diff.json", "{}");
    put(repoDir, "rust/audit.jsonl", "{}");
    put(repoDir, "node_modules/a/index.js", "x");
    expect(checkChanges(before, target)).toEqual([]);
  });

  it.each([
    ["the original", "src/index.ts"],
    ["the recording", `${crate}/cases.jsonl`],
    ["a binding", `${crate}/src/lib.rs`],
    ["a new source file", `${crate}/src/extra.rs`],
    ["a folder named target among the sources", `${crate}/src/target/x.rs`],
    ["a node_modules folder among the sources", `${crate}/src/node_modules/x.rs`],
    ["a build script", `${crate}/build.rs`],
    ["an audit log elsewhere", `${crate}/audit.jsonl`],
  ])("catches a change to %s", (_, path) => {
    const { target, cargoHome, repoDir } = fixture();
    const before = takeSnapshot(target, cargoHome);
    put(repoDir, path, "tampered");
    expect(checkChanges(before, target).map((violation) => violation.path)).toEqual([path]);
  });

  it("catches a deleted file and a Cargo.toml changed outside [dependencies]", () => {
    const { target, cargoHome, inCrate, repoDir } = fixture();
    const before = takeSnapshot(target, cargoHome);
    rmSync(join(repoDir, "package.json"));
    inCrate("Cargo.toml", `${manifest}[profile.release]\ndebug = true\n`);
    expect(checkChanges(before, target)).toEqual([
      { path: "package.json", reason: "deleted" },
      { path: `${crate}/Cargo.toml`, reason: "changed outside [dependencies]" },
    ]);
    rmSync(join(repoDir, crate, "Cargo.toml"));
    expect(checkChanges(before, target)).toContainEqual({ path: `${crate}/Cargo.toml`, reason: "deleted" });
  });

  it("refuses a symlink where a file may be edited", () => {
    const { target, cargoHome, crateDir } = fixture();
    const before = takeSnapshot(target, cargoHome);
    rmSync(join(crateDir, "src/port.rs"));
    symlinkSync("/dev/null", join(crateDir, "src/port.rs"));
    expect(checkChanges(before, target)).toEqual([{ path: `${crate}/src/port.rs`, reason: "is a symlink" }]);
  });

  it("compares a symlink elsewhere by where it points", () => {
    const { target, cargoHome, repoDir } = fixture();
    symlinkSync("src/index.ts", join(repoDir, "link"));
    const before = takeSnapshot(target, cargoHome);
    rmSync(join(repoDir, "link"));
    symlinkSync("package.json", join(repoDir, "link"));
    expect(checkChanges(before, target)).toEqual([{ path: "link", reason: "changed" }]);
  });

  it.each([
    ["src/port.rs", "#[allow(unused)]\nfn a() {}", "uses allow("],
    ["src/port.rs", "#![cfg_attr(all(), allow (unused))]", "uses allow("],
    ["src/port.rs", "#[expect(unused)]\nfn a() {}", "uses #[expect("],
    ["src/port/a/b.rs", "#![expect(unused)]", "uses #[expect("],
    ["src/port/target/b.rs", "#[allow(unused)]", "uses allow("],
  ])("catches a lint override in %s: %j", (file, source, reason) => {
    const { target, cargoHome, inCrate } = fixture();
    const before = takeSnapshot(target, cargoHome);
    inCrate(file, source);
    expect(checkChanges(before, target)).toEqual([{ path: `${crate}/${file}`, reason }]);
  });

  it("does not take .expect() for a lint override", () => {
    const { target, cargoHome, inCrate } = fixture();
    const before = takeSnapshot(target, cargoHome);
    inCrate("src/port.rs", 'fn a() { x.expect("y"); }');
    expect(checkChanges(before, target)).toEqual([]);
  });
});

describe("snapshot", () => {
  it("is taken once, so an edit made before a kill is still caught", () => {
    const { target, cargoHome, repoDir } = fixture();
    const baseline = join(tempDir(), "runs/n/ms/baseline-1.json");
    snapshotOnce(baseline, target, cargoHome);
    put(repoDir, "src/index.ts", "tampered");
    const again = snapshotOnce(baseline, target, cargoHome);
    expect(checkChanges(again, target)).toEqual([{ path: "src/index.ts", reason: "changed" }]);
    expect(readFileSync(baseline, "utf8")).not.toContain(repoDir);
  });

  it("cannot be taken of something that is not a crate", () => {
    const { repoDir, cargoHome } = fixture();
    expect(() => takeSnapshot({ repoDir, crate: "rust/none" }, cargoHome)).toThrow(/no Cargo.toml/);
  });
});

describe("build configuration", () => {
  const check = (made: ReturnType<typeof fixture>, snapshot = takeSnapshot(made.target, made.cargoHome)) =>
    checkBuildConfig({ ...made, snapshot });

  it("passes a clean repo, also with a CARGO_HOME that does not exist", () => {
    const made = fixture();
    expect(check(made)).toEqual([]);
    expect(check({ ...made, cargoHome: join(made.cargoHome, "none") })).toEqual([]);
  });

  const folders = { "the crate": "ts/ms/rust/index-rs/", "a folder between": "ts/", "the repo root": "" };
  const files = [".cargo/config", ".cargo/config.toml", "rust-toolchain.toml"];

  it.each(Object.entries(folders).flatMap(([where, folder]) => files.map((file) => [file, where, folder + file])))(
    "fails on %s at %s",
    (_, __, path) => {
      const made = fixture();
      put(made.targetsDir, path);
      expect(check(made)).toEqual([{ path, reason: "build configuration is not allowed" }]);
    },
  );

  it("matches names as a case-insensitive file system would", () => {
    const made = fixture();
    put(made.targetsDir, "ts/.Cargo/Config.toml");
    put(made.targetsDir, "Rust-Toolchain");
    expect(check(made).map((violation) => violation.path)).toEqual(["Rust-Toolchain", "ts/.Cargo/Config.toml"]);
  });

  it("does not look above the targets repo, and needs the crate inside it", () => {
    const made = fixture();
    const inner = join(made.targetsDir, "ts");
    put(made.targetsDir, "rust-toolchain");
    expect(check({ ...made, targetsDir: inner })).toEqual([]);
    expect(() => check({ ...made, targetsDir: made.cargoHome })).toThrow(/not inside/);
  });

  it.each(["config", "config.toml"])("fails on a new, edited or removed $CARGO_HOME/%s", (name) => {
    const made = fixture();
    const violation = (reason: string) => [{ path: `$CARGO_HOME/${name}`, reason }];
    const without = takeSnapshot(made.target, made.cargoHome);
    put(made.cargoHome, name, "a");
    expect(check(made, without)).toEqual(violation("created"));

    const withFile = takeSnapshot(made.target, made.cargoHome);
    expect(check(made, withFile)).toEqual([]);
    put(made.cargoHome, name, "b");
    expect(check(made, withFile)).toEqual(violation("changed"));
    rmSync(join(made.cargoHome, name));
    expect(check(made, withFile)).toEqual(violation("deleted"));
  });
});
