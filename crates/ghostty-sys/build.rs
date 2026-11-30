//! Builds libghostty-vt from vendor/ghostty with Zig and generates bindings from its headers.
//!
//! `GHOSTTY_VT_PREFIX`, when set, names a prefix that already holds the static
//! library (`lib/libghostty-vt.a`) and its headers (`include/ghostty/vt.h`), the
//! layout `zig build --prefix` installs: then Zig is not run and that archive is
//! linked. An embedding build (docs/ios-submodule.md) uses it to build and cache
//! the library once per target outside cargo.

use std::path::PathBuf;
use std::process::Command;

// Zig builds for the machine it runs on unless told otherwise: its CPU's
// newest instructions, which crash older CPUs, and never another target's.
fn zig_target(target: &str) -> &'static str {
    match target {
        "x86_64-unknown-linux-gnu" => "x86_64-linux-gnu",
        "aarch64-unknown-linux-gnu" => "aarch64-linux-gnu",
        "x86_64-apple-darwin" => "x86_64-macos",
        "aarch64-apple-darwin" => "aarch64-macos",
        "x86_64-pc-windows-msvc" => "x86_64-windows-msvc",
        "aarch64-pc-windows-msvc" => "aarch64-windows-msvc",
        "aarch64-apple-ios" => "aarch64-ios",
        "aarch64-apple-ios-sim" => "aarch64-ios-simulator",
        other => panic!("ghostty-sys: no Zig target for {other}"),
    }
}

fn main() {
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    println!("cargo:rerun-if-env-changed=GHOSTTY_VT_PREFIX");
    let (prefix, include) = match std::env::var_os("GHOSTTY_VT_PREFIX") {
        Some(prefix) => {
            let prefix = PathBuf::from(prefix);
            println!("cargo:rerun-if-changed={}", prefix.join("lib").display());
            let include = prefix.join("include");
            (prefix, include)
        }
        None => {
            let src = ghostty_source();
            (build_with_zig(&src, &out), src.join("include"))
        }
    };

    // Only the static archive in the search path, so the linker can't pick the shared one.
    let lib = out.join("lib");
    std::fs::create_dir_all(&lib).unwrap();
    let (built, linked) = if msvc {
        ("lib/ghostty-vt-static.lib", "ghostty-vt.lib")
    } else {
        ("lib/libghostty-vt.a", "libghostty-vt.a")
    };
    std::fs::copy(prefix.join(built), lib.join(linked))
        .unwrap_or_else(|e| panic!("ghostty-sys: {} missing: {e}", prefix.join(built).display()));
    println!("cargo:rustc-link-search=native={}", lib.display());
    println!("cargo:rustc-link-lib=static=ghostty-vt");

    bindings(&include, &out);
}

/// The Ghostty checkout (the `vendor/ghostty` submodule).
fn ghostty_source() -> PathBuf {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let src = manifest
        .join("../../vendor/ghostty")
        .canonicalize()
        .expect("vendor/ghostty missing: run `git submodule update --init --depth 1`");
    // Windows' canonical form is `\\?\C:\...`, which clang can't resolve includes against.
    PathBuf::from(src.to_string_lossy().trim_start_matches(r"\\?\").to_owned())
}

/// Runs `zig build` for the target into `OUT_DIR/zig-out` and returns that prefix.
fn build_with_zig(src: &std::path::Path, out: &std::path::Path) -> PathBuf {
    // Watched by a path relative to this crate, not an absolute one: cargo keeps the
    // printed text, so an absolute path makes a target/ copied into another
    // checkout (a worktree seeded from a built one) stale and rebuilds all of it.
    for path in ["src", "build.zig", "build.zig.zon", "include"] {
        println!("cargo:rerun-if-changed=../../vendor/ghostty/{path}");
    }
    println!("cargo:rerun-if-env-changed=ZIG");

    let zig = std::env::var("ZIG").unwrap_or_else(|_| "zig".into());
    let status = Command::new(&zig)
        .current_dir(src)
        // Only the static library is linked. Ghostty builds the xcframework whenever it finds
        // xcodebuild, and with only the Command Line Tools /usr/bin/xcodebuild exists but fails.
        .args(["build", "-Demit-lib-vt", "-Demit-xcframework=false", "-Doptimize=ReleaseFast"])
        .arg(format!("-Dtarget={}", zig_target(&std::env::var("TARGET").unwrap())))
        .arg("--prefix")
        .arg(out.join("zig-out"))
        .arg("--cache-dir")
        .arg(out.join("zig-cache"))
        .status()
        .unwrap_or_else(|e| panic!("cannot run {zig:?} (Zig 0.16 required): {e}"));
    assert!(status.success(), "zig build of libghostty-vt failed: {status}");
    out.join("zig-out")
}

/// Generates `OUT_DIR/bindings.rs` from `include/ghostty/vt.h`.
fn bindings(include: &std::path::Path, out: &std::path::Path) {
    let zig = std::env::var("ZIG").unwrap_or_else(|_| "zig".into());
    // libclang without a full clang install lacks its builtin headers; Zig ships the same ones.
    let zig_lib = || {
        let zig_env = Command::new(&zig).arg("env").output().expect("zig env");
        String::from_utf8_lossy(&zig_env.stdout)
            .lines()
            .find_map(|l| l.trim().strip_prefix(".lib_dir = \""))
            .and_then(|l| l.strip_suffix("\","))
            .expect("zig env has no lib_dir")
            .to_owned()
    };

    let mut builder = bindgen::Builder::default()
        .header(include.join("ghostty/vt.h").to_string_lossy())
        .clang_arg(format!("-I{}", include.display()));
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "macos" {
        // Apple's libclang has its builtin headers but needs the SDK for the C
        // library (Zig's builtin headers clash with it there).
        if let Ok(sdk) = Command::new("xcrun").args(["--show-sdk-path"]).output() {
            builder = builder.clang_arg(format!("-isysroot{}", String::from_utf8_lossy(&sdk.stdout).trim()));
        }
    } else if target_os == "ios" {
        // The header is parsed for the iOS target: its SDK and triple, the
        // simulator's when the target's ABI is `sim`.
        let simulator = std::env::var("CARGO_CFG_TARGET_ABI").as_deref() == Ok("sim");
        let (sdk, suffix) = if simulator { ("iphonesimulator", "-simulator") } else { ("iphoneos", "") };
        println!("cargo:rerun-if-env-changed=IPHONEOS_DEPLOYMENT_TARGET");
        let version = std::env::var("IPHONEOS_DEPLOYMENT_TARGET").unwrap_or_else(|_| "17.0".into());
        let sysroot = Command::new("xcrun").args(["--sdk", sdk, "--show-sdk-path"]).output().expect("xcrun");
        builder = builder
            .clang_arg(format!("--target=arm64-apple-ios{version}{suffix}"))
            .clang_arg(format!("-isysroot{}", String::from_utf8_lossy(&sysroot.stdout).trim()));
    } else if Command::new("clang").arg("--version").output().is_err() {
        // With a clang installed, bindgen asks it for its own builtin headers,
        // which match its libclang; Zig's newer ones break older ones (Ubuntu
        // 22.04's clang 14 can't parse them).
        builder = builder.clang_arg(format!("-isystem{}/include", zig_lib()));
    }
    builder
        .allowlist_function("ghostty_.*")
        .allowlist_type("Ghostty.*")
        .allowlist_var("GHOSTTY_.*")
        .prepend_enum_name(false)
        .derive_default(true)
        .layout_tests(false)
        .generate()
        .expect("bindgen failed on ghostty/vt.h")
        .write_to_file(out.join("bindings.rs"))
        .unwrap();
}
