# Build 3 of 4: Shift Lead, Reporter and the morning report

Read `docs/ARCHITECTURE.md` ("Watchmen") and the existing code.

Create:

1. `src/agents/shiftLead.ts`: an Omega `agentStep` called only on the listed events, returning `retry | park | stop` plus reasoning, logged to the ledger.
2. `src/agents/reporter.ts`: an `agentStep` with no tools that reads the ledger and writes a summary of at most 120 words.
3. `src/report/morning.ts`: render `runs/<date>/MORNING_REPORT.md` from the ledger: verdict or park reason, cases passed/total, attempts, speed per function from `bench`, resumes, model calls. No number may come from anywhere but the ledger.
4. A shared model-call counter that hard-stops watchman calls at `watchmen.maxModelCallsPerNight`.

Use Omega's scripted model from `@future-agi/omega-core/testing` in tests; a live model is chosen by env var. With no key, the night must still finish and the report must still render.

Done when typecheck and tests pass, including: a summary with an invented number is rejected.
