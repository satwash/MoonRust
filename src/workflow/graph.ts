// The unit's workflow as data: see the graph in docs/ARCHITECTURE.md. Used to run it and to draw it.
import { agentStep, defineWorkflow, inputStep, toolStep, workflowEdge } from "@future-agi/omega-core/framework";
import { SHIFT_LEAD_STEP, shiftLeadAgent } from "../agents/shiftLead.ts";

/** The steps in order. The Shift Lead exists only when there is a third attempt for it to decide on. */
export function stepIds(maxAttempts: number): string[] {
  const attempts = Array.from({ length: maxAttempts }, (_, index) => {
    const pair = [`port-${index + 1}`, `verify-${index + 1}`];
    return index === 1 && maxAttempts > 2 ? [...pair, SHIFT_LEAD_STEP] : pair;
  });
  return ["start", "fetch", ...attempts.flat(), "bench", "record"];
}

export function unitDefinition(maxAttempts: number) {
  const ids = stepIds(maxAttempts);
  const steps = ids.map((id) => {
    if (id === SHIFT_LEAD_STEP) return agentStep(id, shiftLeadAgent, { inputFrom: "nodes.verify-2.content.question" });
    const [name = id, attempt = "1"] = id.split("-");
    return toolStep(id, name, { arguments: { attempt: Number(attempt) } });
  });
  const chain = ["input", ...ids];
  const edges = chain.slice(1).map((target, index) => {
    const source = chain[index] as string;
    if (source === "verify-2" && target === SHIFT_LEAD_STEP) {
      const condition = { path: "output.content.failedTwice", equals: true };
      return workflowEdge(source, target, { condition, label: "both failed" });
    }
    return workflowEdge(source, target);
  });
  if (ids.includes(SHIFT_LEAD_STEP)) edges.push(workflowEdge("verify-2", "port-3", { kind: "fallback" }));
  return defineWorkflow({ id: "moonrust-unit", name: "moonrust-unit", steps: [inputStep(), ...steps], edges }).workflow;
}
