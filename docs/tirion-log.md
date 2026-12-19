# Tirion session log

Every Tirion session that writes product code is logged here: date, session id, prompt, files touched, outcome, and whether the screen was recorded.

| Date | Session | Prompt | Files touched | Outcome | Recorded |
| --- | --- | --- | --- | --- | --- |
| 2026-12-19 12:20-12:28 | `build-01` (`sess_abf3c04d5e7b0e3d`), `claude-sonnet-5-5` | `prompts/build/01-spine.md` | 22: `src/` (10), `test/` (11), `.gitignore` | 8m 01s, 36 tool calls. Claude's rerun: typecheck passes, 160/160 tests, 99.2% lines. Ran the tests outside Tirion's sandbox (allowed without a prompt) | not confirmed |

Test runs on 2026-12-19 used a fake local model server to check session behaviour. They produced no product code.

## SonarQube fix rounds

| Date | After build | Open before | Fixed by Tirion | Open after | Gate |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Running a build session

Start screen recording first.

Build sessions run on `claude_code` (`claude-sonnet-5-5`, approved by the owner 2026-12-19) from a private Tirion home, so `~/.tirion` is not changed.

```sh
source ../.toolchain/env.sh          # from the repo root
export TIRION_HOME=$PWD/../.tirion-build
mkdir -p $TIRION_HOME/config && cp config/build-tirion-settings.toml $TIRION_HOME/config/user-settings.toml
tirion --prompt @prompts/build/01-spine.md --session-id build-01 --resume-existing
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
TIRION_HOME=$PWD/../.tirion-build tirion --prompt @prompts/build/05-sonar-fix.md --session-id sonar-01 --resume-existing
```

These URLs work without a token for a public project; not yet tried.
