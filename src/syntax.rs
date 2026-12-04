//! Syntax colors from tree-sitter: the code editor's highlighter and
//! `herdr.highlight` / `languageOf`. Their code is the crate
//! `fireflies-syntax` (crates/syntax), so an embedding app (the iOS app,
//! docs/ios-submodule.md) answers its mods with the desktop's own grammars,
//! queries and capture names.

pub use fireflies_syntax::*;
