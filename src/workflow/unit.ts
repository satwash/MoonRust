// One unit as an Omega workflow, checkpointed and journaled: see the graph in docs/ARCHITECTURE.md.
// The Shift Lead is not here yet, so `verify-2` leads straight to `port-3`.
import { join } from "node:path";
import { OmegaRuntime, ProviderRegistry, ToolRegistry } from "@future-agi/omega-core";
import { defineWorkflow, inputStep, tool, toolStep } from "@future-agi/omega-core/framework";
import { AgentWorkflowRunner, type AgentWorkflowRunOutput } from "@future-agi/omega-core/workflow";
import { atomicWrite, readIfExists, secretValues } from "../state/files.ts";
import { appendOmegaEvent, type ResumePoint } from "../tools/omegaLog.ts";
import type { UnitContext } from "./context.ts";
import { portStep } from "./port.ts";
import { benchStep, fetchStep, recordStep, startStep, verifyStep } from "./steps.ts";

type Run = (context: UnitContext, attempt: number) => void | Promise<void>;

const STEPS: Record<string, Run> = {
  start: startStep,
  fetch: fetchStep,
  port: portStep,
  verify: verifyStep,
  bench: benchStep,
  record: recordStep,
};

function stepIds(maxAttempts: number): string[] {
  const attempts = Array.from({ length: maxAttempts }, (_, index) => [`port-${index + 1}`, `verify-${index + 1}`]);
  return ["start", "fetch", ...attempts.flat(), "bench", "record"];
}

export function unitWorkflow(context: UnitContext) {
  const tools = new ToolRegistry();
  for (const [name, run] of Object.entries(STEPS)) {
    tools.register(
      tool({
        name,
        description: `Moonrust ${name} step`,
        inputSchema: {},
        // The step in flight at a crash runs again; every step reads the ledger first.
        annotations: { idempotent: true },
        execute: async (input) => {
          const attempt = Number((input as { attempt?: number }).attempt ?? 1);
          await run(context, attempt);
          return { attempt };
        },
      }),
    );
  }
  const steps = stepIds(context.config.porter.maxAttempts).map((id) => {
    const [name = id, attempt = "1"] = id.split("-");
    return toolStep(id, name, { arguments: { attempt: Number(attempt) } });
  });
  const workflow = defineWorkflow({ id: "moonrust-unit", name: "moonrust-unit", steps: [inputStep(), ...steps] }).workflow;
  return { workflow, tools };
}

interface Saved {
  runId: string;
  checkpoint: Parameters<AgentWorkflowRunner["resume"]>[2]["checkpoint"];
}

/**
 * Runs the unit, or resumes it from its checkpoint. `stopRequested` is asked after every step, and a
 * true answer ends the run before the next one.
 */
export async function runUnit(context: UnitContext, stopRequested: () => boolean): Promise<AgentWorkflowRunOutput> {
  // Each unit has its own journal; the runner reads this when it first needs one.
  process.env["OMEGA_TOOL_JOURNAL_DIR"] = join(context.unitDir, "journal");
  const { workflow, tools } = unitWorkflow(context);
  const checkpointFile = join(context.unitDir, "checkpoint.json");
  const drain = new AbortController();
  const text = readIfExists(checkpointFile);
  const saved = text === undefined ? undefined : (JSON.parse(text) as Saved);
  const resume: ResumePoint | undefined = saved && {
    resumedAt: saved.checkpoint.nextNodeIds,
    // Without the input node, which is not a step of the unit.
    skippedNodeIds: saved.checkpoint.completedNodeIds.filter((id) => stepIds(context.config.porter.maxAttempts).includes(id)),
  };
  const secrets = secretValues(context.env);
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools, providers: new ProviderRegistry() }),
    agents: [],
    onEvent: (event) => {
      const checkpointed = event.kind === "workflow.checkpointed";
      // Not redacted: it is resumed from, and it is not committed. Saved before the event is logged.
      if (checkpointed) {
        atomicWrite(checkpointFile, JSON.stringify({ runId: event.workflowRunId, checkpoint: event.checkpoint }));
      }
      appendOmegaEvent(context.unitDir, event, secrets, resume);
      if (checkpointed && stopRequested()) drain.abort();
    },
  });
  const input = { input: { unit: context.unit.id, night: context.night }, drain: drain.signal };
  if (saved === undefined) return runner.run(workflow, input);
  const { runId, checkpoint } = saved;
  return runner.resume(workflow, input, { runId, checkpoint });
}
