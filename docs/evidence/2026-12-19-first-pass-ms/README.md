# First passing port and first filled night (rehearsal), 2026-12-19 20:09-20:34

`node src/watchdog.ts` in a separate copy with a 30-minute budget, `gemini-3.5-flash-lite`, starting from the rehearsal code that already matched all cases but failed the gate. Result: **`ms` PASSED** (1193/1193 and gate), then fuzzing until the deadline: 2,560 rounds, 2,929,536 fresh cases, 0 mismatches. The Rust port is slower per call than the original (0.26x to 0.38x); see `MORNING_REPORT.md`.

The port was not written from stubs in this run: it builds on the code of the earlier runs of the same day (see the other `live-gemini` and `rehearsal` folders).
