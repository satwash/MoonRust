# 10: demo app, before and after Rust

Your workspace is the targets repo. Build a small app in `demo/log-report/`. Change nothing outside that folder. No new npm dependencies; do not install anything with npm.

**Why.** `rust-anything bench ts/ms/rust/index-rs --explain` shows the Rust port of `vercel/ms` is faster than the JavaScript when timed alone, but slower when called, because crossing from JavaScript into Rust costs more than one call's work. Its advice: port the caller too, so one call does more work. This app shows that.

**The app.** A log report: read a log of many lines, each ending in a duration such as `30s`, `1.5h` or `2 days`, and report the total, the count of lines that did not parse, and the longest duration.

1. `src/report.ts`: `summarize(log: string)` returns `{ total, unparsed, longest }`. It uses `parse` from `../../../ts/ms/src/index.ts` (import it; do not copy or edit it). This is the "before".
2. Tests for `summarize` with the edge cases (empty log, blank lines, CRLF, unparseable and huge values, non-ASCII), enough varied inputs for `rust-anything record`.
3. The "after": use `rust-anything` (on PATH, 6.1.0; `--help` lists the commands) to `bridge` `summarize` as a napi crate, `record` it from the tests, write `port.rs` yourself (one call takes the whole log), then `build`, `diff` and `gate`. You may use the logic of `ts/ms/rust/index-rs/src/port.rs`. Do not look for or use any other port of `ms`. Never pass a flag that accepts differences or loosens a check.
4. `bench.ts`: generate logs of 100, 10,000 and 1,000,000 lines from a fixed seed. For each, first check the two give identical results, then time both after warm-up, median of at least 10 runs with min and max, copy and bridge costs inside the timer. Print lines, ms before, ms after, speed-up, and Node, rust-anything and machine details. One command runs it; save its output to `results.log`.
5. `README.md`: what the app does, how to run before and after, and the table from `results.log`. If Rust is not faster, say so. Include a short notice that `ms` is MIT, copyright Vercel.

Report the `diff` and `gate` results and the numbers exactly as the commands printed them.
