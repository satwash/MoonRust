# Night 2026-12-19-5: 19 Dec 23:55 to 20 Dec 06:40 IST

The first full-length unattended run. It **completed, but it is not a qualifying untouched run**, and it did not start from empty port stubs.

## What it shows

- Ran 6 h 44 m and ended at the fill deadline. 0 restarts, 81 heartbeats, largest gap 5 m.
- `ms` passed: 1193 of 1193 recorded cases and the gate.
- 67,590 fuzz rounds, 77,345,819 fresh cases, 0 mismatches (`ledger.jsonl`).
- Rust is slower per call: 0.26x to 0.33x the original speed. Verdict: keep the original.
- `gemini-3.6-flash` was out of daily quota, so the run switched to `gemini-3.5-flash-lite` by itself.

## What it does not show

- **Not ported from scratch.** `port.rs` started as the port that had already passed in the 19 Dec rehearsal, so the Porter had very little to do.
- **Not untouched.** The heartbeats record keyboard or mouse input at 00:45, 00:50, 00:55, 00:57 and 05:50 IST. Idle time is sampled every 5 minutes, so there may have been more.
- **Not on the charger all night.** `power.txt` (from `pmset -g log`) shows battery from 01:04:49 to 03:49:59. The cause is not recorded. The run carried on.
- No sleep log, hash chain or pull-the-plug test (not built yet).

## Known faults in the report

- The model-written summary says porting "took 6.74 hours". That is the length of the whole night; the port attempt took seconds and the rest was fuzzing.
- The summary says 0 watchman model calls; there was 1 (the Reporter itself), as the "Model calls" section says.

## Files

`MORNING_REPORT.md`, `ledger.jsonl`, `heartbeat.jsonl`, `smoke.jsonl`, `shots.jsonl` (list of screenshots; the images stay off the repo), `panes.jsonl` and `panes/` (one snapshot per pane per hour), `ms/` (Porter log and Omega events). The home folder is shown as `~`.
