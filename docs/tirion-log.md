# Tirion session log

Every Tirion session that writes product code is logged here: date, session id, prompt, files touched, outcome, and whether the screen was recorded.

| Date | Session | Prompt | Files touched | Outcome | Recorded |
| --- | --- | --- | --- | --- | --- |
| | | | | No product session yet (waiting for a model key). | |

Test runs on 2026-12-19 used a fake local model server to check session behaviour. They produced no code.

## Running a build session

```sh
source ../.toolchain/env.sh          # from the repo root
tirion --prompt @prompts/build/01-spine.md --session-id build-01 --resume-existing
```

For the video, run `tirion` (the interactive app) instead and paste the prompt.
