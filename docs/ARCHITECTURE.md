# Architecture: deterministic spine, watchman agents

The design contract for the thin slice on `vercel/ms`. The build prompts in `prompts/build/` refer to it.

```text
watchdog (rules, no model): supervises the shift process
  └─ shift (Omega workflow, checkpointed, journaled)
       ledger → port-1 → verify-1 → port-2 → verify-2 → port-3 → verify-3 → bench → report
                  │ Tirion CLI subagent: the only model doing real work
       Shift Lead agentStep: only on events     Reporter agentStep: once, at the end
```

## Rules

- Every rust-anything, git, `gh` and SonarQube call is a plain `toolStep`. No model calls in them.
- Omega owns the loop. Do not use `rust-anything go`.
- One step per superstep (a strictly linear graph). Attempts are unrolled; a later `port-n` does nothing when an earlier verify passed.
- `verify-n` = `rust-anything build`, then `diff --json`, then `gate --json` only if the diff is clean. A failure is evidence for the next attempt. After 3 attempts the unit is **parked** with the reason. (Gate failures share the 3-attempt budget.)
- Under 30 watchman model calls per night, enforced by a counter in the ledger.

## Verified behaviour the code must follow

Evidence: `docs/evidence/`.

**Omega (`@future-agi/omega-core` 1.5.0, Node 24)**

- Imports: `AgentWorkflowRunner` from `./workflow`; `defineWorkflow`, `toolStep`, `tool`, `agentStep` from `./framework`; `CommandSubagentRunner` from `./subagents`.
- The step in flight at a crash runs again after `resume`.
- The durable tool journal is enabled with the env var `OMEGA_TOOL_JOURNAL_DIR`. `fileWorkflowToolJournal` appears in the types but is **not exported**.
- With the journal on, a tool killed mid-call makes `resume` **fail** ("external effect is indeterminate") unless the tool has `annotations: { idempotent: true }`. So: annotate every tool, and make every tool really idempotent.
- With the journal on, a tool that finished before the checkpoint was saved is replayed, not called again.
- Save the checkpoint on `workflow.checkpointed` with write-to-temp + rename; resume with `{ checkpoint, runId: saved.runId }`.

**Tirion 0.5.0**

- Headless: task on stdin with `--prompt -`, `--session-id <id> --resume-existing`, `--format result-json`, `--timeout`, `--max-model-requests`.
- The same id maps to the same session. No process or lock is left after `kill -9` of Tirion.
- Killed before the first model reply: nothing is saved. Killed after a tool call: the prompt, call, result and file edits are kept. So **always send the full task**, and tell Tirion the files may be partly written.
- `[tools] hide_from_agent = ["websearch", "webfetch"]` removes the web tools. Headless runs also refuse network without `--allow-network`.
- The workspace is the **git repo root**, not the current folder, and Tirion loads that repo's `CLAUDE.md`.

## Step contract

| Step | Effect | Idempotent because |
| --- | --- | --- |
| `ledger` | open `runs/<date>/`, record unit start | keyed append: same `(night, unit, step, attempt)` is written once |
| `port-n` | run Tirion on `port.rs` | skips if the unit passed; kills its own leftover Tirion first; same session id |
| `verify-n` | build, diff, gate | read-only apart from rust-anything's own evidence files |
| `bench` | `bench --json` | overwrites its own result |
| `report` | write `MORNING_REPORT.md` | rewritten from the ledger |

Session id: `porter-<night date>-<unit>-a<n>`. The date keeps a new night from resuming an old session.

**Orphan rule:** `kill -9` of the shift can leave Tirion running. `port-n` records the child's PID in `runs/<date>/porter.pid`; before starting it kills that PID if its command line carries this session id. Only then may it start.

## Files

- `runs/<date>/ledger.jsonl`: `{ts, night, unit, step, attempt, status, data}`, one line per finished step.
- `runs/<date>/heartbeat.jsonl`: every 5 minutes, `{ts, pid, step, elapsedSeconds}`.
- `runs/<date>/checkpoint.json`, `runs/<date>/journal/`, `runs/<date>/MORNING_REPORT.md`.
- `STOP` in the repo root: finish the current step, then stop cleanly.

## Guards (deterministic)

- rust-anything commands and flags come from the allow and forbid lists in `moonrust.config.json`.
- After each `port-n`, only `rust/<crate>/src/port.rs`, `src/port/**` and `Cargo.toml` may have changed. Recordings and originals are hashed before and checked after. A violation parks the unit.
- The Porter runs with `inheritEnv: false` and only the env vars it needs, with its own `TIRION_HOME` built from `config/porter-tirion-settings.toml`.

## Watchmen

- **Watchdog** (no model): starts the shift, restarts it after a crash (at most 3 times), writes the heartbeat, stops a step over `stuckStepSeconds`, enforces the night budget and the `STOP` file.
- **Shift Lead** (`agentStep`): only when a unit has failed twice or on an anomaly. Returns `retry`, `park` or `stop` with its reasoning, which is logged. If no model is available, the default is `retry` within the attempt limit, then `park`.
- **Reporter** (`agentStep`): once, no tools, reads the ledger. Code renders every number; the Reporter writes a short summary. A number in its text that is not in the ledger rejects the summary. The report renders without it.
