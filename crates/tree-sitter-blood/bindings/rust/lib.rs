//! Blood's tree-sitter grammar and its highlights query, as the crates.io grammars export theirs.

use tree_sitter_language::LanguageFn;

unsafe extern "C" {
    fn tree_sitter_blood() -> *const ();
}

pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_blood) };

/// For a reader that takes a node's earliest pattern: our additions, upstream's
/// query, and last a plain name for what stands in a string's `${…}` (it would
/// take the string's color).
pub const HIGHLIGHTS_QUERY: &str = concat!(
    include_str!("../../queries/highlights-extra.scm"),
    include_str!("../../queries/highlights.scm"),
    "\n(path_segment (identifier) @variable)\n",
);

#[cfg(test)]
mod tests {
    #[test]
    fn the_grammar_loads_and_parses() {
        let mut parser = tree_sitter::Parser::new();
        parser.set_language(&super::LANGUAGE.into()).expect("an ABI the tree-sitter crate loads");
        let tree = parser.parse("pub fn twice(n: u64) -> u64 { n * 2 }\n", None).unwrap();
        assert!(!tree.root_node().has_error(), "{}", tree.root_node().to_sexp());
    }
}
