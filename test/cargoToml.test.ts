import { describe, expect, it } from "vitest";
import { outsideDependencies, tomlStatements } from "../src/tools/cargoToml.ts";

const base = `[package]
name = "x" # the name
[dependencies]
serde = "1"
[lints.rust]
unused = "warn"
`;

const same = (other: string): boolean => outsideDependencies(other) === outsideDependencies(base);

describe("Cargo.toml outside [dependencies]", () => {
  it.each([
    ["a new dependency", base.replace('serde = "1"', 'serde = "1"\nregex = "1"')],
    ["a multi-line dependency", base.replace('serde = "1"', 'serde = { version = "1", features = [\n  "a",\n] }')],
    ["a dependency subtable", `${base}\n[dependencies.regex]\nversion = "1"\n`],
    ["no dependencies left", base.replace('serde = "1"\n', "")],
    ["comments and blank lines", `# top\n\n${base}\n# end\n`],
  ])("allows %s", (_, text) => {
    expect(same(text)).toBe(true);
  });

  it.each([
    ["a package change", base.replace('"x"', '"y"')],
    ["a lint change", base.replace("warn", "allow")],
    ["a new table", `${base}[profile.release]\nopt-level = 0\n`],
    ["a build dependency", `${base}[build-dependencies]\ncc = "1"\n`],
    ["a target dependency", `${base}[target.'cfg(unix)'.dependencies]\ncc = "1"\n`],
    ["an array table", `${base}[[bin]]\nname = "z"\n`],
    ["a key above the first table", `cargo-features = []\n${base}`],
    ["a table hidden behind a fake header in a string", base.replace('serde = "1"', 'a = """\n[dependencies]\n"""\n[lib]\npath = "x"')],
  ])("notices %s", (_, text) => {
    expect(same(text)).toBe(false);
  });

  it("does not take a header or a comment inside a string for the real thing", () => {
    const text = `a = '''\n[b]\n'''\nc = "# not [a] comment \\" here"\nd = """x""""\n`;
    expect(tomlStatements(text)).toEqual(["a = '''\n[b]\n'''", 'c = "# not [a] comment \\" here"', 'd = """x""""']);
  });
});
