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
| 2026-12-19 19:04-19:14 | `build-03b-c` (`sess_12c22522b7b2b97c`), `claude-sonnet-5-5` | `prompts/build/03b-c-plug.md` | `src/plug.ts`, `src/tools/plugVerdict.ts`, watchdog, porter and tests (15 files) | 9m 12s, 26 tool calls. `npm run plug`. Ended `incomplete` only on the sandbox `ps` tests. Claude's rerun: typecheck passes, 334/334; plug end to end with real `ps`: PASS (`docs/evidence/2026-12-19-plug-test/`) | no |
| 2026-12-19 19:18-19:21 | `build-06` (`sess_8f6e604204e0d634`), `claude-sonnet-5-5` | `prompts/build/06-followups.md` | `porterHook.ts`, `porter.ts`, `port.ts`, 3 tests, `ARCHITECTURE.md` | 2m 58s, 12 tool calls. Hook allows `Read`; used-up daily quota goes straight to the fallback; Sonar S2699. Claude's rerun: typecheck passes, 344/344 | no |
| 2026-12-19 19:23-19:37 | `build-03-fresh` (`sess_e86a48ec0299247a`), `claude-sonnet-5-5` | `prompts/build/03-watchmen-report.md` | `src/agents/`, `src/report/`, `graph.ts`, `report.ts` and more (16 files) | 14m 29s, 62 tool calls. Shift Lead, Reporter, call cap, `MORNING_REPORT.md`, viewer notes. Claude's rerun: typecheck passes, 360/360. Not yet run with real Gemini watchmen | no |
| 2026-12-19 19:39-19:46 | `build-07` (`sess_850a9a553ed8f925`), `claude-sonnet-5-5` | `prompts/build/07-refresh.md` | wrapper, guard, verify step, config, Porter prompt, architecture, 5 tests (12 files) | 7m 13s, 26 tool calls. `rust-anything refresh` allowed and run by the spine; Sonar S8786. Ended `incomplete` only on the sandbox `ps` tests. Claude's rerun: typecheck passes, 379/379 | no |
| 2026-12-19 19:47-20:01 | `build-03c` (`sess_2e5aed81d41c836f`), `claude-sonnet-5-5` | `prompts/build/03c-fill-the-night.md` | `src/workflow/fill.ts`, report, config, viewer and tests (22 files) | 14m 01s, 44 tool calls. Fill the night: fuzz, fix, re-bench, provider retry. Claude's rerun: typecheck passes, 392/392. Real `fuzz` not yet exercised by this code | no |
| 2026-12-19 20:35-20:38 | `build-08` (`sess_4f3e2f0d149227d7`), `claude-sonnet-5-5` | `prompts/build/08-proof-preflight-nightshift.md` | none | 3m 18s, 16 tool calls. Claude allowance used up (reset 23:10) | no |
| 2026-12-19 23:11-23:25 | `build-08` resumed, same session | same | `proof.ts`, `preflight.ts`, `pack.ts`, `nightshift.sh`, report, tests (19 files) | 13m 49s, 27 tool calls. Proof, preflight, one-command night, "worth it" column. Ended `incomplete` only on the sandbox `ps` tests. Claude's rerun: typecheck passes, 417/417. `nightshift` tested with fakes only | no |
| 2026-12-20 06:43-06:49 | `build-09-after-night` (`sess_f93065021017a7ff`), `claude-sonnet-5-5` | `prompts/build/09-after-night.md` | reporter, facts, morning report, `proof.ts`, `preflight.ts`, tests (9 files) | 5m 04s, 22 tool calls. Fixes from the first full night: S8786, Reporter's false porting time, proof listing only the last input. 424/424 tests outside the sandbox | yes |
| 2026-12-20 09:25-09:30 | `build-10-demo-app` (`sess_839c71253334e4f7`), `claude-sonnet-5-5` | `prompts/build/10-demo-app.md` | targets repo `demo/log-report/` (app, tests, Rust port, benchmark; 11 files) | 5m 14s, 39 tool calls. 867/867 cases, gate passed, 1.5x to 1.6x faster | no |

Test runs on 2026-12-19 used a fake local model server to check session behaviour. They produced no product code.

## Build 3c: fill the night (2026-12-19)

`prompts/build/03c-fill-the-night.md`. No real fill run on `ms`: it has no passing port (the live run ended PARKED at 1174/1193 and the stubs were restored), so the prompt says to skip it. Everything was tested with the stand-in Porter and a fake rust-anything; the real `rust-anything fuzz` was not run. The report's field names (`cases`, `failed`, `mismatches`) were read from the 6.1.0 binary's serializer, not from real output.

## SonarQube fix rounds

| Date | After build | Open before | Fixed by Tirion | Open after | Gate |
| --- | --- | --- | --- | --- | --- |
| 2026-12-19 | build-01 | 3 | 3 | 0 | ERROR → OK ("Sonar way", coverage 97.4%) |
| 2026-12-19 | build-02 | 4 | 4 | 0 | ERROR → OK (coverage 85.1%) |
| 2026-12-19 | build-03b-a | 0 | 0 | 0 | OK (coverage 86.1%) |
| 2026-12-20 | build-09 | 1 (S8786, `preflight.ts`) | 1 | 0 | OK (coverage 89.5%) |

## Build 3b session c: pull the plug, end to end (2026-12-19 19:12)

`bash scratch/plug-e2e.sh`: a short night in a throwaway copy of the project and of the targets repo (the live `ms` run was not touched), stand-in Porter, no model calls. The watchdog was started with `npm run night`; `npm run plug` killed it while the Porter was mid-port.

**Limit of this run:** Tirion's sandbox cannot start `/bin/ps`, so it used a stand-in `ps` fed by each night process writing down its own command line. The kill, pid files, restart, rust-anything and cargo were real. Not yet run with the real `ps`: `REAL_PS=1 bash scratch/plug-e2e.sh`. `show` (tmux) and `proof` were not run.

```
(stand-in ps)
copy: ~/Documents/POCs/MoonRust/scratch/plug-run-191154
--- npm run plug
█████████████████████████████████
██  PULLING THE PLUG 19:12:06  ██
█████████████████████████████████
0 MoonRust processes left
Press Enter to start the night again (npm run night)
waiting for the next ledger line
night 2026-12-19, ms attempt 1: back in 0.1 s
PASS: resumed, nothing redone
scratch/plug-e2e.sh: line 86: 80849 Killed: 9               npm run night > night.log 2>&1
--- plug exit 0
watchdog: night 2026-12-19: finished, 0 restarts
--- ledger
13:42:02 _watchdog shift-start a1 t1 started
13:42:04 ms start a1 t1 done
13:42:04 ms fetch a1 t1 done
13:42:06 _watchdog shift-start a2 t1 started
13:42:08 ms port-1 a1 t1 done
13:42:24 ms verify-1 a1 t1 failed
13:42:24 ms port-2 a2 t1 done
13:42:25 ms verify-2 a2 t1 failed
13:42:25 ms port-3 a3 t1 done
13:42:25 ms verify-3 a3 t1 parked
13:42:26 ms record a1 t1 parked
13:42:26 _watchdog shift-exit a2 t1 finished
--- porter-a1.log
19:12:04 === try: time 2026-12-19T13:42:04.640Z, model gemini-3.6-flash, session porter-2026-12-19-ms-a1, new ===
19:12:04 port.rs sha256 a8ea9abf21480f3b8cea9fe3681e802e1c2baa044907d9a7428935f999833ade
19:12:04 tool: read_slice, index.ts
19:12:04 tool: read_slice, port.rs
19:12:04 tool: apply_patch, port.rs
19:12:08 === try: time 2026-12-19T13:42:08.071Z, model gemini-3.6-flash, session porter-2026-12-19-ms-a1, resumed ===
19:12:08 port.rs sha256 21b82f4eeff217dc2c5b69376bc17fe6472f006f1c39571f4c38c919481c7c0c
19:12:08 tool: read_slice, index.ts
19:12:08 tool: read_slice, port.rs
19:12:08 tool: apply_patch, port.rs
--- plug json
{
  "variant": "live-demo",
  "ts": "2026-12-19T13:42:06.428Z",
  "ledgerLines": 3,
  "lastKey": "ms fetch 1 1",
  "portSha256": "21b82f4eeff217dc2c5b69376bc17fe6472f006f1c39571f4c38c919481c7c0c",
  "portLines": 37,
  "night": "2026-12-19",
  "unit": "ms",
  "attempt": 1,
  "sessionId": "porter-2026-12-19-ms-a1",
  "pids": { "watchdog": 80879, "shift": 80882, "porter": 80918 },
  "launchd": false,
  "left": [],
  "backSeconds": 0.1,
  "pass": true,
  "reasons": []
}
--- kill-test.jsonl lines: 1
--- npm run watch -- --once --pane omega (first lines)
MoonRust · waiting for a night · last night 2026-12-19: finished 19:12:26 (completed), ran 23s
report reserve MISSING · STOP file no · restarts 1
unit     step       attempt  try  model                    status
ms       record     1        1    -                        parked
ms: resumed at port-1, skipped 2 done steps
```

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
