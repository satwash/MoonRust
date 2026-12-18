# Tirion session log

Every Tirion session that writes product code is logged here: date, session id, prompt, files touched, outcome, and whether the screen was recorded.

| Date | Session | Prompt | Files touched | Outcome | Recorded |
| --- | --- | --- | --- | --- | --- |
| | | | | No product session yet (waiting for a model). | |

Test runs on 2026-12-19 used a fake local model server to check session behaviour. They produced no product code.

## SonarQube fix rounds

| Date | After build | Open before | Fixed by Tirion | Open after | Gate |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Running a build session

Start screen recording first.

```sh
source ../.toolchain/env.sh          # from the repo root
tirion --prompt @prompts/build/01-spine.md --session-id build-01 --resume-existing
```

For the video, run `tirion` (the interactive app) instead and paste the prompt.

## Running a Sonar round

After the build is committed, pushed and analysed:

```sh
K=$(sed -n 's/^sonar.projectKey=//p' sonar-project.properties)
mkdir -p scratch/sonar
curl -s "https://sonarcloud.io/api/issues/search?componentKeys=$K&resolved=false&ps=500" > scratch/sonar/issues.json
curl -s "https://sonarcloud.io/api/hotspots/search?projectKey=$K&status=TO_REVIEW" > scratch/sonar/hotspots.json
curl -s "https://sonarcloud.io/api/qualitygates/project_status?projectKey=$K" > scratch/sonar/gate.json
tirion --prompt @prompts/build/05-sonar-fix.md --session-id sonar-01 --resume-existing
```

These URLs work without a token for a public project; not yet tried, since the project does not exist.
