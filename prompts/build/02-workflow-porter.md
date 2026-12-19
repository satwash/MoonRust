# Build 2 of 4: the unit workflow and the Porter

Read `docs/ARCHITECTURE.md`, `prompts/porter.md` and the code from build 1. Check Omega's installed types in `node_modules/@future-agi/omega-core/dist` before using an API.

Create:

1. `src/tools/porter.ts`: render `prompts/porter.md` and run Tirion with the task on stdin through Omega's `CommandSubagentRunner` with `LocalSandbox({ inheritEnv: false })`. Session id, env list, private `TIRION_HOME`, flags and orphan rule as in the architecture; run it with `-C <targets repo>`. Before each run, write the wrapper from build 1 to `.porter-home/bin/rust-anything` and put that folder first on the Porter's `PATH`; after it, move the refused-command log into the ledger. Verify steps call the real binary by absolute path, and run the build-config check first. Record exit code, outcome, model requests and seconds in the ledger. The env var `MOONRUST_PORTER_CMD` replaces the Tirion command, so tests run without a model.
2. `src/tools/cargo.ts`: the `fetch` step.
3. `src/workflow/unit.ts`: the graph in the architecture, without the Shift Lead (build 3 adds it, so leave `verify-2 → port-3`). Every tool annotated `idempotent: true`.
4. `src/shift.ts`: loop over the units in the config. Before each unit, set `OMEGA_TOOL_JOURNAL_DIR` to `runs/<night>/<unit>/journal`. Save that unit's checkpoint atomically and resume from it if present.
5. Failure evidence for the next attempt: from `diff --json` only the totals and `groups` (cap 8,000 characters); from `gate --json` only the failing checks and their fix hints.

Tests use a fake Porter script and a fake `rust-anything`: one Porter changes nothing (parked after 3 attempts), one edits a protected file and one adds `#[allow(...)]` (both parked by the guard), one writes `.cargo/config.toml` in the crate (parked before `verify-1` builds).

Done when typecheck and tests pass, and `MOONRUST_PORTER_CMD=<fake> node src/watchdog.ts` on the real `vercel/ms` unit ends "parked" with a reason in the ledger. Show that ledger, then restore anything the fake Porter changed.
