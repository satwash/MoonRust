# Build 3b, session a: live logs and heartbeat fields

For Tirion. The specification is `prompts/build/03b-see-it-working.md` (read its introduction: its rules apply). This is one small session of it, so keep it lean: read only the files you need, do not explore `node_modules` beyond what is named here, and end with a summary of at most 10 lines.

Do **items 1, 2 and 3** only. Do not start other items, the Shift Lead, the Reporter or the report.

Write tests with the code. `npm run typecheck` and `npm test` must pass, and new code needs at least 80% coverage with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known, so do not chase it.

Also set `watchdog.nightBudgetSeconds` to 25200, git-ignore the porter logs, and add the tests item 10 asks for that belong here (tee redaction).

- Omega event names: `node_modules/@future-agi/omega-core/dist/workflow.d.ts`.
- The "night's evidence folder" of item 1 is new: choose one place under `runs/<night>/` that is committed, define it once in code so later sessions reuse it, and name it in your summary.
