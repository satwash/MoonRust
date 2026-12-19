# Proof, preflight, one-command night, and the "worth it" verdict

For Tirion. The specification is `prompts/build/03b-see-it-working.md`: read its introduction (its rules apply). Keep the session lean: read only what you need and end with at most 10 lines. Write tests; `npm run typecheck` and `npm test` must pass with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known.

Do, in this order:

1. **Item 8, `npm run proof`**, with its item 10 tests. The morning report embeds the `--md` block. Nothing is sent anywhere: "report sent" is MISSING.
2. **Item 9, `npm run preflight`.** `ffmpeg` is optional: a missing `ffmpeg` is a warning, not a failure. So is a missing launchd job.
3. **Item 13, `npm run nightshift`** (`scripts/nightshift.sh`). The night must run under `caffeinate -is`. No timers for the plug: only `--plug`. Test it with fakes; screen recording and `tmux` are not available in your sandbox.
4. **"Worth it" in the morning report.** The product says whether a port is worth it, and today a PASSED unit whose Rust is three times slower reads like a success. In the units table add a column from the `bench` numbers in the ledger: for a passed unit, "KEEP the original" when every function's speed-up is below 1.1, "faster" with the range when at least one is 1.2 or more, and "no clear gain" otherwise. Say in one sentence under the table that this is per call, measured on the recorded cases, not in an application. Units that did not pass show "not proven".
