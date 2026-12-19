# Build 3 of 4: Shift Lead, Reporter and the morning report

Read `docs/ARCHITECTURE.md` ("Shift Lead", "Watchmen") and the existing code.

Create:

1. `src/agents/shiftLead.ts`: an Omega `agentStep` between `verify-2` and `port-3`, taken only through the conditional edge in the architecture. It gets both attempts' diff groups (or failing gate checks) and returns `park` or `retry` with a hint of at most 60 words, plus its reasoning. Log all of it. `park` makes `port-3` do nothing; the hint is added to the `port-3` task.
2. `src/agents/reporter.ts`: an `agentStep` with no tools that reads the ledger and writes a summary of at most 120 words.
3. `src/report/morning.ts`: render `runs/<night>/MORNING_REPORT.md` from the ledger: verdict or park reason, cases passed/total, attempts, speed per function from `bench`, resumes, model calls. No number may come from anywhere but the ledger.
4. In the report, three things built only from the workflow definition and the ledger: (a) the workflow graph from Omega's `workflowToMermaid` (exported by `@future-agi/omega-core`), each step marked passed, parked or blocked; (b) a tree of the night, unit → step → attempt, each labelled with who did it: `Omega step`, `Tirion (model)`, `Watchman (model)`, `Watchdog` or `tool, no model`; (c) a restart table: after a resume, which steps were reused and which ran again.
5. A shared model-call counter that hard-stops watchman calls at `watchmen.maxModelCallsPerNight`.

Both agents use `watchmen.model`. A unit that is `BLOCKED (provider)` never reaches the Shift Lead, and the report shows it with its error evidence.

Use Omega's scripted model from `@future-agi/omega-core/testing` in tests; a live model is chosen by env var. With no key, the night must still finish and the report must still render.

Done when typecheck and tests pass, including: the Shift Lead is **not** called when the first or second attempt passes; it is called exactly once when both fail; it is **not** called for a fake Porter that always returns 503; a summary with an invented number is rejected.

Since this prompt was written, live logs, the viewer (`src/show/`), screenshots, `npm run plug` and quota handling were built: keep them working, and show the watchmen's notes where the viewer now prints MISSING. Keep the session lean: read only what you need and end with at most 10 lines. The tests that call `/bin/ps` fail inside your sandbox; that is known.
