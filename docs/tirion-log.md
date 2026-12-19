# Tirion session log

Every Tirion session that writes product code is logged here: date, session id, prompt, files touched, outcome, and whether the screen was recorded.

| Date | Session | Prompt | Files touched | Outcome | Recorded |
| --- | --- | --- | --- | --- | --- |
| 2026-12-19 12:20-12:28 | `build-01` (`sess_abf3c04d5e7b0e3d`), `claude-sonnet-5-5` | `prompts/build/01-spine.md` | 22: `src/` (10), `test/` (11), `.gitignore` | 8m 01s, 36 tool calls. Claude's rerun: typecheck passes, 160/160 tests, 99.2% lines. Ran the tests outside Tirion's sandbox (allowed without a prompt) | not confirmed |
| 2026-12-19 12:35-12:36 | `sonar-01` (`sess_6d461332ccff62cf`), `claude-sonnet-5-5` | `prompts/build/05-sonar-fix.md` | 3: `src/config.ts`, `src/tools/rustAnything.ts`, `test/watchdog.test.ts` | 1m 10s. 3 findings fixed, none suppressed. Kept inside the sandbox, so 4 `ps` tests failed for Tirion; Claude's rerun: 160/160 | not confirmed |
| 2026-12-19 12:53-13:10 | `build-02` (`sess_c9295c17b40179eb`), `claude-sonnet-5-5` | `prompts/build/02-workflow-porter.md` | 26, per Tirion | 17m 05s, 79 tool calls. Ended `incomplete`: its `npm test` could not pass inside the sandbox (4 `ps` tests). Claude's rerun: 265/265; real `ms` run with the stand-in Porter parked in 82 s | not confirmed |
| 2026-12-19 13:16-13:18 | `build-02b` (`sess_13eb592ad8e6c94c`), `claude-sonnet-5-5` | `prompts/build/02b-followups.md` | 17, per Tirion | 2m 20s. First-reply limit, `.DS_Store`, 4 Sonar findings. Claude's rerun: 272/272 | not confirmed |
| 2026-12-19 15:52-15:55 | `build-03` (`sess_871999a51af7a4aa`), `claude-sonnet-5-5` | `prompts/build/03-watchmen-report.md` | none | Stopped after 2m 31s, 28 tool calls: Claude allowance used up (`quota exhausted`, reset 16:40). Resumed at 18:14 | not confirmed |
| 2026-12-19 18:14-18:16 | `build-03` resumed (`sess_871999a51af7a4aa`), `claude-sonnet-5-5` | `prompts/build/03-watchmen-report.md` | none | Stopped by the owner after 1m 35s, 19 tool calls (SIGTERM). Build 03 is not built yet | not confirmed |
| 2026-12-19 18:41-18:46 | `build-03b-a` (`sess_f4e2f0622658bd4c`), `claude-sonnet-5-5` | `prompts/build/03b-a-logs.md` | 16: `src/` (9), `test/` (4), `.gitignore`, `moonrust.config.json` (+ new `src/tools/omegaLog.ts`) | 4m 54s, 20 tool calls. Live Porter logs, `omega-events.jsonl`, heartbeat fields, budget 25200. Claude's rerun outside the sandbox: typecheck passes, 282/282, 91.5% lines | yes, from 18:43 |
| 2026-12-19 18:52-19:03 | `build-03b-b` (`sess_ea8557b6a67222aa`), `claude-sonnet-5-5` | `prompts/build/03b-b-viewer.md` | `src/show/`, `src/tools/shotLog.ts`, `scripts/`, 3 tests, `package.json`, `.gitignore` | 10m 27s, 25 tool calls. Viewer, `show`, `shots` with pane text, `timelapse`. Claude's rerun: typecheck passes, 319/319; real `tmux`: four labelled panes, process tree shown | no |

Test runs on 2026-12-19 used a fake local model server to check session behaviour. They produced no product code.

## SonarQube fix rounds

| Date | After build | Open before | Fixed by Tirion | Open after | Gate |
| --- | --- | --- | --- | --- | --- |
| 2026-12-19 | build-01 | 3 | 3 | 0 | ERROR → OK ("Sonar way", coverage 97.4%) |
| 2026-12-19 | build-02 | 4 | 4 | 0 | ERROR → OK (coverage 85.1%) |
| 2026-12-19 | build-03b-a | 0 | 0 | 0 | OK (coverage 86.1%) |

## Running a build session

Start screen recording first.

Build sessions run on `claude_code` (`claude-sonnet-5-5`, approved by the owner 2026-12-19) from a private Tirion home, so `~/.tirion` is not changed.

```sh
source ../.toolchain/env.sh          # from the repo root
export TIRION_HOME=$PWD/../.tirion-build
mkdir -p $TIRION_HOME/config && cp config/build-tirion-settings.toml $TIRION_HOME/config/user-settings.toml
tirion --access auto --no-subagents --prompt @prompts/build/01-spine.md --session-id build-01 --resume-existing
```

For the video, run `tirion` (the interactive app) in the same shell and paste the prompt.

## Running a Sonar round

After the build is committed, pushed and analysed:

```sh
K=$(sed -n 's/^sonar.projectKey=//p' sonar-project.properties)
mkdir -p scratch/sonar
curl -s "https://sonarcloud.io/api/issues/search?componentKeys=$K&resolved=false&ps=500" > scratch/sonar/issues.json
curl -s "https://sonarcloud.io/api/hotspots/search?projectKey=$K&status=TO_REVIEW" > scratch/sonar/hotspots.json
curl -s "https://sonarcloud.io/api/qualitygates/project_status?projectKey=$K" > scratch/sonar/gate.json
TIRION_HOME=$PWD/../.tirion-build tirion --access auto --no-subagents --prompt @prompts/build/05-sonar-fix.md --session-id sonar-01 --resume-existing
```

These URLs work without a token for this public project (used 2026-12-19).
