# CLAUDE.md: Moonrust (working name)

Read this first. Last updated 2026-12-19 (day 2, pre-build changes after the review of `cfd80e2`). Paths are relative to the repo root.

**Who does what** (Tirion loads this file too): if you are **Tirion**, you write the product code; follow the prompt you were given and `docs/ARCHITECTURE.md`, and ignore the lines addressed to Claude. If you are **Claude**, you write prompts, config and docs, review Tirion's output, and do not write product code.

## Project

Hackathon entry for WeMakeDevs × Sonar × Future AGI "Night Shift". Closes **Wed 2026-12-23 23:59 IST**; aim to submit by ~20:00 IST.

Pitch: "Everyone wants to rewrite it in Rust. Moonrust tells you overnight whether it's worth it, with the speedup measured in your real app and proof that nothing changed." An Omega workflow profiles a repo, has Tirion port hot functions to Rust, proves behaviour with rust-anything, checks quality with SonarQube, measures speed, and writes a morning report.

## Hard rules

- **Tirion writes all product code**: crew, agents, tool wrappers, demo apps, adapters, every `port.rs`. Claude writes only prompts, config, `docs/`, and throwaway diagnostics in `scratch/`. If about to hand-write product code, turn it into a Tirion prompt.
- Log every Tirion session (prompt, files touched, outcome) in `docs/tirion-log.md`.
- **Keep the chat log** (owner, 2026-12-19): before each commit run `python3 -I scratch/export-chat.py` and commit `docs/chat-log.txt`. A new Claude session adds its ID to `SESSIONS` in that script. The repo is public: read what is new before pushing.
- Remind the owner to screen-record important Tirion sessions (crew, demo apps, first rejected port).
- **Ask before**: public repos, pushing to `main`, PRs, posting, spending money, sudo installs, deleting.
- **Standing permission** (owner, 2026-12-19): commit and push to `main` after each build session and each Sonar round.
- Personal accounts only. No employer code, credentials, mirrors or gateways. No personal details in requests to outside services. Secrets only in `.env` (git-ignored) and Actions secrets.
- Never give Tirion or the crew the rust-anything reference `src/port.rs` files, never copy them, and do not read them.
- Never install from the `@omega` npm scope. Use `@future-agi/*`.
- Report honestly. Every README or report number comes from a log file in the repo.
- The crew never passes flags that loosen rust-anything's checks (allow-list the flags it may pass). Human-only: `--accept-known-diffs`, `--accept-known-failures`, `--accept-smaller-recording`, `--accept-dropped`, `--accept-missing-baseline`, `--held-out-cases 0`, float tolerance, `enable --force`.

## Environment

- macOS arm64 (M4, 10 cores). The prompt said Linux/WSL2; macOS works for Tirion and rust-anything.
- Python venv: `../.venv` (3.12.16).
- Toolchain: `../.toolchain/` (outside the repo, user-level, no sudo, no shell profile edits). Always `source ../.toolchain/env.sh`, which also turns off Tirion, Sonar and Omega telemetry.
- Versions: Rust 1.100.1 (rustfmt, clippy), Node 24.24.0, npm 11.21.3, rust-anything 6.1.0, Tirion 0.5.0.983, gh 2.108.0, Apple clang 21. Tirion keeps its own data in `~/.tirion`.
- Not installed: hyperfine, autocannon, sonar-scanner, cargo-llvm-cov.

## Recording `vercel/ms` again

```sh
source ../.toolchain/env.sh   # before changing directory
git clone https://github.com/vercel/ms.git ../moonrust-targets/ts/ms && cd ../moonrust-targets/ts/ms && git checkout 4ff48ce
npx -y pnpm@10.33.0 install --frozen-lockfile --ignore-scripts
rust-anything analyze .
rust-anything bridge . src/index.ts --kind napi   # analyze defaults to wasm; the reference used napi
rust-anything record rust/index-rs --from-tests -- npx jest
```

## Current design: deterministic spine, watchman agents

Full contract: `docs/ARCHITECTURE.md`. It replaces the many-agent crew in the original prompt.

- Omega runs rust-anything, cargo, git/`gh` and SonarQube as plain, checkpointed, journaled, idempotent tool steps. No model calls there. No `rust-anything go`.
- Tirion (headless subagent) is the only model doing real work: it writes `port.rs`.
- Watchmen: rule-based watchdog; Shift Lead agent only after two failed attempts (park early if stuck, else retry with a hint); Reporter agent once. Under 30 watchman calls a night.
- State per unit: `runs/<night>/<unit>/{checkpoint.json, journal/}`; ledger, heartbeat and report are committed.

## Where things are

- This repo: `docs/`, `prompts/` (`build/01`-`05` and `porter.md`), `config/`, `.github/workflows/ci.yml`, `LICENSE` (MIT), project config, `src/` and `test/` (built by Tirion).
- `../moonrust-targets/`: local git repo with **no commits and no remote**. `ts/ms` = `vercel/ms` @ `4ff48ce` with `rust/index-rs`, 1,193 cases, `port.rs` stubs (`diff` 0/1193). Its upstream `.git` is at `../.spike-ms-upstream.git`.
- `scratch/` (git-ignored): diagnostics, fake model servers, Sonar downloads.
- Repo-local `git user.email` is the owner's GitHub noreply address.

## Done

- Day 1: checks, toolchain, `rust-anything selftest` (each language: 15 planted cheats caught, 0 uncaught, 1 known gap: extra printed output passes), `vercel/ms` recorded, Omega recipes pass. Committed `d792740`.
- Day 2, committed and pushed as `1854b21`: `ms` moved to the targets repo, `scratch/` untracked, config and pinned dependencies, design and build prompts.
- Day 2 after review, committed and pushed as `cfd80e2` (first CI run passed; typecheck, tests and Sonar scan skip until there is code): licence, CI + Sonar workflow, Sonar-fix prompt, guard/env/state fixes, checks of Omega conditional edges, per-unit journals, `--prompt @file` and the Porter sandbox.

## Status and next step (as of 2026-12-19 18:20)

**Nothing is running** (the owner stopped build 03 at 18:16).

**Built** (all by Tirion): 01 spine, 02 workflow and Porter, 2b follow-ups. 272 tests pass, typecheck passes, CI green, gate "Sonar way" OK with 0 open issues (new-code coverage 85.1%). The real `ms` unit runs end to end with the stand-in Porter (`docs/evidence/2026-12-19-standin-run/`). The real Tirion obeys the Porter hook (checked with a fake model).

**Not built**, so do not claim it:

| Build | What | Prompt |
| --- | --- | --- |
| 03 | Shift Lead, Reporter, morning report. Two sessions made no file changes: Claude allowance ran out, then the owner stopped it | `prompts/build/03-watchmen-report.md` |
| 03b | Live views (`show`/`watch`), screenshots (`shots`), pull-the-plug (`plug`), proof, preflight, one-command night | `prompts/build/03b-see-it-working.md` |
| 03c | Fill the night: fuzz, fix, re-bench, retry after provider errors | `prompts/build/03c-fill-the-night.md` |
| 04 | Kill test | `prompts/build/04-kill-test.md` |
| 6 | SonarQube loop on the ports | not designed |

No real Gemini port has happened; no night has run; no `runs/` evidence of a real night exists.

**Go given 18:20 (2026-12-19)**: Tirion builds 03b items 1-7 now, before build 03, as three small sessions to save the allowance: (a) `prompts/build/03b-a-logs.md`, (b) `03b-b-viewer.md` (includes tmux pane text, added to item 6), (c) `03b-c-plug.md`. Session (a) waits until the owner says their screen recording is running (this app has no Screen Recording permission). Report each session's test results to the owner. **Session (a) done** (18:46, 282 tests). Recording for the video: `scratch/record.command` (owner's evidence tool, not part of Moonrust or its agents; saves to `~/moonrust-shots/video/`; stop with a key press, not by closing the window). **Session (b) done** (19:03, 319 tests; checked with real `tmux`; run `source ../.toolchain/env.sh` first). A real Gemini port of `ms` started 18:52 in the worktree `../MoonRust-live` (port stubs backed up in `scratch/stubs/`). The owner asked for a 10-minute check-in (session cron job). **Session (c) done** (19:14, 334 tests; plug PASS end to end with the stand-in, real `ps`). **Gemini free tier: `gemini-3.6-flash` is 20 requests a day** and was used up after ~8 minutes of porting on 2026-12-19; the fallback `gemini-3.5-flash-lite` carried on and reached 1174/1193 on attempt 1. Follow-ups for Tirion: skip a model whose daily quota is gone; the Porter hook refuses some reads as tool `Read`. **Owner away 19:30 to about 22:30 on 2026-12-19: "keep it up, take decisions if something goes down, you are the owner".** The asks-first list (public repos, spending, sudo, posting, deleting) still applies. Order decided for this window: build 03, `07-refresh.md` (the Porter may run `rust-anything refresh`), 03c, then 03b items 8, 9 and 13 (13 needs 8 and 9), a short rehearsal, then the overnight run only on AC power. **Build 03 done** 19:37 (360 tests). Run further Tirion sessions with `scratch/tirion-run.sh <id> <prompt> <log>` (waits out an allowance reset). **Session 07 done** 19:46 (379 tests): the Porter may run `rust-anything refresh`. **03c done** 20:01 (392 tests); real `fuzz` not yet run through it. Second live port (flash-lite only, from stubs): PARKED at 1070/1193. **20:34: the pipeline works end to end.** `ms` PASSED (1193/1193 + gate), 2,929,536 fuzz cases, 0 mismatches (`docs/evidence/2026-12-19-first-pass-ms/`); Rust is 0.26-0.38x per call. Passing port saved in `scratch/port-pass.rs`; stubs in `scratch/stubs/`. Session 08 (proof, preflight, nightshift, worth-it column) running. flash-lite alone could not pass `ms` from stubs (1070/1193). **Final run asked for by the owner at about 23:20.** Session 08 done (417 tests; `nightshift` only tested with fakes, so the run uses `npm run night`). The run starts from the passing port `scratch/port-pass.rs` in `../MoonRust-live` (from stubs it would end early: `gemini-3.6-flash` quota resets about 13:30 on 2026-12-20). Say so wherever that run is reported. **While it runs: only read; no builds.** `tmux` 3.8a is installed in `../.toolchain/tmux/` (official `tmux/tmux-builds` binary, checksum checked); `ffmpeg` is not installed.

**Order** now: 03b items 1-7, then build 03, then 03b item 13 (nightshift), 03c, the rest of 03b, 04, with a Sonar round after each. Still proposed: one live Gemini port on `ms` early, `ffmpeg` install for the video clips (only needed for 03b item 13).

**Owner decisions** (2026-12-19):
- Commit and push after each build session and each Sonar round; keep `docs/chat-log.txt`.
- Tirion writes all code and tests, scripts included.
- Pull-the-plug is done at the porting stage only, by day and recorded, as its own test. The real night is left untouched (no timed plug, so no launchd needed for it).
- The night must be filled with real work: today it would end within 1-2 h and fail the 6 h rule.
- Approved: guard the whole targets repo and reject `path`/`git`/`registry` dependencies; isolated verify (`.verify-home/`); SonarQube loop as build 6; report gets the Omega graph, a who-did-what tree and a restart table.

**Models**: build sessions run Tirion on `claude_code` (`claude-sonnet-5-5`, private home `../.tirion-build/`, settings `config/build-tirion-settings.toml`). It shares the Claude Pro allowance with Claude Code, so long chats leave less for Tirion. Porter: `gemini-3.6-flash`, fallback `gemini-3.5-flash-lite`; watchmen: flash-lite. Free-key test: 3.6-flash answered once in 38 s and later not within 60 s; 3.5-flash-lite in 1 s.

**Checked** (`rust-anything fuzz`, scratch copy of `ms` with stub ports): 1,627 fresh cases in 15 s; `--keep` appends mismatches to `cases.jsonl`, so the expected case count changes (handled in the 03c prompt).

**Evidence**: after each Tirion session copy its log to `docs/evidence/tirion-sessions/` (home as `~`, scan for secrets first) and add a row to `docs/tirion-log.md`. Screen recording is the owner's job; the video needs about 30 s of Tirion writing code and the pull-the-plug test.

**Open for build 04** (not designed; ask the owner): launchd job, heartbeat hash chain, `power.log`, sending the report to a phone (which service?), report reserve length.

**Headless Tirion can leave its sandbox** (`docs/evidence/2026-12-19-sandbox-escape.md`). Build sessions run with `--access auto` and a reviewer that approves nothing (stops escalation only, not outside writes). The Porter has a hook.

Waiting on the owner: `gh auth login` and a yes before creating the public `moonrust-targets` repo (planned for this evening: MIT NOTICE for `vercel/ms`; Sonar sources = the Rust crates and our adapters; CI with a Clippy report and Rust lcov); ask on Discord what the event's quality gate is; allow Screen Recording for the terminal app; keep the Mac on the charger for the night.

## Schedule (owner, 2026-12-19)

- **Sat**: builds 01→04, Sonar round after each, live `ms` run, live kill and resume.
- **Sun**: Sonar → Tirion loop on ports, colorsys, fuzz rounds filling the night to `nightBudgetSeconds` (CPU only, no padding), **6-hour qualifying run Sunday night**.
- **Mon**: `difflib` + DidYouMean before/after (Fuse/SearchBox only if ahead), second 6-hour run.
- **Tue**: video and re-measure; Tuesday night is the backup 6-hour slot.
- **Wed**: README, feedback form, submit by ~20:00 IST.

`string-similarity` and `python-slugify` are dropped.

## Verified facts that differ from the prompt

- rust-anything 6.2.0 is unreleased; 6.1.0 is pinned.
- Tirion 0.5.0.983 supports an **OpenAI-compatible provider with a custom `base_url`** (`service = "openai_compatible"`, `wire_api = "chat"`, key from an env var). Verified against a local fake server only; no real third-party provider tried, and none is configured.
- Gemini free tier: official limits are only in the AI Studio dashboard. Third-party reports say ~20 requests/day (Flash), ~500 (Flash-Lite); unconfirmed. Free-tier content may be used by Google and read by reviewers.
- Judging: Tirion + SonarQube 25, Omega 25, both together 20, "would a team leave this running" 20, video 10. Tie-break: the "together" score.
- SonarQube Cloud analyses Rust. Clippy and coverage reports need CI-based analysis (`sonar.rust.clippyReport.reportPaths`, `sonar.rust.lcov.reportPaths`), with Automatic Analysis off.
- Rules: public repo with open-source licence and README; README lists other AI tools used (include Claude Code) and Tirion is the main one; event's SonarQube gate passing on `main`, not weakened; ≥ 6 h unattended **untouched**; pull-the-plug resumes without redoing finished work (judges may run it for top finalists); video ≤ 3 min; feedback form.
- Run the kill test separately from the qualifying 6-hour run.
- Event pages read 2026-12-19 (wemakedevs.org/hackathons/nightshift, `/rules`, `/resources`). Overview tiers: Good = built with Tirion and runs on Omega; Better = Omega also reads SonarQube results; **Best = Omega hands every change to Tirion and merges nothing until SonarQube passes it**. Video must show Tirion, the agents running and pull-the-plug. No model credits are offered. Answering an agent during the 6 h run counts as touching it. Best Morning Report is a separate bonus. The gate is not named.
- Omega re-runs the in-flight step after a kill. Turn on the durable tool journal with `OMEGA_TOOL_JOURNAL_DIR` (`fileWorkflowToolJournal` is not exported) and mark every tool idempotent.
- Tirion headless flags: `--prompt -` (stdin) or `--prompt @file`, `--format result-json`, `--max-model-requests`, `--timeout`, `--session-id` + `--resume-existing`, `--access manual|workspace|auto|full`, `--allow-tool`, `--deny-tool`. A fixed session ID per unit and attempt lets a killed port resume.
- Tirion has web tools on by default: hide them for the Porter (`[tools] hide_from_agent = ["websearch","webfetch"]`).

## Plan essentials

From the original prompt. Where this differs from `docs/ARCHITECTURE.md`, the architecture wins.

**Targets** (TS/JS and Python only):

| Unit | What | Reference |
| --- | --- | --- |
| T1 | `vercel/ms` @ `4ff48ce` | per call 1.8× slower, batch parse 18× |
| T2 | Fuse.js @ `edf2fb6`: single-string score (`BitapSearch` + field norm + `computeScoreSingle`) via a Tirion-written adapter; first check ranking equals `new Fuse(list).search(q)` | 32× all cores, 5.3× one core (batch) |
| P1 | `colorsys` (CPython 3.13) | ~1.35× per call |
| P2 | `difflib` `get_close_matches` / `SequenceMatcher.ratio` | none |

Clean room: reuse target, commit, `inputs.jsonl`, method and published numbers; never the ports.

**Demo apps** (written by Tirion, switched to Rust only on a demo branch): SearchBox (Node; Fuse.js over ~50k titles, `vercel/ms` for TTL; autocannon; req/s, p50/p95/p99, CPU) and DidYouMean (Python; `difflib` over ~50k words; 10k misspellings; hyperfine). Measure before, `enable`, `disable` (diff must be empty).

**Crew (original prompt, superseded by the design above)**: Shift Lead (agent) → Scout → Recorder → Porter (Tirion, max 3 turns per unit per night) → Verifier → Hunter (fuzz) → Judge (gate) → Bencher → Clerk (commit, PR, Sonar) → App Prover → Reporter (agent), plus a human approval inbox. Reasoning agents on Flash-Lite. On 429 back off 30/60/120 s; if quota is gone keep CPU-only agents running.

**Per unit**, every step checkpointed: bridge → record → port → verify → hunt → judge → bench → commit (marker `[mr:<unit>:<sha256(port.rs)>]`, skip if in git log) → upsert one PR per `night/<date>` → Sonar gate (issues back to Porter) → app proof → verdict. Parked after 3 turns with the reason.

**Night** 23:30–06:00, clock-bound, no sleep padding: scout → port and prove → app proof 04:30 → re-measure 05:30 → report 05:45. Spare time: more candidates, longer fuzzing, size/thread sweeps, fair-vs-unfair benchmark, re-measure. Run under `caffeinate`. (Fuzzing fills the night; no padding.)

**Verdicts**: SHIP (gate + Sonar + measured app speedup ≥ 1.2×), SHIP-BATCHED (per call not faster, batch ≥ 2×, call site can batch, owner OK), PORT-BIGGER-UNIT (gate passes but bridge crossing makes it slower), KEEP (predicted app gain < 1.1×), BLOCKED (not bridgeable or still failing). Predicted speedup = 1 / ((1 − p) + p/s).

**Fair benchmarks**: identical results checked first; same thread count for headlines; copy costs inside the timer; median of ≥ 10 after warm-up with spread; record machine and versions; app numbers lead; re-measure on night 2.

**Durability**: atomic queue JSON, Omega checkpoints, evidence on disk, durable Tirion sessions; heartbeat every 5 min to `runs/<date>/heartbeat.jsonl`; `STOP` file; supervisor; on resume `disable` any enabled app first. Kill test 20× targeting 0 redone / 0 duplicate commits / 0 duplicate PRs.

**Outputs**: `runs/<date>/MORNING_REPORT.md` (also the PR body: verdicts, app before/after, revert check, break-even, judge rejections, needs-you, honesty) and `dashboard.html`.

**Repos**: this one (submission: `src/`, `bin/`, `runs/`, `reports/`, `test/`, `docs/`) and `moonrust-targets` (ported code, demo apps, `rust/audit.jsonl`, NOTICE and licences, gate + Sonar CI). `moonrust-targets` exists only as the local repo `../moonrust-targets`; its public GitHub repo is not created.

**Experiments**: E1 can the crew cheat, E2 judge funnel, E3 pull the plug ×20, E4 our port vs reference, E5 predicted vs measured, E6 fair vs unfair, E7 reversibility, E8 cost per verified unit.

**README order**: hook + before/after GIF → idea → app results → viability map → three judges → can it cheat → pull the plug → reference vs ours → honesty → how it works → try it → built with Tirion → credits. **Video**: hook, Tirion builds crew, night run with a caught mismatch, live pull-the-plug, before/after, viability map, morning report.

## Still open from the original prompt

- Fuse batch speed needs a call-site change that `enable`/`disable` does not cover: a switchable batch call in SearchBox.
- colorsys cannot reach SHIP with no app using it: give it a small workload.
- DidYouMean needs a vendored `difflib`, since `enable` edits source files.
- Coverage on new Rust code must be collected from the Node/Python replay (untested).

## More detail

`docs/ARCHITECTURE.md`, `docs/day1-spike.md`, `docs/evidence/`.
