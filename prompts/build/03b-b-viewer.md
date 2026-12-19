# Build 3b, session b: viewer, tmux view, screenshots and pane text

For Tirion. The specification is `prompts/build/03b-see-it-working.md` (read its introduction: its rules apply). This is one small session of it, so keep it lean: read only the files you need, do not explore `node_modules` beyond what is named here, and end with a summary of at most 10 lines.

Do **items 4, 5 and 6** only. Do not start other items, the Shift Lead, the Reporter or the report.

Write tests with the code. `npm run typecheck` and `npm test` must pass, and new code needs at least 80% coverage with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known, so do not chase it.

Session a has written the porter logs, `omega-events.jsonl`, the heartbeat fields and the evidence folder: read that code first and reuse it.

- `tmux` 3.8a is installed and on PATH after `source ../.toolchain/env.sh`. `show.sh` must give the addresses `moonrust:1.1` to `moonrust:1.4` itself, whatever the tmux defaults are, and in the order omega, tirion, watchmen, procs.
- `MORNING_REPORT.md` does not exist until build 03, so the screenshot loop also stops 2 shots after the night's `finished.json` appears, and logs that reason.
- Screen Recording permission is not available to you: test `shots.sh` with a fake `screencapture` on PATH.
- Watchmen notes and the report reserve do not exist yet: show MISSING.
- Add the item 10 tests that belong here (`--once` frames, pane text redaction and the hourly selection), and run `bash -n` on the scripts.
