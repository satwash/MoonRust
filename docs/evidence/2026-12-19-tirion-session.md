# Tirion 0.5.0.983 session behaviour, 2026-12-19

Offline runs against a fake OpenAI-compatible server on localhost, with a separate `HOME` and `TIRION_HOME`. No real model was used. This is a summary of terminal output, not a raw log.

| Check | Observed |
| --- | --- |
| `--session-id porter-ms-a1 --resume-existing`, run twice | Same session `sess_58099a96c069ad11` both times; history grew from 8 to 11 messages |
| `hide_from_agent = ["websearch","webfetch"]` removed | System prompt offers `webfetch` and `websearch` as on-demand tools |
| Setting present | Neither appears in the system prompt or tool list |
| `kill -9` while the first model request hung | No Tirion process left; rerun exit 0; the killed prompt is **not** in the resumed history |
| `kill -9` after a `write_file` call, during the next request | Rerun exit 0; history has the prompt, the call and its result; the file is still on disk |
| Started in a subfolder of a git repo | Workspace was the repo root; the repo's `CLAUDE.md` was loaded |

Not yet checked: how a real model behaves, and whether the shell sandbox lets `cargo` write to a `CARGO_HOME` outside the workspace.
