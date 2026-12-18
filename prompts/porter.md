Port one unit to Rust. Unit: `{{unit}}` (attempt {{attempt}} of 3).

- Original (read only, this is the specification): `{{originalFiles}}`
- Crate: `{{crateDir}}`. Implement the stubs in `src/port.rs`. Follow the signatures already there.
- Recorded behaviour: `{{crateDir}}/cases.jsonl`. Every case must match exactly, including thrown errors.

Before writing, read `port.rs` and `port/` if present: an interrupted earlier run may have left them partly written.

You may edit only `src/port.rs`, files under `src/port/`, and `[dependencies]` in `Cargo.toml`. Do not touch anything else: not the originals, the recordings, `recorded-from.json`, the bindings, or any settings file.

The port is rejected if it: contains recorded outputs as literals or looks them up; reads the recording or runs the original; starts a process or prints output; uses `unsafe`; panics or unwraps where the original throws; or is more than 3 times the original's size plus 50 lines. It is also checked on fresh inputs that are not in the recording, so implement the behaviour, not the cases.

Match JavaScript semantics where they differ from Rust: string lengths and indexes are UTF-16 units, number formatting, rounding, and case-insensitive regex rules.

The pipeline builds and verifies after you finish. You may run `cargo check` to catch compile errors.

{{failure}}
