# Let the Porter change signatures the supported way

For Tirion. A small session: read only what you need and end with at most 8 lines. Write tests; `npm run typecheck` and `npm test` must pass with no new Sonar findings. The tests that call `/bin/ps` fail inside your sandbox; that is known.

## 1. Allow `rust-anything refresh`

In a real run the port stopped at 1174 of 1193 cases and could not go further. The rest need another argument type (`parse(undefined)` must throw the source's `Error`, but `parse(str: String)` fails in the generated binding first). The stub says: after changing a signature, run `rust-anything refresh`. Our wrapper refuses that command.

- The Porter wrapper passes `refresh <crate>` too, for this unit's crate, with no other argument or flag (`--batch` and `--no-batch` stay refused).
- The spine does not trust what is in the bindings: `verify-n` runs `rust-anything refresh <crate>` itself, through `runRustAnything`, before the build, so that they are always what the tool generates from `port.rs`. Add `refresh` to `rustAnything.allowedCommands`.
- The guard must accept the files `refresh` rewrites and nothing else new. Find out which they are from a real crate, not by guessing.
- Update `prompts/porter.md` and `docs/ARCHITECTURE.md`: the Porter may change a signature in `port.rs` and then run `rust-anything refresh <crate>`; it still never edits the bindings.
- Check it on a copy of `../moonrust-targets` (the stubs are there): change `parse` to take `serde_json::Value`, run `refresh`, build, and show that the verify path accepts the result.

## 2. One SonarQube finding

`typescript:S8786`, `src/tools/porter.ts` line 22: a regular expression with super-linear backtracking. Simplify it; do not suppress the rule.
