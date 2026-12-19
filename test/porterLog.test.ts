import { existsSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { redactKeys, secretValues } from "../src/state/files.ts";
import { copyPorterLogs, KEPT_LINES, openPorterLog, porterLogPath } from "../src/tools/porterLog.ts";
import { put, tempDir } from "./helpers.ts";

const now = () => new Date(2026, 11, 19, 23, 4, 5);

describe("redaction", () => {
  it("takes secrets from the environment by name", () => {
    const env = { GEMINI_API_KEY: "secret-key", SONAR_TOKEN: "other-secret", SHORT_KEY: "a", HOME: "/Users/nobody" };
    expect(secretValues(env)).toEqual(["secret-key", "other-secret"]);
  });

  it("replaces known secrets and anything shaped like a key", () => {
    const google = `AIza${"x".repeat(35)}`;
    const github = `ghp_${"y".repeat(36)}`;
    const text = `secret-key ${google} ${github} Bearer abc.def-ghi /v1?key=zzz&a=1`;
    expect(redactKeys(text, ["secret-key"])).toBe(
      "<redacted> <redacted> <redacted> Bearer <redacted> /v1?key=<redacted>&a=1",
    );
  });
});

describe("the Porter's log", () => {
  const open = (path: string, sessionId = "porter-n-ms-a1") =>
    openPorterLog({ path, model: "m1", sessionId, secrets: ["secret-key"], now });

  it("writes a header, then each whole line with its time, redacted even across chunks", () => {
    const path = porterLogPath(join(tempDir(), "ms"), 1);
    const log = open(path);
    log.push(`tool: read ${homedir()}/x\nkey is secr`);
    expect(readFileSync(path, "utf8")).not.toContain("secr");
    log.push("et-key\nlast, no newline");
    log.end();
    log.end();
    expect(readFileSync(path, "utf8").split("\n")).toEqual([
      `23:04:05 === try: time ${now().toISOString()}, model m1, session porter-n-ms-a1, new ===`,
      "23:04:05 tool: read ~/x",
      "23:04:05 key is <redacted>",
      "23:04:05 last, no newline",
      "",
    ]);
  });

  it("says resumed for a session the log has seen, and closes a line cut short", () => {
    const path = porterLogPath(tempDir(), 1);
    open(path);
    put(join(path, ".."), "porter-a1.log", `${readFileSync(path, "utf8")}cut sho`);
    open(path);
    open(path, "porter-n-ms-a");
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    expect(lines[1]).toBe("cut sho");
    expect(lines[2]).toMatch(/session porter-n-ms-a1, resumed ===$/);
    expect(lines[3]).toMatch(/session porter-n-ms-a, new ===$/);
  });

  it("notes port.rs as the try found it, when given", () => {
    const path = porterLogPath(tempDir(), 1);
    openPorterLog({ path, model: "m1", sessionId: "s", secrets: [], portSha: "abc", now });
    expect(readFileSync(path, "utf8").split("\n")[1]).toBe("23:04:05 port.rs sha256 abc");
  });

  it("goes on when the log cannot be written, and says so once", () => {
    const folder = join(tempDir(), "ms");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = open(porterLogPath(folder, 1));
    rmSync(folder, { recursive: true });
    log.push("x\n");
    log.push("y\n");
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("is copied to the evidence folder as its first and last lines", () => {
    const unitDir = tempDir();
    const evidence = join(tempDir(), "_evidence");
    const long = Array.from({ length: 2 * KEPT_LINES + 3 }, (_, index) => `line ${index + 1}`);
    put(unitDir, "porter-a1.log", `${long.join("\n")}\n`);
    put(unitDir, "porter-a2.log", "short\n");
    put(unitDir, "porter.pid", "1\n");
    copyPorterLogs(unitDir, evidence, "ms");
    const copied = readFileSync(join(evidence, "ms-porter-a1.log"), "utf8").trimEnd().split("\n");
    expect(copied).toHaveLength(2 * KEPT_LINES + 1);
    expect(copied.slice(KEPT_LINES - 1, KEPT_LINES + 2)).toEqual(["line 100", "... 3 lines left out ...", "line 104"]);
    expect(readFileSync(join(evidence, "ms-porter-a2.log"), "utf8")).toBe("short\n");
    expect(existsSync(join(evidence, "ms-porter.pid"))).toBe(false);
    copyPorterLogs(join(unitDir, "none"), evidence, "ms");
  });
});
