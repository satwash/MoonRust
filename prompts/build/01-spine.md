# Build 1 of 4: state, guards and watchdog

You are building Moonrust, an overnight Rust viability lab. Read `docs/ARCHITECTURE.md` and `moonrust.config.json` first and follow them exactly. `CLAUDE.md` is context only; its "Claude writes no product code" rule is why **you** are writing this.

Write TypeScript that runs directly on Node 24 (type stripping: no enums, no parameter properties, `.ts` import extensions). Dependencies are already installed; do not add any without saying why. Never install from the `@omega` npm scope.

Create:

1. `src/config.ts`: load and validate `moonrust.config.json`.
2. `src/state/files.ts`: atomic write (temp + rename), append JSONL, replace the home folder with `~` in anything written under `runs/`.
3. `src/state/night.ts`: night id and resume rules from the architecture.
4. `src/state/ledger.ts`: as in the architecture; a repeated `(night, unit, step, attempt, try)` is not appended twice; a truncated last line (killed mid-write) is ignored, not fatal.
5. `src/tools/rustAnything.ts`: run `build`, `diff`, `gate`, `bench`, with `--json` where supported (`build` has none). Refuse any command not allowed and any forbidden flag, including `--flag=value` forms. A non-zero exit from `diff` or `gate` is a result, not an exception.
6. `src/tools/guard.ts`: the guard rules in the architecture, including the `[dependencies]`-only rule for `Cargo.toml`, the `allow(` / `#[expect(` rule, the listed rust-anything files (most sit in the otherwise ignored `.rust-anything/`), and the build-config check with `CARGO_HOME` passed in as a path.
7. `src/tools/processes.ts`: record a child PID; stop a leftover only if its command line carries the expected id.
8. `src/tools/porterWrapper.ts`: write the Porter's `rust-anything` wrapper (a small `/bin/sh` script, executable) as the architecture describes, given the real binary, the unit's crate and the log file. Compare the crate argument by resolved path, require the exact argument list, and keep paths with spaces working.
9. `src/watchdog.ts`: supervise the shift process: heartbeat, stuck-step timeout (no new ledger line for that long), night budget, `STOP` file, at most 3 restarts after a crash, orphan rule. Kill a child's whole process group when stopping it. Only ever kill processes this project started.

Add vitest tests in `test/**/*.test.ts` for each, including failure paths. These must be covered:

- changing, creating and deleting each of the four listed rust-anything files is a violation, one test per file;
- a `.cargo/config`, `.cargo/config.toml` or `rust-toolchain.toml` at the crate, a folder between, or the repo root fails the check, and so does a new or edited `$CARGO_HOME/config.toml`;
- the wrapper, run for real against a fake binary: both allowed forms pass through with the same exit code; `gate`, an extra flag, a missing `--json` and another crate exit 1, are logged and never reach the fake. CI runs them on Linux: tests must not need Rust, rust-anything, Tirion, a network or a model. Keep functions small; the repo must pass SonarQube's quality gate, including coverage on new code.

Done when `npm run typecheck` and `npm run coverage` pass. Finish by listing the files you wrote and anything in the architecture you could not follow.
