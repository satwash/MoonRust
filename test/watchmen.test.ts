// The Shift Lead, the Reporter and the call cap, with Omega's scripted model.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { functionModel, type ScriptedModel } from "@future-agi/omega-core/testing";
import { describe, expect, it } from "vitest";
import { reporterFacts, summaryProblem } from "../src/agents/reporter.ts";
import { parseDecision } from "../src/agents/shiftLead.ts";
import { liveWatchman } from "../src/agents/watchman.ts";
import { nightFacts } from "../src/report/facts.ts";
import { renderFrame } from "../src/show/watch.ts";
import { readIfExists } from "../src/state/files.ts";
import { appendLedger } from "../src/state/ledger.ts";
import { NIGHT, PORT, shiftProject, type FakeCall } from "./shiftProject.ts";

const passing: FakeCall = { write: { [PORT]: "// PASS\n" } };
const unavailable: FakeCall = {
  result: { outcome: { status: "cancelled" }, error: "HTTP 503 Service Unavailable", model_steps: 0 },
  exit: 143,
};
const retry = JSON.stringify({ decision: "retry", hint: "check negative zero", reasoning: "fewer mismatches" });
const park = JSON.stringify({ decision: "park", hint: "", reasoning: "the same group twice" });

function watchman(decision: string, summary = "The night is over."): ScriptedModel {
  return functionModel({ respond: (request) => (request.agent.id === "shift-lead" ? decision : summary) });
}

const asked = (model: ScriptedModel, agent: string) => model.requests.filter((request) => request.agent.id === agent);

type Project = ReturnType<typeof shiftProject>;
const report = (made: Project): string => readIfExists(join(made.runsDir, NIGHT, "MORNING_REPORT.md")) ?? "";

describe("Shift Lead", () => {
  it.each([
    ["first", [passing]],
    ["second", [{}, passing]],
  ])("is not called when the %s attempt passes", async (_, calls) => {
    const made = shiftProject(calls);
    const model = watchman(park);
    expect(await made.run({}, model)).toBe(0);
    expect(asked(model, "shift-lead")).toHaveLength(0);
    expect(made.data("record")).toMatchObject({ verdict: "PASSED" });
    expect(report(made)).toContain("The Shift Lead was not needed.");
    expect(report(made)).toContain("shift-lead: not run");
  });

  it("is called exactly once when both fail, and its hint goes into the port-3 task", async () => {
    const made = shiftProject();
    const model = watchman(retry);
    expect(await made.run({}, model)).toBe(0);
    const requests = asked(model, "shift-lead");
    expect(requests).toHaveLength(1);
    const sent = JSON.stringify(requests[0]?.messages);
    expect(sent).toContain("## Attempt 1");
    expect(sent).toContain("## Attempt 2");
    expect(sent).toContain("g-ms");
    expect(made.steps()).toContain("shift-lead.call 1 call");
    expect(made.data("shift-lead")).toMatchObject({ decision: "retry", source: "model", reasoning: "fewer mismatches" });
    const tasks = made.porterCalls().map((call) => call.task);
    expect(tasks.map((task) => task.includes("Hint from the Shift Lead: check negative zero"))).toEqual([false, false, true]);
  });

  it("parks the unit, so port-3 does nothing", async () => {
    const made = shiftProject();
    expect(await made.run({}, watchman(park))).toBe(0);
    expect(made.porterCalls()).toHaveLength(2);
    expect(made.steps().slice(-3)).toEqual(["shift-lead.call 1 call", "shift-lead 1 parked", "record 1 parked"]);
    expect(made.data("record")).toMatchObject({ verdict: "PARKED", attempts: 2 });
    expect(made.data("record")?.["reason"]).toBe("Shift Lead parked it: the same group twice");
    expect(report(made)).toContain("shift-lead: parked");
    expect(report(made)).toContain("port-3: not run");
  });

  it("is not called for a Porter that always returns 503, and the report shows the error", async () => {
    const made = shiftProject([unavailable]);
    const model = watchman(park);
    expect(await made.run({}, model)).toBe(0);
    expect(asked(model, "shift-lead")).toHaveLength(0);
    expect(report(made)).toMatch(/BLOCKED \(provider\)\.\*\* error evidence: provider: .*503 Service Unavailable/);
  });

  it("retries with no hint when there is no key, and the night still finishes with a report", async () => {
    const made = shiftProject();
    expect(await made.run()).toBe(0);
    expect(made.porterCalls()).toHaveLength(3);
    expect(made.data("shift-lead")).toMatchObject({ decision: "retry", hint: "", source: "default" });
    expect(made.ledger().filter((entry) => entry.status === "call")).toHaveLength(0);
    expect(report(made)).toContain("_No summary: no model: GEMINI_API_KEY is not set_");
    expect(report(made)).toContain("3 attempts without passing");
  });

  it("retries when the model fails", async () => {
    const made = shiftProject();
    const model = functionModel({ respond: () => new Error("HTTP 500") });
    expect(await made.run({}, model)).toBe(0);
    expect(made.porterCalls()).toHaveLength(3);
    expect(made.data("shift-lead")).toMatchObject({ decision: "retry", source: "default", error: "HTTP 500" });
  });

  it("reads the decision out of surrounding text, and keeps at most 60 words of hint", () => {
    const hint = Array.from({ length: 80 }, (_, index) => `w${index}`).join(" ");
    const made = parseDecision(`Sure:\n\`\`\`json\n${JSON.stringify({ decision: "retry", hint })}\n\`\`\``);
    expect(made?.hint.split(" ")).toHaveLength(60);
    expect(parseDecision("park it")).toBeUndefined();
    expect(parseDecision('{"decision":"maybe"}')).toBeUndefined();
  });
});

describe("watchman model", () => {
  it("is the live Gemini model when GEMINI_API_KEY is set, with one request per counted call", async () => {
    const seen: { url?: string; key?: string; model?: string }[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        seen.push({ url: request.url, key: request.headers.authorization, model: JSON.parse(body).model });
        response.writeHead(503).end("busy");
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const live = liveWatchman("gemini-test", { GEMINI_API_KEY: "secret-key" }, `http://127.0.0.1:${port}/v1`);
    const made = shiftProject([passing]);
    try {
      expect(await made.run({}, live)).toBe(0);
    } finally {
      server.close();
    }
    expect(seen).toEqual([{ url: "/v1/chat/completions", key: "Bearer secret-key", model: "gemini-test" }]);
    expect(liveWatchman("gemini-test", {})).toBeUndefined();
  });

  it("is not asked again for a decision that is already in the ledger", async () => {
    const made = shiftProject();
    appendLedger(made.runsDir, {
      night: NIGHT,
      unit: "ms",
      step: "shift-lead",
      attempt: 3,
      status: "done",
      data: { decision: "retry", hint: "from before the kill", reasoning: "" },
    });
    const model = watchman(park);
    await made.run({}, model);
    expect(asked(model, "shift-lead")).toHaveLength(0);
    expect(made.porterCalls().at(-1)?.task).toContain("Hint from the Shift Lead: from before the kill");
  });
});

describe("call cap", () => {
  it("stops watchman calls at maxModelCallsPerNight, across both agents", async () => {
    const made = shiftProject();
    made.config.watchmen.maxModelCallsPerNight = 1;
    const model = watchman(retry);
    expect(await made.run({}, model)).toBe(0);
    expect(model.calls).toBe(1);
    expect(asked(model, "reporter")).toHaveLength(0);
    expect(report(made)).toContain("cap on watchman model calls is reached");
    expect(report(made)).toContain("Watchman model calls: 1.");
  });
});

describe("Reporter and morning report", () => {
  it("is given the watchman count that the report shows, and times by name", async () => {
    const made = shiftProject();
    const model = watchman(retry);
    await made.run({}, model);
    // The Shift Lead's call and the Reporter's own.
    const facts = JSON.stringify(asked(model, "reporter")[0]?.messages).replaceAll("\\", "");
    expect(facts.match(/"watchmanModelCalls":\d+/g)).toEqual(['"watchmanModelCalls":2']);
    expect(facts).toContain('"timeSpentPorting":');
    expect(facts).not.toContain('"hours"');
    expect(report(made)).toContain("Watchman model calls: 2.");
    expect(report(made)).toMatch(/- Time spent porting: \d/);
  });

  it("asks once, and shows the summary, the speed and the graph", async () => {
    const made = shiftProject([passing]);
    const model = watchman(park, "1 unit passed, with 2 of 2 cases.");
    await made.run({}, model);
    await made.run({}, model);
    expect(asked(model, "reporter")).toHaveLength(1);
    const text = report(made);
    expect(text).toContain("1 unit passed, with 2 of 2 cases.");
    expect(text).toContain("| ms | PASSED | faster (2.00× to 2.00×) | 2/2 | 1 |");
    expect(text).toContain("per call, measured on the recorded cases, not in an application");
    expect(text).toContain("## Proof");
    expect(text).toContain("| ms | `format` | 2 | 20.0 | 10.0 | 2.00× |");
    expect(text).toContain("```mermaid");
    expect(text).toContain("both failed");
    expect(text).toContain("port-1: passed");
    expect(text).toContain("Tirion (model)");
    expect(text).toContain("tool, no model");
    expect(text).toContain("Watchman (model)");
  });

  it("rejects a summary with an invented number", async () => {
    const made = shiftProject([passing]);
    await made.run({}, watchman(park, "The port is 37 times faster."));
    expect(made.ledger().find((entry) => entry.step === "reporter")?.status).toBe("rejected");
    expect(report(made)).toContain("the Reporter's text was rejected");
    // Not just "37": the Proof section holds clock times.
    expect(report(made)).not.toContain("37 times");
  });

  it("rejects invented numbers in words, and long summaries", () => {
    const facts = reporterFacts(nightFacts(NIGHT, [], ["ms"]));
    expect(summaryProblem(`Night ${NIGHT}: 1 unit, ms, not finished.`, facts)).toBeUndefined();
    expect(summaryProblem("Twelve units passed.", facts)).toContain("12");
    expect(summaryProblem("word ".repeat(121), facts)).toBe("it is too long");
  });

  it("tells apart reused and re-run steps after a resume", async () => {
    const made = shiftProject([{ shell: "touch ../STOP" }, passing]);
    expect(await made.run()).toBe(0);
    expect(report(made)).toContain("_No summary: the Reporter was not asked._");
    made.remove("STOP");
    expect(await made.run()).toBe(0);
    const text = report(made);
    expect(text).toContain("| Step | resume 1 |");
    expect(text).toContain("| port-1 | reused |");
    expect(text).toContain("| verify-1 | ran again |");
    expect(text).toContain("| port-2 | ran after |");
    expect(text).toContain("| port-3 | not run |");
  });

  it("shows the watchmen's notes in the viewer", async () => {
    const made = shiftProject();
    await made.run({}, watchman(retry, "All quiet."));
    const { root, config } = made;
    const text = renderFrame({ root, config, pane: "watchmen", width: 200, height: 40 }).join("\n");
    expect(text).toContain("shift-lead ms retry: fewer mismatches");
    expect(text).toContain("reporter done: All quiet.");
    expect(text).not.toContain("watchmen notes: MISSING");
  });
});
