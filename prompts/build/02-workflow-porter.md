# Build 2 of 4: the unit workflow and the Porter

Read `docs/ARCHITECTURE.md`, `prompts/porter.md` and the code from build 1. Check Omega's installed types in `node_modules/@future-agi/omega-core/dist` before using an API.

Create:

1. `src/tools/porter.ts`: render `prompts/porter.md` and run Tirion with the task on stdin through Omega's `CommandSubagentRunner` with `LocalSandbox({ inheritEnv: false })`. Session id, env list, private `TIRION_HOME`, flags and orphan rule as in the architecture; run it with `-C <targets repo>`. Before each run, write the wrapper from build 1 to `.porter-home/bin/rust-anything` and put that folder first on the Porter's `PATH`; after it, move the refused-command log into the ledger. Verify steps call the real binary by absolute path, and run the build-config check first. Record exit code, outcome, model requests and seconds in the ledger. The env var `MOONRUST_PORTER_CMD` replaces the Tirion command, so tests run without a model.
2. `src/tools/cargo.ts`: the `fetch` step.
3. `src/workflow/unit.ts`: the graph in the architecture, without the Shift Lead (build 3 adds it, so leave `verify-2 → port-3`). Every tool annotated `idempotent: true`.
4. `src/shift.ts`: loop over the units in the config. Before each unit, set `OMEGA_TOOL_JOURNAL_DIR` to `runs/<night>/<unit>/journal`. Save that unit's checkpoint atomically and resume from it if present.
5. Failure evidence for the next attempt: from `diff --json` only the totals and `groups` (cap 8,000 characters); from `gate --json` only the failing checks and their fix hints.

6. Provider errors, exactly as "Provider errors" in the architecture: tell them apart from a failed attempt using Tirion's `result-json` (see "Verified behaviour"), back off, switch model with `--build-base-model`, log every retry and switch. Stop Tirion yourself after 5 provider-retry lines on stderr; if `CommandSubagentRunner` cannot stream stderr, start Tirion with `node:child_process` under the same env rules and say so. The evidence file's appendix shows the real output shapes. End the unit `BLOCKED (provider)` when all calls fail. Also remove `fallbackConfigSet` from the config and its loader.
7. `src/tools/smoke.ts`: the one-line model check at the start of each run, using `fetch` and `GEMINI_API_KEY`; never log the key.
8. `src/tools/porterHook.ts`: the "Porter hook" in the architecture, a script Node can run that reads the hook payload on stdin. Write it and its `--hooks-config` file before each run, and run the Porter with `--access auto --no-subagents`. Read `docs/evidence/2026-12-19-sandbox-escape.md` first. Test the script for real: each refused case exits 2, each allowed case exits 0, and broken input, a missing argument or a crash also exit 2. Include `..` paths and symlinks that leave the crate.
9. Update the guard from build 1 to the architecture: compare the whole targets repo (not only the unit's repo), and reject a `path`, `git` or `registry` dependency that was not in the snapshot, in any dependency table form (`[dependencies]`, `[dependencies.x]`, inline). Add tests for each, including an edit in another unit and in the targets repo root.
10. Isolated verify, as in the architecture: `fetch` fills the Porter's cargo home and `.verify-home/cargo`; `verify-n` and `bench` run with `CARGO_HOME` and `CARGO_TARGET_DIR` under `.verify-home/`. Test that the fake `rust-anything` and `cargo` receive them.

Provider-error tests (backoff set to 0): a fake Porter that returns 503 twice and then succeeds leaves the attempt count at 1, with both retries in the ledger; one that always returns 503 ends `BLOCKED (provider)` after switching to the fallback, runs no `verify`, and does not count an attempt. Also cover 429, a model timeout and an empty response. The smoke check is tested against a fake HTTP server.

Tests use a fake Porter script and a fake `rust-anything`: one Porter changes nothing (parked after 3 attempts), one edits a protected file and one adds `#[allow(...)]` (both parked by the guard), one writes `.cargo/config.toml` in the crate (parked before `verify-1` builds).

Done when typecheck and tests pass. Your shell cannot leave its sandbox: no network, no `/bin/ps`, no writes outside this repo. So some process tests fail for you (do not change or skip them for that), and you do not run the real `vercel/ms` unit: it is run after you, as `MOONRUST_PORTER_CMD=<fake> node src/watchdog.ts`, and must end "parked" with a reason in the ledger. Leave the fake Porter you use for that in `test/fake-porter.mjs` and say how to run it.
