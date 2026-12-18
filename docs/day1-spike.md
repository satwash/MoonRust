# Day-1 spike, 2026-12-18

## Status

| # | Check | Result |
| --- | --- | --- |
| 1 | Tooling | OK on native macOS arm64 (M4): Rust 1.100.1, Node 24.24.0, Python 3.12.16 with headers, Apple clang 21, gh 2.108.0 |
| 2 | rust-anything | 6.1.0 (pinned; 6.2.0 is unreleased). `doctor` OK for TS and Python. `selftest`: 15 planted cheats caught, 1 not (prints extra output), correct port passes, in both languages |
| 3 | vercel/ms @ 4ff48ce | 167/167 Jest tests; napi crate bridged; 1,193 cases recorded (340 captured from tests). Target is `diff` 1193/1193 |
| 4 | Tirion port | Tirion 0.5.0.983 installed. Waiting for a Gemini key |
| 5-7 | colorsys, profile/bench, SonarQube Cloud | Not started |
| 8 | Omega | `@future-agi/omega-{core,sdk,memory}` and CLI 1.5.0 install; nothing from `@omega`. Cookbook 39 and 52 pass with rewritten imports. Gemini wiring untested |

Raw evidence: `scratch/spike/`.

## Environment

`source ../.toolchain/env.sh` (from the repo root). It also turns off Tirion, Sonar and Omega telemetry.

## Differences from the implementation prompt

- **macOS works**: Tirion supports Apple Silicon; rust-anything ships a binary for it.
- **Gemini**: Tirion's default Google model `gemini-4-neon` is paid only. Free tier includes `gemini-3.8-flash` and Flash-Lite models. Google publishes no free limits; third-party reports say about 20 requests/day (Flash), 500 (Flash-Lite). Unconfirmed: check the AI Studio dashboard. Free-tier content may be used by Google and read by reviewers.
- **Judging** (rules page): Tirion + SonarQube 25, Omega 25, both together 20, "would a team leave this running" 20, video 10. Tie-break: the "together" score.
- **Rules to add**: README lists other AI tools used (includes Claude Code); open-source licence; event's SonarQube gate, not to be weakened; agents untouched for 6 hours in a row; judges may run the pull-the-plug test.
- **Demo design**:
  - Fuse batch speedup needs the app to call the batch class; `enable` alone swaps only the per-call function.
  - colorsys cannot reach SHIP (needs app speedup, and no demo app uses it).
  - DidYouMean would need a copied `difflib`, as `enable` edits source files.
- **Loosening flags** the crew must never pass also include `--accept-smaller-recording`, `--accept-dropped`, `--accept-missing-baseline`, `--held-out-cases 0`, float tolerance, `enable --force`. Use an allow-list.
- **Coverage**: the default gate asks for coverage on new code. Rust ports are exercised by replay from Node/Python, so coverage must be collected from the replay (to test).

## Crew design notes

- Omega re-runs the in-flight step after a kill, and warns when there is no durable tool journal. Use `fileWorkflowToolJournal` and idempotent steps.
- Tirion headless: `--prompt -` (stdin), `--result-file`, `--format jsonl`, `--max-model-requests`, `--timeout`, `--session-id` with `--resume-existing`, `--access`, `--allow-tool`, `--deny-tool`. A fixed session id per unit and attempt lets a killed port resume.
- Hide Tirion's web tools for the Porter (`[tools] hide_from_agent = ["websearch", "webfetch"]`), or it can find the reference ports.
- Night runs on this Mac: keep it plugged in and run under `caffeinate`.

## Sources

- https://www.wemakedevs.org/hackathons/nightshift/rules
- https://www.tirioncode.com/docs/
- https://github.com/erkamyaman/rust-anything
- https://aistudio.google.com/docs/pricing
