# Build 2 of 4: the unit workflow and the Porter

Read `docs/ARCHITECTURE.md`, `prompts/porter.md` and the code from build 1. Check Omega's installed types in `node_modules/@future-agi/omega-core/dist` before using an API.

Create:

1. `src/tools/porter.ts`: render `prompts/porter.md`, run Tirion with the task on stdin through Omega's `CommandSubagentRunner` with a `LocalSandbox({ inheritEnv: false })`. Session id, orphan rule, private `TIRION_HOME` and flags as in the architecture. Record exit code, outcome, model requests and seconds in the ledger. The Porter command must be replaceable by env var `MOONRUST_PORTER_CMD`, so tests run without a model.
2. `src/workflow/unit.ts`: the linear graph `ledger → port-1 → verify-1 → port-2 → verify-2 → port-3 → verify-3 → bench → report`, every tool annotated `idempotent: true`.
3. `src/shift.ts`: set `OMEGA_TOOL_JOURNAL_DIR` to `runs/<date>/journal`, save checkpoints atomically, resume from the saved checkpoint if one exists for tonight, else start.
4. The failure evidence for the next attempt: from `diff --json` send only the totals and `groups` (cap 8,000 characters); from `gate --json` only the failing checks and their fix hints.

Tests use a fake Porter script: one that changes nothing (unit ends parked after 3 attempts), and one that edits a protected file (unit parked by the guard).

Done when typecheck and tests pass, and `MOONRUST_PORTER_CMD=<fake> node src/watchdog.ts` on the real `vercel/ms` unit ends "parked" with a reason in the ledger. Show that ledger.
