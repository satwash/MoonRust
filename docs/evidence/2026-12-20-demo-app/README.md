# Demo app: log report, before and after Rust (2026-12-20)

Sums every duration in a log. **Before:** TypeScript calls `ms` `parse` once per line (`report.ts.txt`). **After:** one call into Rust takes the whole log (`port.rs.txt`).

- Tirion wrote the app and the port in a build session (`prompts/build/10-demo-app.md`, log in `../tirion-sessions/build-10.log`). The overnight crew did not.
- rust-anything: 867 of 867 recorded cases match, gate passed 19 of 19 checks. Rebuilt and rechecked by Claude Code.
- `results.log` is Tirion's benchmark run, `results-rerun.log` a second run by Claude Code (`bench.ts.txt`).
- The logs are generated ASCII, so speed on non-ASCII text is not measured.

The sources are copies, kept as `.txt`. The app itself is in the local targets repository, which is not published yet.

`parse` comes from [`ms`](https://github.com/vercel/ms), MIT, copyright Vercel, Inc., and the Rust port follows its logic.
