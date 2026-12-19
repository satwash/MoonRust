# What a headless Tirion lets the model do outside its sandbox, 2026-12-19 (Tirion 0.5.0.983, macOS)

A fake local model made each tool call in a throwaway git repo and tried to write outside it. Headless (`--prompt -`), no one to approve anything, online (with `TIRION_OFFLINE=1` escalation is refused anyway, so that setting hides the problem).

| The model asks for | `--access workspace` (also the default) | `auto`, reviewer may approve nothing | With a `PreToolUse` hook exiting 2 |
| --- | --- | --- | --- |
| Plain shell command writing outside | blocked | blocked | blocked |
| `shell` with `sandbox_permissions: require_escalated` | **written, no sandbox** | blocked | blocked |
| `shell` with `sandbox_write_paths` | **written** | **written** | blocked |
| `write_file` to an outside path | **written** | **written** | blocked |
| `apply_patch` to an outside path | **written** | not run | blocked |

- Also: `sandbox_permissions: with_network` was refused under the default.
- `--access manual` refuses escalation but also refuses ordinary in-repo commands.
- A hook that exits **1** is ignored and the call goes ahead. Only exit 2 blocks.
- Hook input: `tool_name` is `Bash` (`command`, `sandbox_permissions`, `sandbox_write_paths`), `Write` (`file_path`; also used for patches), `Edit` (`file_path`, a delete), `read_slice` (`path`), `Grep` (`path`), `Glob`. `then_run` arrives as its own `Bash` call.

Seen in a real run too: in build 01 Tirion's model asked to run the tests outside the sandbox (for `/bin/ps`) and was allowed without a prompt.

## Appendix: provider errors and model switching (same day, fake model server)

| Case | What Tirion 0.5.0.983 did |
| --- | --- |
| Always 503 or 429 | Retries by itself, at first with no wait: 24 requests in 50 s, still going. Each prints `tirion: provider retry <n>, <kind>, retrying …` on stderr |
| 503 until `--timeout 20` | `outcome.status` `cancelled`, `exit_code` 143; `error` says the limit ended it "while the provider was being retried" and quotes the last refusal |
| Empty reply | 6 requests, then `outcome` `incomplete`, reason `recovery_exhausted`, exit 1 |
| Resumed session with `--config-set fallback` | **Model not changed** |
| Resumed session with `--build-base-model <m>` | Model changed |

Not tested: whether Tirion ever gives up on 503 by itself, or a request that never answers.
