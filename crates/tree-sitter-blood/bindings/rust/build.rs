// Paths stay relative to the crate: a copied target/ is then still fresh (CLAUDE.md).
fn main() {
    let mut c = cc::Build::new();
    c.include("src").warnings(false);
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        c.flag("-utf-8");
    }
    for file in ["src/parser.c", "src/scanner.c"] {
        c.file(file);
        println!("cargo:rerun-if-changed={file}");
    }
    c.compile("tree-sitter-blood");
}
