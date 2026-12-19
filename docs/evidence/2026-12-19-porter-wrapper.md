# Porter wrapper check, 2026-12-19 (Tirion 0.5.0.983)

A fake local model told Tirion (offline, headless) to run one shell command in a throwaway copy of the `ms` crate. A stand-in `rust-anything` script sat in a folder outside the workspace, first on `PATH`; it tried to append to a log in its parent folder, then exited 1.

| Check | Observed |
| --- | --- |
| `command -v rust-anything` in Tirion's shell | the stand-in |
| Same in `bash -lc` | the stand-in |
| `PATH` head | a Tirion folder, then the stand-in's folder, then the toolchain |
| Stand-in appends to a log outside the workspace (`.porter-home/`) | denied: `Operation not permitted` |
| Direct shell write outside the workspace | denied |

So the refusal log goes inside the workspace, in the crate's `.rust-anything/`. Writing to `CARGO_HOME` is allowed (see `2026-12-19-porter-sandbox.md`), hence the check on `$CARGO_HOME/config*`.
