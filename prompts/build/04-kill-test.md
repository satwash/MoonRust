# Build 4 of 4: the pull-the-plug test

Read `docs/ARCHITECTURE.md` and the existing code.

Create `scripts/kill-test.ts`. It runs a night with a fake Porter that edits `port.rs` and then hangs, waits until `port-1` is in flight, sends `SIGKILL`, restarts, lets the fake Porter finish, and checks:

- finished steps are not run again (count tool calls from the journal and ledger);
- no duplicate ledger keys;
- at most one Porter process exists at any time, and none is left at the end;
- the night completes with a result.

Run both variants: kill only the shift process (Porter orphaned), and kill the whole process group. Write one line per run to `runs/kill-test.jsonl`: `{variant, step, resumedAt, redoneSteps, duplicateKeys, orphansLeft}`.

Run it on a copy of the unit in a temp directory, never on the real one. Done when both variants report zero redone, zero duplicates, zero orphans; show the file.
