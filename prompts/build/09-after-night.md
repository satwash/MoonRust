# 09: fixes from the first full night

Small session. Read only the files you need. Evidence: `docs/evidence/2026-12-20-final-run/` (do not edit it). No new npm dependencies.

1. **SonarQube `typescript:S8786`, `src/preflight.ts`, `settings`.** The `displaysleep` regular expression can backtrack super-linearly (`^\s*` crosses lines with the `m` flag). Fix it without changing what it matches in real `pmset -g` output. Keep or add a test.

2. **The Reporter's summary stated something false** (`src/report/facts.ts`, `src/agents/reporter.ts`, `src/report/morning.ts`). It wrote "porting functions to Rust took 6.74 hours": 6.74 h was the whole night, the port took seconds, the rest was fuzzing. It also wrote "watchman model calls were 0" while the "Model calls" section of the same report says 1 (the Reporter's own call).
   - Give the Reporter facts whose names cannot be confused: night length, time spent porting and time spent fuzzing are separate values, each from the ledger. A value missing from the ledger is left out, never guessed.
   - The watchman count in the summary and in "Model calls" must be the same number with the same meaning.

3. **Proof under-reports what broke the night** (`src/proof.ts`). It showed only the last keyboard/mouse input (05:50) although the heartbeats also record input at 00:45, 00:50, 00:55 and 00:57, and only the first battery sample (not until when).
   - The input line lists every distinct input time seen after the start grace period (first 5, then "and N more"), and says the times are sampled from heartbeats. The headline says when it was first touched.
   - The power line gives each battery span seen in the heartbeats: from, and until the next AC sample or the end.
   - Pass and fail rules stay as they are. Add tests with the shape of this night.

When done: `npm run typecheck` and `npm test`. Say which tests fail and why, if any.
