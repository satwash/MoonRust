# Architecture: deterministic spine, watchman agents

The design contract. The build prompts in `prompts/build/` refer to it. The first slice is `vercel/ms`.

```text
watchdog (rules, no model): supervises the shift process
  └─ shift: for each unit in moonrust.config.json, one checkpointed, journaled Omega workflow

       start → fetch → port-1 → verify-1 → port-2 → verify-2 ─┬──────────────→ port-3 → verify-3 → bench → record
                       │                                      └→ shift-lead ─┘
                       │                                        (only if verify-1 and verify-2 both failed)
                       └ Tirion CLI subagent: the only model doing real work

  then, once per night: report (Reporter agentStep, only call)
```

## Rules

- Every rust-anything, cargo, git, `gh` and SonarQube call is a plain `toolStep`. No model calls in them.
- Omega owns the loop. Do not use `rust-anything go`.
- One step per superstep. Attempts are unrolled; a `port-n` does nothing when the unit already passed or was parked.
- `fetch` = `cargo fetch` for the crate, so later builds need no network.
- `verify-n` = the build-config check (Guards), `rust-anything refresh` (the bindings are regenerated from `port.rs`, never trusted), `rust-anything build`, then `diff --json`, then `gate --json` only if the diff is clean. After 3 attempts the unit is **parked** with the reason. Gate failures share that budget. Provider errors are not attempts (below).
- Under 30 watchman model calls per night, enforced by a counter in the ledger.

## Provider errors

HTTP 503, 429 or any 5xx, a model request that times out, and an empty response are **not attempt failures**.

- `port-n` retries the same attempt (same session id, full task) after `providerBackoffSeconds` (30, 60, 120).
- Then it does the same on `porter-fallback`, switched with `--build-base-model <porter.fallbackModel>` (`--config-set` does not change the model of a resumed session).
- Tirion retries 503 and 429 by itself, fast and for as long as it may. So the Porter watches stderr and **stops Tirion after 5 `provider retry` lines with no `tool:` line between them**; that counts as one provider error.
- Recognise a provider error from: that stop; `error` in the result naming the provider's refusal (`cancelled` or `failed`); or `incomplete` with `recovery_exhausted` and no tool calls (empty reply).
- Every retry and the model switch get their own ledger line.
- **A used-up quota is not retried**: an error that names a per-day limit, or a retry delay longer than `watchdog.nightBudgetSeconds`, writes a `port-n.quota` line and goes to the fallback at once, with no backoff. Later attempts, units and a restarted shift of that night read it and start on the fallback. The same on the fallback ends the unit `BLOCKED (provider)`.
- If every call fails, the unit's verdict is **`BLOCKED (provider)`** with the error text as evidence. No Shift Lead, no more model calls for that unit. The night goes on with CPU-only steps (bench on passed units; fuzz once it exists). Units not yet started still try: the provider may be back.
- No `tool:` line `porter.firstReplySeconds` (180) after the start also counts: the Porter stops Tirion.
- A run that reaches `--timeout` or `--max-model-requests` after the model had been answering is an ordinary attempt.
- The guard also runs after a failed call, since Tirion may have edited files before the error.

At the start of each run the shift sends a one-line prompt to each Gemini model (the two in `porter`; a direct API call, 60 s limit) and appends `{ts, model, ok, httpStatus, seconds}` to `runs/<night>/smoke.jsonl`. It only records: a failure does not stop the night.

## Shift Lead

A conditional `agentStep` between `verify-2` and `port-3`. It compares the two attempts' diff groups (or failing gate checks):

- **Stuck** (the same groups): park now.
- **Converging**: retry, with a short hint that goes into the `port-3` task.

Its decision and reasoning are written to the ledger. With no model available, retry.

The condition is an edge: `verify-2 → shift-lead` with `{ path: "output.content.failedTwice", equals: true }`, `verify-2 → port-3` with `kind: "fallback"`, and `shift-lead → port-3`. A condition path starts at `output`.

## Verified behaviour the code must follow

Evidence: `docs/evidence/`.

**Omega (`@future-agi/omega-core` 1.5.0, Node 24)**

- Imports: `AgentWorkflowRunner` from `./workflow`; `defineWorkflow`, `toolStep`, `tool`, `agentStep` from `./framework`; `CommandSubagentRunner` from `./subagents`.
- Conditional and fallback edges work as above. A tool step's output is `{ ok, content, ... }`.
- The step in flight at a crash runs again after `resume`.
- The durable tool journal is enabled with `OMEGA_TOOL_JOURNAL_DIR`. Setting a new value before each unit's run gives each unit its own journal. `fileWorkflowToolJournal` is in the types but **not exported**.
- With the journal on, a tool killed mid-call makes `resume` **fail** unless it has `annotations: { idempotent: true }`. Annotate every tool, and make every tool really idempotent.
- With the journal on, a tool that finished before its checkpoint was saved is replayed, not called again.
- Save the checkpoint on `workflow.checkpointed` with write-to-temp + rename; resume with `{ checkpoint, runId: saved.runId }`.

**Tirion 0.5.0**

- The Porter runs `tirion --prompt - --session-id <id> --resume-existing --format result-json --timeout <s> --max-model-requests <n>`, task on stdin. Output is one JSON object (`outcome`, `session_id`, `final_text`, `usage`). Not `jsonl`.
- Build sessions use `--prompt @prompts/build/<file>.md` (path relative to the workspace).
- The same session id resumes the same session. No process or lock is left after `kill -9` of Tirion.
- Killed before the first model reply: nothing is saved. Killed after a tool call: the prompt, call, result and file edits are kept. So **always send the full task**.
- `[tools] hide_from_agent = ["websearch", "webfetch"]` removes the web tools.
- User settings are read from `TIRION_HOME/config/user-settings.toml`.
- The workspace is the **git repo root**, and Tirion loads that repo's `CLAUDE.md`.
- Its sandbox blocks network but allows writing to `CARGO_HOME`, so `rust-anything build` and `diff` work inside it after `fetch`. A plain command is denied writes elsewhere outside the workspace.
- **The sandbox alone is not a boundary.** Headless, the model is granted on request: running outside the sandbox, extra write paths, and `write_file`/`apply_patch` outside the workspace (`docs/evidence/2026-12-19-sandbox-escape.md`). A `PreToolUse` hook passed with `--hooks-config` blocks them, but **only with exit 2**: exit 1 is ignored.
- Its shell keeps the `PATH` order it was given, after one folder of Tirion's own (also in a `bash -lc` shell).

## Step contract

| Step | Effect | Idempotent because |
| --- | --- | --- |
| `start` | open the unit's state | keyed ledger append |
| `fetch` | `cargo fetch` | only fills the cargo cache |
| `port-n` | snapshot, run Tirion, run the guard | skips if passed or parked; stops its own leftover Tirion first; snapshot written only if absent; same session id |
| `verify-n` | build-config check, refresh, build, diff, gate | refresh regenerates the same bindings from the same `port.rs`; otherwise only build outputs and rust-anything's evidence |
| `shift-lead` | one model call | decision recorded once per unit; a recorded decision is reused |
| `bench` | `bench --json`, only for a passing unit | overwrites its own result |
| `record` | final verdict line | keyed ledger append |
| `report` | write `MORNING_REPORT.md` | rewritten from the ledger |

## Night, state and resume

- **Night id**: the start date, `YYYY-MM-DD`, with `-2`, `-3` for further runs that day. A restart resumes the newest night that has no finished marker, even after midnight.
- **Session id**: `porter-<night id>-<unit>-a<n>`.
- `runs/<night>/ledger.jsonl`: `{ts, night, unit, step, attempt, try, status, data}`, one line per finished step, retry or model switch. `try` is 1 unless a call is repeated after a provider error. A repeated `(night, unit, step, attempt, try)` is not appended.
- `runs/<night>/heartbeat.jsonl`: every 5 minutes, `{ts, pid, unit, step, elapsedSeconds}`.
- `runs/<night>/<unit>/{checkpoint.json, journal/}`. Not committed. The ledger, heartbeat, smoke log and report are. The report's workflow keeps no checkpoint or journal: it is run afresh, and the ledger keeps the one summary (unit `_report`).
- A run resumed from a checkpoint writes a `resume` line (`resumedAt`, `reused`), for the report's restart table. Each watchman model call writes a `<step>.call` line first; the cap counts those lines.
- The repo is public: everything written under `runs/` uses relative paths, with the home folder replaced by `~`.
- `STOP` in the repo root: finish the current step, then stop cleanly.

## Orphans

`kill -9` of a parent can leave its child running. Before starting one:

- the watchdog stops the shift recorded in `runs/<night>/shift.pid`, and that shift's Porter;
- `port-n` stops the Porter recorded in `runs/<night>/<unit>/porter.pid`.

Kill a recorded PID only if its command line carries this night id or session id.

## Guards (deterministic)

- rust-anything commands and flags come from the allow and forbid lists in `moonrust.config.json`.
- The verify and bench steps run the real `rust-anything` by absolute path, never the Porter's wrapper.
- The Porter may change a signature in `port.rs` and then run `rust-anything refresh <crate>`; it never edits the bindings itself. In a napi crate `refresh` rewrites `src/lib.rs`, `src/js.rs`, `src/wire.rs` and `index.cjs` (checked with 6.1.0 on the `ms` crate; it keeps hand edits in `Cargo.toml`). The guard lets these four change, and `verify-n` regenerates them before anything is built or run. Other crate kinds are not checked: their files would be violations.
- Apart from those four, the Porter may change only `src/port.rs`, `src/port/**`, `Cargo.lock`, and the `[dependencies]` table of `Cargo.toml`, where no `path`, `git` or `registry` source may appear that was not in the snapshot (such a crate's `build.rs` would run during verify, outside the Porter's sandbox). Build outputs (`target/`, `*.node`, `.rust-anything/`) and each repo's `rust/audit.jsonl` (`gate` appends to it) are ignored, as is `.DS_Store` outside a crate's `src/`. Every other file in the **whole targets repo**, other units included (skip `node_modules/`), is compared with a snapshot taken before `port-n` first starts Tirion (`runs/<night>/<unit>/baseline-<n>.json`). A rerun after a kill reuses that snapshot, so an edit made before the kill is still caught.
- The snapshot also holds these files of the unit's crate, although most of them live in the ignored `.rust-anything/`. Changing, creating or deleting one is a violation:

  | File | rust-anything 6.1.0 keeps there |
  | --- | --- |
  | `known-diffs.jsonl` | accepted differences |
  | `known-failures.txt` | accepted known failures |
  | `.rust-anything/tests.json` | what the last passing gate saw, including the reviewed diffs and failures; later gates compare against it |
  | `.rust-anything/last-gate.json` | the last gate result; without it a deleted `tests.json` looks like a fresh clone |

  A passing `gate` rewrites the last two. That happens in `verify-n`, after the comparison, and each `port-n` takes its own snapshot.
- **Verify is isolated**: `fetch`, `verify-n` and `bench` run with their own `CARGO_HOME` (`.verify-home/cargo`) and `CARGO_TARGET_DIR` (`.verify-home/target/<unit>`), outside the targets repo, which the Porter cannot write. `fetch` fills both cargo homes: the Porter's and verify's.
- **Build config** (checked before each `verify-n`; a hit parks the unit): no `.cargo/config*` or `rust-toolchain*` in any folder from the crate up to the targets repo root, and `$CARGO_HOME/config*` unchanged since the `port-n` snapshot (appearing counts). Folders above the targets repo are not checked: the hook and the sandbox keep the Porter from writing there.
- **Porter hook** (the boundary for the Porter's tools): the Porter runs with `--hooks-config` naming a `PreToolUse` hook, matcher `*`, that code writes to `.porter-home/` before each run. It exits 2, and logs the refusal, for: a `Bash` call with `sandbox_permissions` other than `use_default`, or with `sandbox_write_paths`; `Write` or `Edit` on anything but `src/port.rs`, `src/port/**`, `Cargo.toml` and `Cargo.lock` of this unit's crate (resolved paths); `read_slice` (also named `Read`), `Grep` or `Glob` outside the targets repo; any other tool name; and **any error of its own**. Its command ends `|| exit 2`. If a run made tool calls but the hook logged none, the unit is parked.
- Second layer: the Porter runs with `--access auto --no-subagents`, and its settings let Auto's reviewer approve nothing.
- **Porter wrapper**: before each `port-n`, code writes `.porter-home/bin/rust-anything` for that unit and puts that folder first on the Porter's `PATH`. It passes only `build <crate>`, `refresh <crate>` and `diff <crate> --json`, for this unit's crate, to the real binary. Anything else exits 1 and is appended to `<crate>/.rust-anything/porter-refused.log`; `port-n` moves those lines into the ledger. It stops mistakes, not a determined agent (the real binary can still be called by path): the guard and `verify-n` are the protection.
- `allow(` or `#[expect(` anywhere in `port.rs` or `src/port/**` is a violation. (The generated bindings contain `allow(` and are not checked.)
- A violation parks the unit.
- The Porter runs with `inheritEnv: false` and exactly `HOME`, `PATH`, `TIRION_HOME`, `GEMINI_API_KEY`, `CARGO_HOME`, `RUSTUP_HOME`. `TIRION_HOME` is `.porter-home/`; `config/porter-tirion-settings.toml` is copied to `.porter-home/config/user-settings.toml`. `PATH` starts with `.porter-home/bin`.

## Watchmen

- **Watchdog** (no model): starts the shift, restarts it after a crash (at most 3 times), writes the heartbeat, stops a step with no new ledger line for `stuckStepSeconds`, enforces the night budget and `STOP`.
- **Shift Lead**: above.
- Shift Lead and Reporter use `watchmen.model` (`gemini-3.5-flash-lite`).
- **Reporter** (`agentStep`): once, no tools, reads the ledger. Code renders every number; the Reporter writes a short summary. A number in its text that is not in the ledger rejects the summary. The report renders without it.

## SonarQube step (build 6, after build 4; not designed yet)

Owner approved 2026-12-19: the night workflow reads SonarQube findings for the ports, hands each back to Tirion, and merges nothing until the quality gate passes.

## Later (Sunday)

The Sonar → Tirion fix loop on ports and colorsys.

## Filling the night (build 3c)

A night must not end when the first pass ends. Until `night start + nightBudgetSeconds - fill.reportReserveSeconds`, the shift (`src/workflow/fill.ts`) fuzzes passed ports, hands mismatches back to the Porter, benchmarks again and retries units blocked by the provider. No padding: with nothing to do it ends. Contract: `prompts/build/03c-fill-the-night.md`.

- Each thing it does is a one-step Omega workflow with no journal or checkpoint: the next step is read from the ledger.
- `fuzz` lines: one `fuzzing` line before a batch (its first seed), one result line after it. `cases.jsonl` and `recorded-from.json` are copied to `<unit>/fuzz-saved/` first and put back if there is no result line; the batch is then replayed from the same first seed. A batch whose `fuzz` fails is put back too, and that unit is not fuzzed again that night.
- A `reopen` line starts new attempts (numbered on from the last): after a mismatch, `porter.maxAttempts` of them; after a provider block, what was left. `record` is written again when they end, and the last one counts. A mismatch with no verdict after it shows as PARKED in the report.
- A fix attempt's Tirion `--timeout` is cut to the time left before the deadline.
- The expected case count is `expectedCases` plus the `kept` of **this night's** ledger. A later night does not see it: after a night that kept cases, raise `expectedCases` (the report says by how much).

## Pull-the-plug (build 3b, not built)

Owner, 2026-12-19: pulled only while the Porter is porting, by day, as its own recorded test. The real night is left untouched.
