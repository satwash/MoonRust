# CLAUDE.md: Moonrust (working name)

Read this first. Last updated 2026-12-18 (day 1). Paths are relative to the repo root.

## Project

Hackathon entry for WeMakeDevs × Sonar × Future AGI "Night Shift". Closes **Wed 2026-12-23 23:59 IST**; aim to submit by ~20:00 IST.

Pitch: "Everyone wants to rewrite it in Rust. Moonrust tells you overnight whether it's worth it, with the speedup measured in your real app and proof that nothing changed." An Omega agent crew profiles a repo, has Tirion port hot functions to Rust, proves behaviour with rust-anything, checks quality with SonarQube, measures speed, and writes a morning report.

The full implementation prompt was pasted into chat on day 1 and is not saved as a file. This file holds its essentials.

## Hard rules

- **Tirion writes all product code**: crew, agents, tool wrappers, demo apps, adapters, every `port.rs`. Claude writes only prompts, config, `docs/`, and throwaway diagnostics in `scratch/`. If about to hand-write product code, turn it into a Tirion prompt.
- Log every Tirion session (prompt, files touched, outcome) in `docs/tirion-log.md`.
- Remind the owner to screen-record important Tirion sessions (crew, demo apps, first rejected port).
- **Ask before**: public repos, pushing to `main`, PRs, posting, spending money, sudo installs, deleting.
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

## Done on day 1

1. Checked the machine, tools and package config (no work mirrors found).
2. Read rust-anything's docs and source (sparse checkout without `port.rs`), the hackathon rules, Tirion docs, Gemini docs, npm registry and Omega cookbook.
3. Installed the toolchain above; downloads were checksum-verified (Tirion also signature-verified).
4. `rust-anything doctor`: TS and Python OK.
5. `rust-anything selftest --lang ts` and `--lang python`: each 15 planted cheats caught, 0 uncaught, 1 known gap (a port printing extra output passes `diff` and `gate`), correct port passes.
6. `vercel/ms` @ `4ff48ce` in `scratch/spike/ms`: 167/167 Jest tests; napi crate `rust/index-rs`; 1,193 cases recorded (340 from tests). `port.rs` is still stubs.
7. Omega 1.5.0 (`omega-core`, `-sdk`, `-memory`, CLI `@future-agi/omega`) in `scratch/spike/omega`: cookbook 39 (crash/resume) and 52 (stdin subagent) pass with imports rewritten from `@omega/core`.
8. Created `.gitignore` (`.env`, `node_modules/`, `target/`, `.rust-anything/`; `scratch/` is committed, at the owner's request), `docs/day1-spike.md`, and this file. Nothing committed or pushed.

Redo step 6:

```sh
source ../.toolchain/env.sh
git clone https://github.com/vercel/ms.git scratch/spike/ms && cd scratch/spike/ms && git checkout 4ff48ce
npx -y pnpm@10.33.0 install --frozen-lockfile --ignore-scripts
rust-anything analyze .
rust-anything bridge . src/index.ts --kind napi   # analyze defaults to wasm; the reference used napi
rust-anything record rust/index-rs --from-tests -- npx jest
```

## Status and next step

| Spike step | State |
| --- | --- |
| 1 tooling, 2 rust-anything, 3 ms record | Done |
| 4 Tirion ports `ms` (target `diff` 1193/1193, then `gate`), count model requests | **Next.** Needs a model choice |
| 5 colorsys, 6 profile/bench, 7 SonarQube Cloud | Not started |
| 8 Omega | Recipes pass; Gemini wiring untested |

Waiting on the owner:

- **Model for Tirion.** No Gemini key yet. `tirion auth status` shows `claude_code` usable (the Claude Pro plan signed in through Claude Code); not used so far, ask first, and note it shares the plan's quota. Gemini: `tirion auth login --setup`, not `gemini-4-neon` (paid only, and Tirion's Google default).
- Plug the Mac in (was 36% on battery).
- SonarQube Cloud account; ask on the hackathon Discord what the "event's quality gate" is.
- `docs/PLAN.md` and `docs/RUST_ANYTHING_ANALYSIS.md` are referenced by the prompt but were never provided.
- Confirm the proposed plan changes below.

## Verified facts that differ from the prompt

- rust-anything 6.2.0 is unreleased; 6.1.0 is pinned.
- Gemini free tier: official limits are only in the AI Studio dashboard. Third-party reports say ~20 requests/day (Flash), ~500 (Flash-Lite); unconfirmed. Free-tier content may be used by Google and read by reviewers.
- Judging: Tirion + SonarQube 25, Omega 25, both together 20, "would a team leave this running" 20, video 10. Tie-break: the "together" score.
- Rules: public repo with open-source licence and README; README lists other AI tools used (include Claude Code) and Tirion is the main one; event's SonarQube gate passing on `main`, not weakened; ≥ 6 h unattended **untouched**; pull-the-plug resumes without redoing finished work (judges may run it for top finalists); video ≤ 3 min; feedback form.
- Run the kill test separately from the qualifying 6-hour run.
- Omega re-runs the in-flight step after a kill and warns without a durable tool journal: use `fileWorkflowToolJournal` and idempotent steps.
- Tirion headless flags: `--prompt -` (stdin), `--result-file`, `--format jsonl`, `--max-model-requests`, `--timeout`, `--session-id` + `--resume-existing`, `--access manual|workspace|auto|full`, `--allow-tool`, `--deny-tool`. A fixed session ID per unit and attempt lets a killed port resume.
- Tirion has web tools on by default: hide them for the Porter (`[tools] hide_from_agent = ["websearch","webfetch"]`).

## Plan essentials

**Targets** (TS/JS and Python only):

| Unit | What | Reference |
| --- | --- | --- |
| T1 | `vercel/ms` @ `4ff48ce` | per call 1.8× slower, batch parse 18× |
| T2 | Fuse.js @ `edf2fb6`: single-string score (`BitapSearch` + field norm + `computeScoreSingle`) via a Tirion-written adapter; first check ranking equals `new Fuse(list).search(q)` | 32× all cores, 5.3× one core (batch) |
| P1 | `colorsys` (CPython 3.13) | ~1.35× per call |
| T3 | `string-similarity` (check MIT) | none |
| P2 | `difflib` `get_close_matches` / `SequenceMatcher.ratio` | none |
| P3 | `python-slugify` (stretch, check licence) | |

Clean room: reuse target, commit, `inputs.jsonl`, method and published numbers; never the ports.

**Demo apps** (written by Tirion, switched to Rust only on a demo branch): SearchBox (Node; Fuse.js over ~50k titles, `vercel/ms` for TTL; autocannon; req/s, p50/p95/p99, CPU) and DidYouMean (Python; `difflib` over ~50k words; 10k misspellings; hyperfine). Measure before, `enable`, `disable` (diff must be empty).

**Crew**: Shift Lead (agent) → Scout → Recorder → Porter (Tirion, max 3 turns per unit per night) → Verifier → Hunter (fuzz) → Judge (gate) → Bencher → Clerk (commit, PR, Sonar) → App Prover → Reporter (agent), plus a human approval inbox. Reasoning agents on Flash-Lite. On 429 back off 30/60/120 s; if quota is gone keep CPU-only agents running.

**Per unit**, every step checkpointed: bridge → record → port → verify → hunt → judge → bench → commit (marker `[mr:<unit>:<sha256(port.rs)>]`, skip if in git log) → upsert one PR per `night/<date>` → Sonar gate (issues back to Porter) → app proof → verdict. Parked after 3 turns with the reason.

**Night** 23:30–06:00, clock-bound, no sleep padding: scout → port and prove → app proof 04:30 → re-measure 05:30 → report 05:45. Spare time: more candidates, longer fuzzing, size/thread sweeps, fair-vs-unfair benchmark, re-measure. Run under `caffeinate`.

**Verdicts**: SHIP (gate + Sonar + measured app speedup ≥ 1.2×), SHIP-BATCHED (per call not faster, batch ≥ 2×, call site can batch, owner OK), PORT-BIGGER-UNIT (gate passes but bridge crossing makes it slower), KEEP (predicted app gain < 1.1×), BLOCKED (not bridgeable or still failing). Predicted speedup = 1 / ((1 − p) + p/s).

**Fair benchmarks**: identical results checked first; same thread count for headlines; copy costs inside the timer; median of ≥ 10 after warm-up with spread; record machine and versions; app numbers lead; re-measure on night 2.

**Durability**: atomic queue JSON, Omega checkpoints, evidence on disk, durable Tirion sessions; heartbeat every 5 min to `runs/<date>/heartbeat.jsonl`; `STOP` file; supervisor; on resume `disable` any enabled app first. Kill test 20× targeting 0 redone / 0 duplicate commits / 0 duplicate PRs.

**Outputs**: `runs/<date>/MORNING_REPORT.md` (also the PR body: verdicts, app before/after, revert check, break-even, judge rejections, needs-you, honesty) and `dashboard.html`.

**Repos**: this one (submission: `src/`, `bin/`, `runs/`, `reports/`, `test/`, `docs/`) and `moonrust-targets` (ported code, demo apps, `rust/audit.jsonl`, NOTICE and licences, gate + Sonar CI). Not created yet.

**Experiments**: E1 can the crew cheat, E2 judge funnel, E3 pull the plug ×20, E4 our port vs reference, E5 predicted vs measured, E6 fair vs unfair, E7 reversibility, E8 cost per verified unit.

**Schedule**: Sat 19 crew on T1 + P1 and a 1 h test night; Sun 20 Fuse, fuzz, bench, Sonar loop, kill script, report, first 6 h run; Mon 21 new targets, apps, second 6 h run; Tue 22 video; Wed 23 README, form, posts, submit.

**README order**: hook + before/after GIF → idea → app results → viability map → three judges → can it cheat → pull the plug → reference vs ours → honesty → how it works → try it → built with Tirion → credits. **Video**: hook, Tirion builds crew, night run with a caught mismatch, live pull-the-plug, before/after, viability map, morning report.

## Proposed plan changes (not yet confirmed)

- Build the visible SonarQube → Tirion fix loop and Omega hand-offs early; they carry most of the score.
- Fuse batch speed needs a call-site change that `enable`/`disable` does not cover: put a switchable batch call in SearchBox.
- colorsys cannot reach SHIP with no app using it: give it a small workload.
- DidYouMean needs a vendored `difflib`, since `enable` edits source files.
- Coverage on new Rust code must be collected from the Node/Python replay (untested).

## More detail

`docs/day1-spike.md` (day-1 evidence and sources). Raw logs: `scratch/spike/`. The upstream `.git` of `scratch/spike/ms` was moved to `../.spike-ms-upstream.git`.
