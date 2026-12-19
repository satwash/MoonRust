// runs/<night>/<unit>/omega-events.jsonl: one line for every event the workflow runner emits.
import { join } from "node:path";
import type { AgentWorkflowStreamEvent } from "@future-agi/omega-core/workflow";
import { appendJsonl, redactKeys } from "../state/files.ts";

export function omegaLogPath(unitDir: string): string {
  return join(unitDir, "omega-events.jsonl");
}

/** Where a resumed run picks up. Omega emits no event for the steps it skips. */
export interface ResumePoint {
  resumedAt: readonly string[];
  skippedNodeIds: readonly string[];
}

/**
 * Appends one event under its Omega name. Inputs, outputs and checkpoint state are left out. `resume`
 * is added to the `workflow.started` line of a resumed run.
 */
export function appendOmegaEvent(unitDir: string, event: AgentWorkflowStreamEvent, secrets: string[], resume?: ResumePoint): void {
  const { checkpoint, step } = event;
  const line = {
    ts: event.timestamp,
    kind: event.kind,
    workflowRunId: event.workflowRunId,
    superstep: event.superstep,
    nodeId: event.nodeId,
    attempt: event.attempt,
    status: step?.status,
    error: (event.error ?? step?.error)?.slice(0, 1000),
    currentNodeIds: event.currentNodeIds,
    nextNodeIds: event.nextNodeIds,
    resumedFromCheckpointId: event.metadata?.["resumedFromCheckpointId"],
    checkpoint: checkpoint && {
      id: checkpoint.id,
      phase: checkpoint.phase,
      completedNodeIds: checkpoint.completedNodeIds,
      nextNodeIds: checkpoint.nextNodeIds,
    },
    ...(event.kind === "workflow.started" ? resume : undefined),
  };
  appendJsonl(omegaLogPath(unitDir), JSON.parse(redactKeys(JSON.stringify(line), secrets)));
}
