//! gifbox engine: sources as config, taste from history, edits, generation.

#![allow(clippy::chunks_exact_to_as_chunks)] // 4-byte pixel loops read clearer than as_chunks

pub mod clip;
pub mod defs;
pub mod edit;
pub mod engine;
pub mod env;
pub mod error;
pub mod generate;
pub mod http;
pub mod ideas;
pub mod sources;
pub mod store;
pub mod taste;
pub mod tmpl;

pub use engine::{Check, Dirs, Engine, Hit, Level, SearchOpts, SearchOut, Skipped};
pub use env::Env;
pub use error::{Error, Result};
pub use store::Gif;

use sha2::{Digest, Sha256};

pub fn sha_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Stable 16-hex id from parts.
pub fn id_of(parts: &[&str]) -> String {
    sha_hex(parts.join("\u{1f}").as_bytes())[..16].to_string()
}
