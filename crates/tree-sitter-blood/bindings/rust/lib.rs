//! Blood's tree-sitter grammar and its highlights query, as the crates.io grammars export theirs.

use tree_sitter_language::LanguageFn;

unsafe extern "C" {
    fn tree_sitter_blood() -> *const ();
}

pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_blood) };

pub const HIGHLIGHTS_QUERY: &str = include_str!("../../queries/highlights.scm");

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
