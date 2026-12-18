# Build 4 of 4: the pull-the-plug test

Read `docs/ARCHITECTURE.md` ("Night, state and resume", "Orphans") and the existing code.

Create `test/kill-test.ts`, run by hand with `node test/kill-test.ts` (not part of `npm test`). It runs a night with a fake Porter that edits `port.rs` and then hangs, waits until `port-1` is in flight, sends `SIGKILL`, restarts, lets the fake Porter finish, and checks:

- finished steps are not run again (count tool calls from the ledger and journal);
- no duplicate ledger keys;
- at most one shift and one Porter exist at any time, and none is left at the end;
- the night completes with a result under the same night id.

Run three variants: kill only the watchdog; kill only the shift; kill the whole process group. Write one line per run to `runs/kill-test.jsonl`: `{variant, step, resumedAt, redoneSteps, duplicateKeys, orphansLeft}`.

Run it on a copy of the unit in a temp directory, never on the real one. Also add to `README.md` the exact commands to pull the plug on a live run and resume it.

Done when all three variants report zero redone, zero duplicates, zero orphans. Show the file.
