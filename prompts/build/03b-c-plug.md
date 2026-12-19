# Build 3b, session c: pull the plug

For Tirion. The specification is `prompts/build/03b-see-it-working.md` (read its introduction: its rules apply). This is one small session of it, so keep it lean: read only the files you need, do not explore `node_modules` beyond what is named here, and end with a summary of at most 10 lines.

Do **item 7 (`npm run plug`, without `--at`)** only. Do not start other items, the Shift Lead, the Reporter or the report.

Write tests with the code. `npm run typecheck` and `npm test` must pass, and new code needs at least 80% coverage with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known, so do not chase it.

The owner decided the plug is pulled only while the Porter is porting, by day, as its own test: **do not build `--at` or any timer.** Keep `--mark` and `--check`.

- Add the item 10 tests for plug verdicts.
- Then do item 11 without the proof step (proof is not built yet): run one short night with the stand-in Porter, pull the plug while it is mid-port, and get PASS. Use the stand-in's script file so it stays mid-port long enough. No model calls. Paste the output into `docs/tirion-log.md`.
