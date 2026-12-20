// Once a night: facts → the Reporter (the only model call) → MORNING_REPORT.md. It is run afresh each
// time, with no tool journal or checkpoint: every step reads the ledger, which keeps the one summary.
import { OmegaRuntime, ProviderRegistry, ToolRegistry } from "@future-agi/omega-core";
import { agentStep, defineWorkflow, inputStep, tool, toolStep } from "@future-agi/omega-core/framework";
import { AgentWorkflowRunner } from "@future-agi/omega-core/workflow";
import { REPORTER_STEP, reporterAgent, reporterFacts, reporterModel } from "../agents/reporter.ts";
import type { Watchmen } from "../agents/watchman.ts";
import { reportFacts, writeMorningReport, type ReportSource } from "../report/morning.ts";

export async function runReport(source: ReportSource, watchmen: Watchmen): Promise<void> {
  const facts = reporterFacts(reportFacts(source));
  const tools = new ToolRegistry();
  const register = (name: string, run: () => Record<string, string>): void => {
    tools.register(
      tool({
        name,
        description: `Moonrust report: ${name}`,
        inputSchema: {},
        annotations: { idempotent: true },
        execute: async () => run(),
      }),
    );
  };
  register("facts", () => ({ question: JSON.stringify(facts) }));
  register("report", () => {
    writeMorningReport(source);
    return {};
  });
  const providers = new ProviderRegistry();
  providers.register(reporterModel(watchmen, facts));
  const steps = [
    inputStep(),
    toolStep("facts", "facts"),
    agentStep(REPORTER_STEP, reporterAgent, { inputFrom: "nodes.facts.content.question" }),
    toolStep("report", "report"),
  ];
  const { workflow } = defineWorkflow({ id: "moonrust-report", name: "moonrust-report", steps });
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools, providers }),
    agents: [reporterAgent],
    journal: false,
  });
  const result = await runner.run(workflow, { input: { night: source.night } });
  if (result.status === "failed") throw new Error(`report: ${result.statusReason ?? "the workflow failed"}`);
}
