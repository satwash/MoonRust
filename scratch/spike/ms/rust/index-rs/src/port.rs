//! The Rust port of `src/index.ts`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

/// Port of `ms` (`src/index.ts:50`).
pub fn ms(
    value: serde_json::Value,
    options: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let _ = (&value, &options);
    unimplemented!("port `ms` from src/index.ts")
}

/// Port of `parse` (`src/index.ts:71`).
pub fn parse(str: String) -> Result<f64, String> {
    let _ = &str;
    unimplemented!("port `parse` from src/index.ts")
}

/// Port of `parseStrict` (`src/index.ts:156`).
pub fn parse_strict(value: String) -> Result<f64, String> {
    let _ = &value;
    unimplemented!("port `parseStrict` from src/index.ts")
}

/// Port of `format` (`src/index.ts:225`).
pub fn format(ms: f64, options: Option<serde_json::Value>) -> Result<String, String> {
    let _ = (&ms, &options);
    unimplemented!("port `format` from src/index.ts")
}
