# Build 3c: fill the night with real work

Read `docs/ARCHITECTURE.md` and the existing code first. Today a night ends as soon as every unit has a verdict, often within an hour or two. The owner wants the rest of the night spent on real work: checking the ports harder, fixing what that finds, and measuring again. Never sleep just to pass the time.

## What happens after the first pass over the units

In the shift, before the Reporter and the report, repeat until the fill deadline or until there is nothing to do:

1. **Fuzz** each PASSED unit in turn: `rust-anything fuzz <crate> --seed <s> --cases <fill.casesPerRound> --keep --json`, through `runRustAnything` with the verify environment. One round per call, no `--time`, so a seed replays exactly. A batch is consecutive rounds on one unit for up to `fill.batchSeconds`, and it ends at the first mismatch. Seeds only go up and are never reused within a night.
2. **Fix**: after a mismatch, give the Porter the grouped mismatches as evidence (the same way a failed diff is given now), in a new attempt with its own fixed session id, then verify as usual. The expected case count is now `expectedCases` plus the cases fuzz kept. Take both numbers from config and ledger, never from counting the file alone, so a shortened case file still fails.
3. **Measure again**: run `bench` after every fix that passes, and once more for each PASSED unit just before the deadline.
4. **Retry the provider**: every `fill.providerRetrySeconds`, try units that are `BLOCKED (provider)` again. Units parked for wrong code are not retried.

A unit that still fails after `porter.maxAttempts` fix attempts changes verdict from PASSED to PARKED, with the failing inputs as the reason. It was not as correct as the first check said, and the report must say so.

## Fill deadline

`night start + watchdog.nightBudgetSeconds - fill.reportReserveSeconds`, with the night start from the night's own record, so a restart does not move it. The shift must end by itself with the report written; the watchdog's budget kill stays as the backstop. A STOP file ends the fill after the current step.

With nothing to do (no PASSED unit and nothing blocked by the provider), end the night at once and say so in the report.

## Durability

- One ledger line per batch: unit, first and last seed, rounds, fresh cases, mismatches, cases kept, seconds. Lines come at least every `fill.batchSeconds`, well inside `stuckStepSeconds`.
- A kill in the middle of a batch must not leave cases that the ledger does not count. Save the case file and write a ledger line before a batch; on resume, restore it if the batch has no result line.
- Finished batches, fix attempts and benches are never run again. Fix attempts resume the same Porter session like any other attempt.
- The guard snapshot for a fix attempt is taken after the fuzz cases were appended.

## Config

A `fill` block in `moonrust.config.json`, checked like the rest: `casesPerRound` 500, `batchSeconds` 300, `providerRetrySeconds` 3600, `reportReserveSeconds` 900.

## Report

Add to the morning report, from the ledger only: hours spent after the first pass, fuzz rounds, fresh cases, mismatches found, fixes that passed, units whose verdict changed. If no mismatch was found, say exactly that.

## Tests

With the stand-in Porter and a fake rust-anything, and short config values: fuzz runs until the deadline; a mismatch leads to one fix attempt with the higher expected count; a fix that keeps failing parks the unit; a kill in the middle of a batch restores the case file and redoes only that batch; no PASSED unit ends the night at once; STOP ends the fill; the report is written before the budget ends.

Then run it once for real on `ms` with a short budget if `ms` has a passing port, and paste the output into `docs/tirion-log.md`. If it has none, say so there and skip this.

Since this prompt was written: the morning report and watchmen exist (`src/report/`), `verify-n` runs `refresh` before building, a used-up model quota is remembered in the ledger, and the viewer prints MISSING for the report reserve (show `fill.reportReserveSeconds` there). Keep the session lean: read only what you need and end with at most 10 lines. The tests that call `/bin/ps` fail inside your sandbox; that is known.
