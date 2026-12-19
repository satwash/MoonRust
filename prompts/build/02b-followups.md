# Build 2b: two fixes, then the SonarQube round

Read `docs/ARCHITECTURE.md` first.

1. **A model that never answers** must not use up the whole `porter.timeoutSeconds`. If Tirion has printed no `tool:` line `porter.firstReplySeconds` (180) after it started, stop it and treat the call as a provider error. Add the field to the config and its loader. A run that has already made a tool call is not affected. Test with a fake Porter that stays silent, using a very small limit.
2. **`.DS_Store`** files (macOS creates them when a folder is opened) are ignored by the guard, except inside a crate's `src/`. Add tests for both sides.

Then follow `prompts/build/05-sonar-fix.md`.
