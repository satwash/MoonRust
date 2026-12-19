import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildEvidence, diffEvidence, EVIDENCE_CAP, gateEvidence, gateSummary } from "../src/tools/evidence.ts";
import { logLines, porterProgram, quotaGone, renderPrompt } from "../src/tools/porter.ts";
import { put, tempDir } from "./helpers.ts";

describe("the Porter's prompt and command", () => {
  it("fills placeholders once, and fails on an unknown one", () => {
    expect(renderPrompt("{{a}} and {{a}}: {{b}}", { a: "$&", b: "{{a}}" })).toBe("$& and $&: {{a}}");
    expect(() => renderPrompt("{{c}}", {})).toThrow(/\{\{c\}\}/);
  });

  it("is tirion unless MOONRUST_PORTER_CMD replaces it", () => {
    expect(porterProgram("/r", {})).toEqual(["tirion"]);
    expect(porterProgram("/r", { MOONRUST_PORTER_CMD: "fake" })).toEqual(["fake"]);
    expect(porterProgram("/r", { MOONRUST_PORTER_CMD: "test/fake-porter.mjs" })).toEqual([
      process.execPath,
      "/r/test/fake-porter.mjs",
    ]);
  });

  it.each([
    ["18h28m36.07s", 66_516.07],
    ["1m30s", 90],
    ["500ms", 0.5],
    ["1.5h.", 5400],
  ])("reads a retry delay of %s as %d s", (delay, seconds) => {
    const error = `Please retry in ${delay}`;
    expect(quotaGone(error, seconds - 0.001)).toBe(true);
    expect(quotaGone(error, seconds + 0.001)).toBe(false);
  });

  it("does not read a long number without a unit as a delay", () => {
    expect(quotaGone(`retry in ${"1".repeat(100_000)}`, 0)).toBe(false);
  });

  it("does not read a log through a symlink", () => {
    const folder = tempDir();
    const secret = put(tempDir(), "secret", "key\n");
    symlinkSync(secret, join(folder, "log"));
    symlinkSync(join(secret, ".."), join(folder, "linked"));
    expect(logLines(join(folder, "log"), folder)).toEqual([]);
    expect(logLines(join(folder, "linked/secret"), folder)).toEqual([]);
    put(folder, "real", "a\nb\n");
    expect(logLines(join(folder, "real"), folder)).toEqual(["a", "b"]);
  });
});

describe("failure evidence", () => {
  const groups = Array.from({ length: 100 }, (_, id) => ({ id, example: "x".repeat(400) }));

  it("keeps whole groups under the cap and says how many are left out", () => {
    const text = diffEvidence({ total: 9, passed: 1, failed: 8, groups, mismatches: ["not this"] });
    expect(text.length).toBeLessThanOrEqual(EVIDENCE_CAP);
    expect(text).toMatch(/\(\d+ more left out\)$/);
    expect(text).not.toContain("not this");
  });

  it("copes with one huge item, a missing report and long compiler output", () => {
    expect(diffEvidence({ groups: ["x".repeat(20_000)] })).toContain("(1 more left out)");
    expect(diffEvidence(undefined)).toContain('"missing":0');
    expect(gateEvidence(undefined)).toBe("rust-anything gate, failing checks:");
    expect(gateSummary({})).toBe("gate failed");
    const build = buildEvidence(`${"x".repeat(20_000)}the error`);
    expect(build.length).toBeLessThanOrEqual(EVIDENCE_CAP);
    expect(build.endsWith("the error")).toBe(true);
  });
});
