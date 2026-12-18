# Build 1 of 4: state, guards and watchdog

You are building Moonrust, an overnight Rust viability lab. Read `docs/ARCHITECTURE.md` and `moonrust.config.json` first and follow them exactly. `CLAUDE.md` is context only; its "Claude writes no product code" rule is why **you** are writing this.

Write TypeScript that runs directly on Node 24 (type stripping: no enums, no parameter properties, `.ts` import extensions). Dependencies are already installed; do not add any without saying why. Never install from the `@omega` npm scope.

Create:

1. `src/config.ts`: load and validate `moonrust.config.json`.
2. `src/state/files.ts`: atomic write (temp + rename), append JSONL.
3. `src/state/ledger.ts`: the ledger in `docs/ARCHITECTURE.md`; a repeated `(night, unit, step, attempt)` is not appended twice; a truncated last line (killed mid-write) is ignored, not fatal.
4. `src/tools/rustAnything.ts`: run `build`, `diff`, `gate`, `bench` with `--json` where supported (`build` has no `--json`). Refuse any command not allowed and any forbidden flag, including `--flag=value` forms. A non-zero exit from `diff` or `gate` is a result, not an exception.
5. `src/tools/guard.ts`: hash the protected files of a unit and report any change outside the allowed paths.
6. `src/watchdog.ts`: supervise a child process: heartbeat, stuck-step timeout, night budget, `STOP` file, at most 3 restarts after a crash. Kill the child's whole process group when stopping it. Only ever kill processes it started.

Add vitest tests in `test/` for each, including the failure paths. Keep functions small; the repo must pass SonarQube's quality gate.

Done when `npm run typecheck` and `npm run coverage` pass. Finish by listing the files you wrote and anything in the architecture you could not follow.
