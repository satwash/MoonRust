# First real port: `vercel/ms` with Gemini, 2026-12-19 18:52-19:25

`node src/watchdog.ts` in a separate copy of the project, Porter on the free Gemini tier. Result: **PARKED**, 1174 of 1193 recorded cases match after 3 attempts.

- `gemini-3.6-flash` allows 20 requests a day on the free tier. It was used up after about 8 minutes; `gemini-3.5-flash-lite` finished the run.
- The 19 failing cases are argument-type errors (for example `parse(undefined)`). The port cannot fix them without changing a function signature and running `rust-anything refresh`, which the project's Porter wrapper refused. That is a fault in this project's rules, to be fixed.
- `port.rs.txt` is the Rust the Porter (Tirion with Gemini) left. The empty stubs were restored in the targets repo afterwards.
- The hook refusals `tool is not allowed: Read` in the logs were a bug, fixed the same day.
