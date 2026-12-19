import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findProgram } from "../src/shift.ts";
import { readJsonl } from "../src/state/files.ts";
import { put } from "./helpers.ts";
import { CRATE, NIGHT, PORT, shiftProject } from "./shiftProject.ts";

afterEach(() => {
  delete process.env["OMEGA_TOOL_JOURNAL_DIR"];
});

const passing = { write: { [PORT]: "// PASS\n" } };

describe("a unit", { timeout: 60_000 }, () => {
  it("is parked after 3 attempts when the Porter changes nothing", async () => {
    const made = shiftProject();
    expect(await made.run()).toBe(0);
    expect(made.steps()).toEqual([
      "start 1 done",
      "fetch 1 done",
      "port-1 1 done",
      "verify-1 1 failed",
      "port-2 1 done",
      "verify-2 1 failed",
      "shift-lead 1 done",
      "port-3 1 done",
      "verify-3 1 parked",
      "record 1 parked",
    ]);
    expect(made.data("record")).toEqual({
      verdict: "PARKED",
      reason: "3 attempts without passing; last: diff 0/2 recorded cases match, 2 expected",
      attempts: 3,
    });
    expect(made.data("port-1")).toMatchObject({ exitCode: 0, outcome: "completed", modelRequests: 1 });
    expect(made.data("port-1")?.["seconds"]).toEqual(expect.any(Number));
    const verified = ["refresh", "build", "diff"];
    expect(made.rustAnythingCalls().map((call) => call.command)).toEqual([...verified, ...verified, ...verified]);
    expect(existsSync(join(made.unitDir, "checkpoint.json"))).toBe(true);
    expect(existsSync(join(made.unitDir, "journal"))).toBe(true);
    expect(existsSync(join(made.unitDir, "porter.pid"))).toBe(false);
  });

  it("logs the Porter's stderr and Omega's events, and keeps the log's ends as evidence", async () => {
    const made = shiftProject([{ ...passing, stderr: ["tool: read with secret-key"] }]);
    expect(await made.run({ GEMINI_API_KEY: "secret-key" })).toBe(0);
    const log = readFileSync(join(made.unitDir, "porter-a1.log"), "utf8");
    expect(log).toMatch(/^\d\d:\d\d:\d\d === try: time \S+, model \S+, session porter-2026-12-19-ms-a1, new ===\n/);
    expect(log).toMatch(/^\d\d:\d\d:\d\d tool: read with <redacted>$/m);
    expect(readFileSync(join(made.runsDir, NIGHT, "_evidence", "ms-porter-a1.log"), "utf8")).toBe(log);

    const events = readJsonl<{ kind: string; nodeId?: string; status?: string }>(join(made.unitDir, "omega-events.jsonl"));
    expect(events[0]?.kind).toBe("workflow.started");
    expect(events.at(-1)?.kind).toBe("workflow.finished");
    expect(events).toContainEqual(expect.objectContaining({ kind: "workflow.step.started", nodeId: "port-1" }));
    expect(events).toContainEqual(expect.objectContaining({ kind: "workflow.step.finished", nodeId: "port-1", status: "succeeded" }));
    expect(events.map((event) => event.kind)).toContain("workflow.checkpointed");
  });

  it("passes, is gated and benched, and runs no further attempt", async () => {
    const made = shiftProject([passing]);
    expect(await made.run()).toBe(0);
    expect(made.steps().slice(2)).toEqual(["port-1 1 done", "verify-1 1 passed", "bench 1 done", "record 1 passed"]);
    expect(made.porterCalls()).toHaveLength(1);
    expect(made.rustAnythingCalls().map((call) => call.args)).toEqual([
      "refresh rust/index-rs",
      "build rust/index-rs",
      "diff rust/index-rs --json",
      "gate rust/index-rs --json",
      "bench rust/index-rs --json",
    ]);
    expect(made.data("bench")).toMatchObject({ report: [{ fn: "format", speedup: 2 }] });
  });

  it("fetches into both cargo homes, and verifies apart from the Porter's", async () => {
    const made = shiftProject([passing]);
    await made.run({ GEMINI_API_KEY: "secret-key" });
    const verifyHome = join(made.root, ".verify-home");
    const manifest = join(made.targets, CRATE, "Cargo.toml");
    expect(made.cargoCalls()).toEqual([
      `${join(made.root, "cargo-home")}|fetch --manifest-path ${manifest}`,
      `${join(verifyHome, "cargo")}|fetch --manifest-path ${manifest}`,
    ]);
    for (const call of made.rustAnythingCalls()) {
      expect(call).toMatchObject({
        cwd: join(made.targets, "ts/ms"),
        cargoHome: join(verifyHome, "cargo"),
        targetDir: join(verifyHome, "target/ms"),
        key: "unset",
      });
    }
    expect(made.rustAnythingCalls()).toHaveLength(5);
  });

  it("gives the Porter exactly the listed environment, the flags and the task", async () => {
    const made = shiftProject([passing]);
    await made.run({ GEMINI_API_KEY: "secret-key", SONAR_TOKEN: "other-secret" });
    const [call] = made.porterCalls();
    const added = ["PWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"];
    expect(Object.keys(call?.env ?? {}).filter((name) => !added.includes(name)).sort()).toEqual(
      [...made.config.porter.env].sort(),
    );
    const home = join(made.root, ".porter-home");
    expect(call?.env["TIRION_HOME"]).toBe(home);
    expect(call?.env["PATH"]?.startsWith(`${join(home, "bin")}:`)).toBe(true);
    expect(call?.args).toEqual([
      ...["--prompt", "-", "--session-id", `porter-${NIGHT}-ms-a1`, "--resume-existing", "--format", "result-json"],
      ...["--timeout", "1200", "--max-model-requests", "60", "--access", "auto", "--no-subagents"],
      ...["--hooks-config", join(home, "hooks.json"), "-C", made.targets],
    ]);
    expect(call?.task).toContain("Unit: `ms` (attempt 1 of 3)");
    expect(call?.task).toContain("`ts/ms/src/index.ts`");
    expect(call?.task).toContain(`Crate: \`${CRATE}\``);
    expect(call?.task).not.toContain("{{");
    expect(readFileSync(join(home, "config/user-settings.toml"), "utf8")).toContain("porter-fallback");
    expect(readFileSync(join(made.runsDir, NIGHT, "ledger.jsonl"), "utf8")).not.toContain("secret");
  });

  it("tells the next attempt the totals and groups of the diff", async () => {
    const made = shiftProject([{}, passing]);
    await made.run();
    const [first, second] = made.porterCalls();
    expect(first?.task).not.toContain("did not pass");
    expect(second?.task).toContain('{"total":2,"passed":0,"failed":2,"missing":0}');
    expect(second?.task).toContain('{"id":"g-ms","cases":2}');
    expect(second?.task).not.toContain("hidden");
    expect(made.data("record")).toMatchObject({ verdict: "PASSED", attempts: 2 });
  });

  it.each([
    ["GATEFAIL", "shrink it", "gate failed: size"],
    ["NOBUILD", "error[E0308]: mismatched types", "build failed"],
    ["NOREFRESH", "unsupported type in the signature of parse", "refresh failed"],
  ])("tells the next attempt why %s failed", async (marker, evidence, reason) => {
    const made = shiftProject([{ write: { [PORT]: `// ${marker}\n` } }, passing]);
    await made.run();
    expect(made.data("verify-1")).toMatchObject({ reason });
    expect(made.porterCalls()[1]?.task).toContain(evidence);
    expect(made.porterCalls()[1]?.task).not.toContain("formatted");
  });

  it.each([
    ["edits a protected file", { "ts/ms/src/index.ts": "tampered" }, "ts/ms/src/index.ts changed"],
    ["edits the targets repo root", { "README.md": "x" }, "README.md created"],
    ["adds #[allow(...)]", { [PORT]: "#[allow(unused)]\n" }, "uses allow("],
    ["adds a path dependency", { [`${CRATE}/Cargo.toml`]: '[package]\nname = "x"\n\n[dependencies]\nserde = "1"\nx = { path = "x" }\n' }, "new path, git or registry dependency"],
    ["writes .cargo/config.toml in the crate", { [`${CRATE}/.cargo/config.toml`]: "" }, ".cargo/config.toml created"],
  ])("is parked by the guard, before anything is built, when the Porter %s", async (_, write, reason) => {
    const made = shiftProject([{ write }]);
    await made.run();
    expect(made.steps().slice(2)).toEqual(["port-1 1 parked", "record 1 parked"]);
    expect(made.data("record")?.["reason"]).toContain(reason);
    expect(made.porterCalls()).toHaveLength(1);
    expect(made.rustAnythingCalls()).toEqual([]);
  });

  it("is parked before verify-1 builds when the Porter writes a cargo config in its cargo home", async () => {
    const made = shiftProject([{ write: { "$CARGO_HOME/config.toml": "" } }]);
    await made.run();
    expect(made.steps().slice(2)).toEqual(["port-1 1 done", "verify-1 1 parked", "record 1 parked"]);
    expect(made.data("record")?.["reason"]).toBe("build configuration: $CARGO_HOME/config.toml created");
    expect(made.rustAnythingCalls()).toEqual([]);
  });

  it("is parked when the Porter used tools and the hook saw none", async () => {
    const made = shiftProject([{ result: { tools: { calls: 2 } } }]);
    await made.run();
    expect(made.data("record")?.["reason"]).toBe("the Porter used tools but its hook logged none of them");
  });

  it("records what the hook and the wrapper refused", async () => {
    const read = { tool_name: "read_slice", tool_input: { path: "/etc/hosts" } };
    const made = shiftProject([
      { ...passing, hook: [read], shell: `PATH="$TIRION_HOME/bin:$PATH" rust-anything gate ${CRATE}`, result: { tools: { calls: 1 } } },
    ]);
    await made.run();
    expect(made.data("port-1")?.["refusals"]).toEqual([expect.stringContaining("read_slice: outside the targets repo")]);
    expect(made.data("port-1.refused")).toMatchObject({ count: 1, lines: [expect.stringContaining("rust-anything gate")] });
    expect(existsSync(join(made.targets, CRATE, ".rust-anything/porter-refused.log"))).toBe(false);
    // The wrapper refused: the gate the spine ran is the only one.
    expect(made.rustAnythingCalls().filter((call) => call.command === "gate")).toHaveLength(1);
  });
});

describe("provider errors", { timeout: 60_000 }, () => {
  const refusal = (code: number, text: string) => ({
    result: {
      outcome: { status: "cancelled" },
      error: `the run's time limit ended it while the provider was being retried; ${code} ${text}`,
      model_steps: 0,
    },
    exit: 143,
  });
  const unavailable = refusal(503, "Service Unavailable");
  const retryLine = (n: number) => `tirion: provider retry ${n}, rate limited, retrying in 0s, quota`;
  const fiveRetries = [1, 2, 3, 4, 5].map(retryLine);

  it("leave the attempt count at 1 when the call succeeds in the end", async () => {
    const made = shiftProject([unavailable, unavailable, passing]);
    await made.run();
    expect(made.steps().slice(2, 6)).toEqual(["port-1 1 retry", "port-1 2 retry", "port-1 3 done", "verify-1 1 passed"]);
    expect(made.data("record")).toMatchObject({ verdict: "PASSED", attempts: 1 });
    const sessions = made.porterCalls().map((call) => call.args[call.args.indexOf("--session-id") + 1]);
    expect(new Set(sessions)).toEqual(new Set([`porter-${NIGHT}-ms-a1`]));
    expect(new Set(made.porterCalls().map((call) => call.task)).size).toBe(1);
  });

  it("switch to the fallback model, then end the unit BLOCKED without verifying", async () => {
    const made = shiftProject([unavailable]);
    expect(await made.run()).toBe(0);
    expect(made.steps().slice(2)).toEqual([
      "port-1 1 retry",
      "port-1 2 retry",
      "port-1 3 retry",
      "port-1 4 retry",
      "port-1.switch 1 switch",
      "port-1 5 retry",
      "port-1 6 retry",
      "port-1 7 retry",
      "port-1 8 blocked",
      "record 1 blocked",
    ]);
    const models = made.porterCalls().map((call) => {
      const at = call.args.indexOf("--build-base-model");
      return at === -1 ? "primary" : call.args[at + 1];
    });
    expect(models).toEqual([...Array(4).fill("primary"), ...Array(4).fill("gemini-3.5-flash-lite")]);
    expect(made.data("record")).toMatchObject({ verdict: "BLOCKED (provider)", attempts: 0 });
    expect(made.data("record")?.["reason"]).toContain("503 Service Unavailable");
    expect(made.rustAnythingCalls()).toEqual([]);
  });

  it.each([
    ["a 429", refusal(429, "Too Many Requests")],
    ["a model timeout", { result: { outcome: { status: "cancelled" }, error: "time limit", model_steps: 0 }, exit: 143 }],
    ["an empty response", { result: { outcome: { status: "incomplete", reason: "recovery_exhausted" } }, exit: 1 }],
    ["5 retries on stderr, which stop Tirion", { stderr: fiveRetries, hang: true }],
  ])("include %s", async (_, call) => {
    const made = shiftProject([call, passing]);
    await made.run();
    expect(made.steps().slice(2, 4)).toEqual(["port-1 1 retry", "port-1 2 done"]);
    expect(made.data("record")).toMatchObject({ verdict: "PASSED", attempts: 1 });
  });

  it.each([
    ["reaches its limit after the model had been answering", { result: { outcome: { status: "cancelled" }, error: "time limit", model_steps: 4 }, exit: 143 }],
    ["has retries with tool calls between them", { stderr: [...fiveRetries.slice(1), "tool: shell, ls", retryLine(1)], hook: [{ tool_name: "Bash", tool_input: { command: "ls" } }] }],
    ["changes nothing after using tools", { result: { outcome: { status: "incomplete", reason: "recovery_exhausted" }, tools: { calls: 1 } }, hook: [{ tool_name: "Glob", tool_input: { pattern: "*" } }] }],
  ])("do not include a run that %s", async (_, call) => {
    const made = shiftProject([call, passing]);
    await made.run();
    expect(made.steps().slice(2, 4)).toEqual(["port-1 1 done", "verify-1 1 failed"]);
  });

  it("include a model that never answers, stopped long before the time limit", async () => {
    const made = shiftProject([{ hang: true }, passing]);
    made.config.porter.firstReplySeconds = 2;
    await made.run();
    expect(made.steps().slice(2, 4)).toEqual(["port-1 1 retry", "port-1 2 done"]);
    expect(made.ledger()[2]?.data).toMatchObject({ outcome: "stopped", providerError: "stopped: no tool call within 2 s" });
    expect(made.data("record")).toMatchObject({ verdict: "PASSED", attempts: 1 });
  });

  it("do not include a slow run that has made a tool call", async () => {
    const made = shiftProject([
      { ...passing, stderr: ["tool: shell, ls"], hook: [{ tool_name: "Bash", tool_input: { command: "ls" } }], delaySeconds: 3 },
    ]);
    made.config.porter.firstReplySeconds = 2;
    await made.run();
    expect(made.steps().slice(2, 4)).toEqual(["port-1 1 done", "verify-1 1 passed"]);
  });

  const quota = (limit: string, delay: string) => ({
    result: {
      outcome: { status: "failed" },
      error: `provider request failed: (RESOURCE_EXHAUSTED): You exceeded your current quota. ${limit} limit exceeded. Please retry in ${delay}. · wait for Google's daily reset`,
    },
    exit: 1,
  });
  const daily = quota("Generate content requests per day", "18h28m36.074663792s");
  const modelsOf = (made: ReturnType<typeof shiftProject>) =>
    made.porterCalls().map((call) => (call.args.includes("--build-base-model") ? "fallback" : "primary"));

  it.each([
    ["the daily quota is used up", daily],
    ["the named delay outlasts the night", quota("Generate requests", "7h0m1s")],
  ])("switch at once, with no backoff, when %s", async (_, call) => {
    const made = shiftProject([call, passing]);
    // A backoff would run into the test's time limit.
    made.config.porter.providerBackoffSeconds = [600, 600, 600];
    await made.run();
    expect(made.steps().slice(2, 6)).toEqual(["port-1.quota 1 quota", "port-1 1 retry", "port-1.switch 1 switch", "port-1 2 done"]);
    expect(made.data("port-1.quota")).toMatchObject({ model: "gemini-3.6-flash", reason: expect.stringContaining("RESOURCE_EXHAUSTED") });
    expect(modelsOf(made)).toEqual(["primary", "fallback"]);
  });

  it("stay on the model after a per-minute limit", async () => {
    const made = shiftProject([quota("input tokens per minute", "59.9s"), passing]);
    await made.run();
    expect(made.steps().slice(2, 4)).toEqual(["port-1 1 retry", "port-1 2 done"]);
    expect(modelsOf(made)).toEqual(["primary", "primary"]);
  });

  it("start later attempts on the fallback, also after a restart", async () => {
    const made = shiftProject([daily, { shell: "touch ../STOP" }, passing]);
    await made.run();
    made.remove("STOP");
    await made.run();
    expect(modelsOf(made)).toEqual(["primary", "fallback", "fallback"]);
    expect(made.data("record")).toMatchObject({ verdict: "PASSED", attempts: 2 });
  });

  it("block a unit when both quotas are used up, and start the next unit on the fallback", async () => {
    const made = shiftProject([daily]);
    made.config.units.push({ id: "two", repo: "ts/ms", crate: "rust/index-rs", expectedCases: 2 });
    expect(await made.run()).toBe(0);
    expect(modelsOf(made)).toEqual(["primary", "fallback", "fallback"]);
    const records = made.ledger().filter((entry) => entry.step === "record");
    expect(records.map((entry) => [entry.unit, entry.status])).toEqual([["ms", "blocked"], ["two", "blocked"]]);
    expect(made.data("record")?.["reason"]).toContain("requests per day limit");
  });

  it("give the fallback all its calls in a short outage after the quota ran out", async () => {
    const made = shiftProject([daily, unavailable]);
    await made.run();
    expect(modelsOf(made)).toEqual(["primary", ...Array(4).fill("fallback")]);
    expect(made.data("record")?.["reason"]).toContain("503 Service Unavailable");
  });

  it("still run the guard", async () => {
    const made = shiftProject([{ ...unavailable, write: { "ts/ms/src/index.ts": "tampered" } }]);
    await made.run();
    expect(made.steps().slice(2)).toEqual(["port-1 1 parked", "record 1 parked"]);
  });
});

describe("the shift", { timeout: 60_000 }, () => {
  it("smoke-checks both models and records it", async () => {
    const made = shiftProject([passing]);
    await made.run();
    const smoke = readJsonl<{ model: string; ok: boolean }>(join(made.runsDir, NIGHT, "smoke.jsonl"));
    expect(smoke.map((line) => [line.model, line.ok])).toEqual([
      ["gemini-3.6-flash", false],
      ["gemini-3.5-flash-lite", false],
    ]);
  });

  it("goes on to the next unit when one fails, and resumes the failed one later", async () => {
    const made = shiftProject([passing]);
    const other = { id: "two", repo: "ts/ms", crate: "rust/index-rs", expectedCases: 2 };
    made.config.units.push(other);
    put(made.root, "cargo-fails");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await made.run()).toBe(1);
    expect(made.ledger().filter((entry) => entry.step === "error").map((entry) => entry.unit)).toEqual(["ms", "two"]);
    expect(made.data("error")?.["reason"]).toContain("cargo fetch failed");

    made.remove("cargo-fails");
    expect(await made.run()).toBe(0);
    expect(made.ledger().filter((entry) => entry.step === "record").map((entry) => entry.status)).toEqual(["passed", "passed"]);
    errors.mockRestore();
  });

  it("stops after the current step on STOP, and resumes where it was", async () => {
    const stopped = shiftProject([{ shell: "touch ../STOP" }, passing]);
    expect(await stopped.run()).toBe(0);
    expect(stopped.steps()).toEqual(["start 1 done", "fetch 1 done", "port-1 1 done"]);

    stopped.remove("STOP");
    expect(await stopped.run()).toBe(0);
    expect(stopped.steps().slice(3, 5)).toEqual(["verify-1 1 failed", "port-2 1 done"]);
    expect(stopped.porterCalls()).toHaveLength(2);
    expect(stopped.data("record")).toMatchObject({ verdict: "PASSED", attempts: 2 });

    const events = readJsonl<Record<string, unknown>>(join(stopped.unitDir, "omega-events.jsonl"));
    const starts = events.filter((event) => event["kind"] === "workflow.started");
    expect(starts[0]).not.toHaveProperty("skippedNodeIds");
    expect(starts[1]).toMatchObject({
      resumedFromCheckpointId: expect.any(String),
      resumedAt: ["verify-1"],
      skippedNodeIds: ["start", "fetch", "port-1"],
    });
  });

  it("resumes after kill -9 without redoing finished steps", () => {
    const made = shiftProject([{}, { killShift: true }, passing]);
    const entry = put(
      made.root,
      "run.mjs",
      `import { runShift } from ${JSON.stringify(join(import.meta.dirname, "../src/shift.ts"))};
process.exitCode = await runShift(${JSON.stringify({ root: made.root, night: NIGHT, config: made.config, env: made.env })});`,
    );
    const shift = () => spawnSync(process.execPath, [entry], { encoding: "utf8" });
    expect(shift().signal).toBe("SIGKILL");
    expect(made.steps().at(-1)).toBe("verify-1 1 failed");

    const again = shift();
    expect(again.status, again.stderr).toBe(0);
    expect(made.steps()).toEqual([
      "start 1 done",
      "fetch 1 done",
      "port-1 1 done",
      "verify-1 1 failed",
      "port-2 1 done",
      "verify-2 1 passed",
      "bench 1 done",
      "record 1 passed",
    ]);
    // Attempt 1 once, attempt 2 twice: the one in flight at the kill runs again.
    expect(made.porterCalls()).toHaveLength(3);
    const log = readFileSync(join(made.unitDir, "porter-a2.log"), "utf8");
    expect(log.match(/session porter-\S+-ms-a2, (new|resumed) ===/g)).toEqual([
      expect.stringMatching(/new ===$/),
      expect.stringMatching(/resumed ===$/),
    ]);
    expect(made.cargoCalls()).toHaveLength(2);
    expect(made.rustAnythingCalls().filter((call) => call.command === "build")).toHaveLength(2);
  });

  it("finds programs only in absolute folders of PATH", () => {
    const made = shiftProject();
    expect(findProgram("cargo", `relative:${join(made.root, "bin")}`)).toBe(join(made.root, "bin/cargo"));
    expect(() => findProgram("cargo", "bin")).toThrow(/not on PATH/);
  });
});
