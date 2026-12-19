Port one unit to Rust. Unit: `{{unit}}` (attempt {{attempt}} of {{lastAttempt}}).

- Original (read only, this is the specification): `{{originalFiles}}`
- Crate: `{{crateDir}}`. Implement the stubs in `src/port.rs`. Keep the signatures already there unless one cannot express the recorded behaviour (for example, a `String` argument where the original gets `undefined` and throws its own error).
- Recorded behaviour: `{{crateDir}}/cases.jsonl`. You may read it to understand the behaviour. Every case must match exactly, including thrown errors. Your Rust code must not read the recording at runtime.

Before writing, read `port.rs` and `port/` if present: an interrupted earlier run may have left them partly written.

You may edit only `src/port.rs`, files under `src/port/`, and `[dependencies]` in `Cargo.toml`. Do not touch anything else: not the originals, the recordings, `recorded-from.json`, the bindings, or any settings file.

After changing a signature in `port.rs` (`serde_json::Value` takes any value), run `rust-anything refresh {{crateDir}}`: it regenerates the bindings and the language wrapper. Never edit those files yourself; the pipeline regenerates them before it verifies.

There is no network. Do not add new crates. Run cargo with `--offline`.

You may check your work as often as you like:

```sh
rust-anything refresh {{crateDir}}   # only after changing a signature
rust-anything build {{crateDir}}
rust-anything diff {{crateDir}} --json
```

Use no other rust-anything commands or flags: the `rust-anything` on your `PATH` refuses and logs anything else. Do not call another copy of it, and do not create `.cargo/` or `rust-toolchain` files. The pipeline verifies again after you finish, and its result is the one that counts.

The port is rejected if it: contains recorded outputs as literals or lookup tables; reads the recording or runs the original; starts a process or prints output; uses `unsafe`; uses `allow(` or `#[expect(`; panics or unwraps where the original throws; or is more than 3 times the original's size plus 50 lines. It is also checked on fresh inputs that are not in the recording, so implement the behaviour, not the cases.

Match JavaScript semantics where they differ from Rust: string lengths and indexes are UTF-16 units, number formatting, rounding, and case-insensitive regex rules.

{{failure}}
