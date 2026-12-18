# Porter sandbox check, 2026-12-19 (Tirion 0.5.0.983, rust-anything 6.1.0)

A fake local model told Tirion to run one shell command in a throwaway copy of the `ms` crate. Env: `HOME`, `PATH`, `TIRION_HOME`, `GEMINI_API_KEY` (dummy), `CARGO_HOME`, `RUSTUP_HOME`, plus the fake server's key and `TIRION_OFFLINE=1`. Summary of terminal output.

| Check | Observed |
| --- | --- |
| `--prompt @prompts/p.md` with `-C <repo>` | The file's text reached the model |
| `CARGO_HOME`, `RUSTUP_HOME`, `GEMINI_API_KEY` visible to the shell | Yes |
| `rust-anything build` inside the sandbox | Exit 0 (crates already fetched) |
| `rust-anything diff --json` | Ran: total 1193, passed 0 (stubs) |
| Network from the shell | Blocked |
| Writing to `CARGO_HOME` (outside the workspace) | Allowed |
| Command longer than 10 s | Tirion moves it to a background task and delivers the result later |
| Files written by `build` and `diff`, outside build outputs | None |
| Files written by `gate`, outside build outputs | `rust/audit.jsonl` |
