//! Where Chromium's framework and helper apps live, and whether its
//! processes can run in CEF's macOS sandbox there. Plain file work, no CEF:
//! the app (crate::chromium), its helper executable (`fireflies-cef-helper`,
//! also the installers' tool) and the tests share it, in every build.
//!
//! Two layouts:
//!
//! - **Bundled**: `Fireflies.app/Contents/Frameworks/` holds the framework and
//!   the helper apps, put there when the app is built or installed
//!   (`fireflies-cef-helper --fireflies-bundle`, `bundle_into`). CEF's own
//!   layout: its processes run in the sandbox.
//! - **Downloaded**: `<app home>/chromium/<version>/Fireflies Chromium.app/Contents/Frameworks/`
//!   (crate::cef_install, Settings → Web). Runs without the sandbox, and says
//!   why (`sandbox_verdict`).
//!
//! Why the layout decides: the seatbelt profile Chromium gives a helper lets
//! it read only the browser process's main bundle (`bundle-path`, filled
//! from `NSBundle.mainBundle` of the app) and its own executable. CEF's
//! `main_bundle_path` setting doesn't change that bundle (it only names the
//! outer one the processes meet by), so a framework outside the app can't be
//! loaded by a sandboxed helper. docs/security.md has the whole story.

use std::path::{Path, PathBuf};

pub const FRAMEWORK: &str = "Chromium Embedded Framework.framework";
/// The framework's binary, inside `FRAMEWORK`.
pub const FRAMEWORK_BINARY: &str = "Chromium Embedded Framework";
/// The library a helper sandboxes itself with before it loads the framework.
pub const SANDBOX_LIBRARY: &str = "Libraries/libcef_sandbox.dylib";

/// The helper apps' names, as Chromium looks for them beside the framework:
/// `<HELPER_BASE>.app`, `<HELPER_BASE> (GPU).app`, … Its processes find the
/// helper by `browser_subprocess_path` and pick the variant by its suffix.
pub const HELPER_BASE: &str = "Fireflies Helper";
pub const HELPER_SUFFIXES: [&str; 5] = ["", " (GPU)", " (Renderer)", " (Plugin)", " (Alerts)"];

/// The switch Chromium launches a sandboxed helper with (`sandbox/mac/seatbelt_exec.cc`).
pub const SEATBELT_CLIENT: &str = "--seatbelt-client=";

/// The installers' mode of the helper executable (never a Chromium switch).
pub const BUNDLE_SWITCH: &str = "--fireflies-bundle";
/// The helper's mode that loads the framework once and quits (crate::chromium::preload).
pub const PRELOAD_SWITCH: &str = "--fireflies-preload";

/// The `.app` an executable at `…/X.app/Contents/MacOS/<exe>` belongs to.
pub fn app_bundle_of(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let app = contents.parent()?;
    let named = |p: &Path, n: &str| p.file_name().is_some_and(|f| f == n);
    (named(macos, "MacOS") && named(contents, "Contents") && app.extension().is_some_and(|e| e == "app")).then(|| app.to_path_buf())
}

/// `Contents/Frameworks` of `app` when it holds Chromium (the framework and
/// the base helper app): the bundled layout.
pub fn bundled_frameworks(app: &Path) -> Option<PathBuf> {
    let dir = app.join("Contents").join("Frameworks");
    (dir.join(FRAMEWORK).join(FRAMEWORK_BINARY).is_file() && helper_exe(&dir, "").is_file()).then_some(dir)
}

/// A helper app's executable in `frameworks`.
pub fn helper_exe(frameworks: &Path, suffix: &str) -> PathBuf {
    let name = format!("{HELPER_BASE}{suffix}");
    frameworks.join(format!("{name}.app")).join("Contents").join("MacOS").join(name)
}

/// A helper variant's bundle identifier: `<id>.helper`, `<id>.helper.gpu`, …
pub fn helper_bundle_id(base: &str, suffix: &str) -> String {
    match suffix.trim_matches([' ', '(', ')']).to_ascii_lowercase() {
        s if s.is_empty() => format!("{base}.helper"),
        s => format!("{base}.helper.{s}"),
    }
}

fn xml(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// A helper app's Info.plist.
pub fn helper_info_plist(name: &str, id: &str, version: &str) -> String {
    let (name, id, version) = (xml(name), xml(id), xml(version));
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
    <key>CFBundleExecutable</key><string>{name}</string>
    <key>CFBundleIdentifier</key><string>{id}</string>
    <key>CFBundleName</key><string>{name}</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>{version}</string>
    <key>LSUIElement</key><true/>
    <key>LSFileQuarantineEnabled</key><false/>
    <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
</dict></plist>
"#
    )
}

/// The downloaded layout's outer bundle's Info.plist: a bundle with no
/// executable, only an identifier Chromium's processes meet by.
pub fn outer_info_plist(id: &str) -> String {
    let id = xml(id);
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
    <key>CFBundleIdentifier</key><string>{id}</string>
    <key>CFBundleName</key><string>Fireflies Chromium</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>LSUIElement</key><true/>
</dict></plist>
"#
    )
}

/// Writes the five helper apps into `frameworks` from the helper executable
/// `src`: each a copy of it with its own Info.plist. A helper that already
/// matches `src` byte for byte stays (an update rewrites them all).
pub fn write_helpers(frameworks: &Path, src: &Path, bundle_id: &str, version: &str) -> Result<(), String> {
    let bytes = std::fs::read(src).map_err(|e| format!("the helper {}: {e}", src.display()))?;
    for suffix in HELPER_SUFFIXES {
        let name = format!("{HELPER_BASE}{suffix}");
        let exe = helper_exe(frameworks, suffix);
        let contents = exe.parent().and_then(Path::parent).ok_or("helper path")?.to_path_buf();
        let plist = helper_info_plist(&name, &helper_bundle_id(bundle_id, suffix), version);
        if std::fs::read(&exe).is_ok_and(|b| b == bytes) && std::fs::read_to_string(contents.join("Info.plist")).is_ok_and(|p| p == plist) {
            continue;
        }
        std::fs::create_dir_all(contents.join("MacOS")).map_err(|e| format!("helper folder: {e}"))?;
        let tmp = exe.with_extension("new");
        std::fs::write(&tmp, &bytes).map_err(|e| format!("helper: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755)).map_err(|e| format!("helper: {e}"))?;
        }
        std::fs::rename(&tmp, &exe).map_err(|e| format!("helper: {e}"))?;
        std::fs::write(contents.join("Info.plist"), plist).map_err(|e| format!("helper: {e}"))?;
    }
    Ok(())
}

/// Copies a folder, keeping symbolic links as links and permissions as they are.
pub fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    let meta = std::fs::symlink_metadata(from).map_err(|e| format!("{}: {e}", from.display()))?;
    if meta.file_type().is_symlink() {
        let target = std::fs::read_link(from).map_err(|e| format!("{}: {e}", from.display()))?;
        #[cfg(unix)]
        return std::os::unix::fs::symlink(&target, to).map_err(|e| format!("{}: {e}", to.display()));
        #[cfg(not(unix))]
        return Err(format!("{}: a link to {} (not copied here)", from.display(), target.display()));
    }
    if meta.is_dir() {
        std::fs::create_dir_all(to).map_err(|e| format!("{}: {e}", to.display()))?;
        let entries = std::fs::read_dir(from).map_err(|e| format!("{}: {e}", from.display()))?;
        for e in entries {
            let e = e.map_err(|e| format!("{}: {e}", from.display()))?;
            copy_tree(&e.path(), &to.join(e.file_name()))?;
        }
        std::fs::set_permissions(to, meta.permissions()).map_err(|e| format!("{}: {e}", to.display()))?;
        return Ok(());
    }
    std::fs::copy(from, to).map(|_| ()).map_err(|e| format!("{}: {e}", to.display()))
}

/// The bundle identifier in an XML Info.plist (`CFBundleIdentifier`).
pub fn plist_bundle_id(plist: &str) -> Option<String> {
    let rest = &plist[plist.find("<key>CFBundleIdentifier</key>")? + "<key>CFBundleIdentifier</key>".len()..];
    let rest = rest.trim_start().strip_prefix("<string>")?;
    let id = rest[..rest.find("</string>")?].trim();
    (!id.is_empty()).then(|| id.to_owned())
}

/// Puts Chromium into an app bundle (the bundled layout): the framework from
/// `framework` (a CEF build's `Chromium Embedded Framework.framework`) and
/// the helper apps made from `helper`, in `<app>/Contents/Frameworks`. The
/// helpers' identifiers derive from the app's (`bundle_id`, else its
/// Info.plist's). Run before the app is signed. Returns the Frameworks folder.
pub fn bundle_into(app: &Path, framework: &Path, helper: &Path, bundle_id: Option<&str>, version: &str) -> Result<PathBuf, String> {
    if !framework.join(FRAMEWORK_BINARY).is_file() {
        return Err(format!("{} is not a CEF framework (no {FRAMEWORK_BINARY} in it)", framework.display()));
    }
    let id = match bundle_id {
        Some(id) => id.to_owned(),
        None => {
            let plist = app.join("Contents").join("Info.plist");
            let text = std::fs::read_to_string(&plist).map_err(|e| format!("{}: {e} (give the bundle identifier as the last argument)", plist.display()))?;
            plist_bundle_id(&text).ok_or_else(|| format!("{} names no CFBundleIdentifier (give it as the last argument)", plist.display()))?
        }
    };
    let dir = app.join("Contents").join("Frameworks");
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let dest = dir.join(FRAMEWORK);
    if std::fs::symlink_metadata(&dest).is_ok() {
        let gone = if dest.is_dir() && !std::fs::symlink_metadata(&dest).is_ok_and(|m| m.file_type().is_symlink()) { std::fs::remove_dir_all(&dest) } else { std::fs::remove_file(&dest) };
        gone.map_err(|e| format!("{}: {e}", dest.display()))?;
    }
    copy_tree(framework, &dest)?;
    write_helpers(&dir, helper, &id, version)?;
    Ok(dir)
}

/// Whether Chromium's helpers can run in the sandbox with this layout:
/// `main_bundle` is the app's main bundle (what the sandbox profile lets a
/// helper read), `framework` the framework folder, `helper` the base
/// helper's executable. `Err` says why not, in words for the log.
pub fn sandbox_verdict(main_bundle: Option<&Path>, framework: &Path, helper: &Path) -> Result<(), String> {
    let main = main_bundle.ok_or("the app has no main bundle")?;
    let real = |p: &Path| std::fs::canonicalize(p).map_err(|e| format!("{}: {e}", p.display()));
    let (main, fw, helper) = (real(main)?, real(framework)?, real(helper)?);
    if !fw.join(SANDBOX_LIBRARY).is_file() {
        return Err(format!("the framework in {} has no {SANDBOX_LIBRARY}", fw.display()));
    }
    for (what, p) in [("framework", &fw), ("helper", &helper)] {
        if !p.starts_with(&main) {
            return Err(format!(
                "its {what} ({}) is outside the app ({}), and macOS's sandbox lets Chromium's helpers read only the app; a build with Chromium inside the app runs it sandboxed (docs/security.md)",
                p.display(),
                main.display()
            ));
        }
    }
    Ok(())
}

/// Set to anything: Chromium starts without its sandbox (a way out if the
/// sandbox ever breaks pages; the log says it).
pub const NO_SANDBOX_ENV: &str = "FIREFLIES_CHROMIUM_NO_SANDBOX";

/// A sandboxed start not yet seen to come up, in Chromium's home folder:
/// written before Chromium starts with the sandbox, removed once it has run
/// a while. Found at the next start, it means the last one died (Chromium
/// ends the app when its GPU process can't start): Chromium then starts
/// without the sandbox and says so.
pub const SANDBOX_TRIAL: &str = "sandbox-trial";

/// `sandbox_verdict`, after the two ways out: the environment switch, and a
/// trial file the last sandboxed start left behind.
pub fn sandbox_choice(main_bundle: Option<&Path>, framework: &Path, helper: &Path, trial: Option<&Path>, no_sandbox_env: bool) -> Result<(), String> {
    if no_sandbox_env {
        return Err(format!("{NO_SANDBOX_ENV} is set"));
    }
    if let Some(t) = trial.filter(|t| t.exists()) {
        return Err(format!("the last sandboxed start didn't come up; delete {} to try the sandbox again", t.display()));
    }
    sandbox_verdict(main_bundle, framework, helper)
}

/// This running app's bundled layout, if it has one: `(app, Frameworks)`.
pub fn this_app_bundled() -> Option<(PathBuf, PathBuf)> {
    let exe = std::env::current_exe().ok()?;
    // Resolved: the app may run through a link (a nix profile's bin/fireflies).
    let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
    let app = app_bundle_of(&exe)?;
    let frameworks = bundled_frameworks(&app)?;
    Some((app, frameworks))
}

/// Whether Chromium asked this helper to sandbox itself (`--seatbelt-client=<fd>`).
pub fn seatbelt_requested<S: AsRef<str>>(args: &[S]) -> bool {
    args.iter().skip(1).any(|a| a.as_ref().starts_with(SEATBELT_CLIENT))
}

/// The sandbox library a helper at `exe` loads: `../../..` from its
/// `Contents/MacOS` is the Frameworks folder the framework sits in.
pub fn sandbox_library_for_helper(exe: &Path) -> Option<PathBuf> {
    let frameworks = exe.parent()?.parent()?.parent()?.parent()?;
    Some(frameworks.join(FRAMEWORK).join(SANDBOX_LIBRARY))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ff-cef-layout-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// A stand-in framework: its binary and the sandbox library.
    fn fake_framework(at: &Path) -> PathBuf {
        let fw = at.join(FRAMEWORK);
        std::fs::create_dir_all(fw.join("Libraries")).unwrap();
        std::fs::create_dir_all(fw.join("Resources")).unwrap();
        std::fs::write(fw.join(FRAMEWORK_BINARY), b"framework").unwrap();
        std::fs::write(fw.join(SANDBOX_LIBRARY), b"sandbox").unwrap();
        std::fs::write(fw.join("Resources").join("icudtl.dat"), b"icu").unwrap();
        fw
    }

    #[test]
    fn the_app_bundle_of_an_executable() {
        assert_eq!(app_bundle_of(Path::new("/A/Fireflies.app/Contents/MacOS/Fireflies")), Some(PathBuf::from("/A/Fireflies.app")));
        assert_eq!(app_bundle_of(Path::new("/A/target/debug/herdr-app")), None);
        assert_eq!(app_bundle_of(Path::new("/A/Fireflies/Contents/MacOS/Fireflies")), None);
        assert_eq!(app_bundle_of(Path::new("/A/X.app/Contents/Resources/Fireflies")), None);
    }

    #[test]
    fn helper_paths_and_identifiers_follow_chromiums_names() {
        let f = Path::new("/A/Fireflies.app/Contents/Frameworks");
        assert_eq!(helper_exe(f, ""), PathBuf::from("/A/Fireflies.app/Contents/Frameworks/Fireflies Helper.app/Contents/MacOS/Fireflies Helper"));
        assert_eq!(helper_exe(f, " (GPU)"), PathBuf::from("/A/Fireflies.app/Contents/Frameworks/Fireflies Helper (GPU).app/Contents/MacOS/Fireflies Helper (GPU)"));
        assert_eq!(helper_bundle_id("dev.herdr.app", ""), "dev.herdr.app.helper");
        assert_eq!(helper_bundle_id("dev.herdr.app", " (Renderer)"), "dev.herdr.app.helper.renderer");
        assert_eq!(
            sandbox_library_for_helper(&helper_exe(f, " (Renderer)")),
            Some(PathBuf::from("/A/Fireflies.app/Contents/Frameworks/Chromium Embedded Framework.framework/Libraries/libcef_sandbox.dylib"))
        );
    }

    #[test]
    fn a_helper_knows_when_chromium_asks_for_the_sandbox() {
        assert!(seatbelt_requested(&["helper", "--type=renderer", "--seatbelt-client=17"]));
        assert!(!seatbelt_requested(&["helper", "--type=renderer", "--no-sandbox"]));
        // argv[0] is the program, never a switch.
        assert!(!seatbelt_requested(&["--seatbelt-client=3"]));
    }

    #[test]
    fn writes_the_five_helpers_and_keeps_them_when_unchanged() {
        let d = temp("helpers");
        let src = d.join("fireflies-cef-helper");
        std::fs::write(&src, b"helper v1").unwrap();
        let fw = d.join("Frameworks");
        write_helpers(&fw, &src, "dev.herdr.app", "156.0.30").unwrap();
        for s in HELPER_SUFFIXES {
            let exe = helper_exe(&fw, s);
            assert_eq!(std::fs::read(&exe).unwrap(), b"helper v1");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(std::fs::metadata(&exe).unwrap().permissions().mode() & 0o777, 0o755);
            }
            let plist = std::fs::read_to_string(exe.parent().unwrap().parent().unwrap().join("Info.plist")).unwrap();
            assert!(plist.contains(&format!("<string>{}</string>", helper_bundle_id("dev.herdr.app", s))), "{plist}");
            assert!(plist.contains(&format!("<key>CFBundleExecutable</key><string>{HELPER_BASE}{s}</string>")));
        }
        let before = std::fs::metadata(helper_exe(&fw, "")).unwrap().modified().unwrap();
        write_helpers(&fw, &src, "dev.herdr.app", "156.0.30").unwrap();
        assert_eq!(std::fs::metadata(helper_exe(&fw, "")).unwrap().modified().unwrap(), before, "an unchanged helper isn't rewritten");
        std::fs::write(&src, b"helper v2").unwrap();
        write_helpers(&fw, &src, "dev.herdr.app", "156.0.30").unwrap();
        assert_eq!(std::fs::read(helper_exe(&fw, " (Alerts)")).unwrap(), b"helper v2", "an update rewrites them");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn reads_the_bundle_identifier_of_an_info_plist() {
        let p = "<plist><dict>\n  <key>CFBundleExecutable</key><string>Fireflies</string>\n  <key>CFBundleIdentifier</key>\n  <string>dev.herdr.app</string></dict></plist>";
        assert_eq!(plist_bundle_id(p).as_deref(), Some("dev.herdr.app"));
        assert_eq!(plist_bundle_id("<plist><dict></dict></plist>"), None);
        assert_eq!(plist_bundle_id("<key>CFBundleIdentifier</key><string> </string>"), None);
    }

    #[test]
    fn bundles_chromium_into_an_app() {
        let d = temp("bundle");
        let src = fake_framework(&d.join("cef"));
        let helper = d.join("fireflies-cef-helper");
        std::fs::write(&helper, b"helper").unwrap();
        let app = d.join("Fireflies.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        std::fs::write(app.join("Contents/MacOS/Fireflies"), b"app").unwrap();
        std::fs::write(app.join("Contents/Info.plist"), helper_info_plist("Fireflies", "dev.herdr.app", "1")).unwrap();
        let dir = bundle_into(&app, &src, &helper, None, "156.0.30").unwrap();
        assert_eq!(dir, app.join("Contents/Frameworks"));
        assert_eq!(bundled_frameworks(&app), Some(dir.clone()));
        assert_eq!(std::fs::read(dir.join(FRAMEWORK).join("Resources/icudtl.dat")).unwrap(), b"icu");
        let plist = std::fs::read_to_string(dir.join("Fireflies Helper (GPU).app/Contents/Info.plist")).unwrap();
        assert!(plist.contains("dev.herdr.app.helper.gpu"), "{plist}");
        // Again, over the first: the old framework goes, the new one comes.
        std::fs::write(src.join("Resources/icudtl.dat"), b"icu 2").unwrap();
        bundle_into(&app, &src, &helper, Some("dev.other"), "156.0.30").unwrap();
        assert_eq!(std::fs::read(dir.join(FRAMEWORK).join("Resources/icudtl.dat")).unwrap(), b"icu 2");
        assert!(std::fs::read_to_string(dir.join("Fireflies Helper.app/Contents/Info.plist")).unwrap().contains("dev.other.helper"));
        // Not a framework: refused, nothing touched.
        let err = bundle_into(&app, &d, &helper, None, "1").unwrap_err();
        assert!(err.contains("is not a CEF framework"), "{err}");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    #[cfg(unix)]
    fn copies_links_as_links() {
        let d = temp("links");
        std::fs::create_dir_all(d.join("a/Versions/A")).unwrap();
        std::fs::write(d.join("a/Versions/A/bin"), b"x").unwrap();
        std::os::unix::fs::symlink("A", d.join("a/Versions/Current")).unwrap();
        copy_tree(&d.join("a"), &d.join("b")).unwrap();
        assert_eq!(std::fs::read_link(d.join("b/Versions/Current")).unwrap(), PathBuf::from("A"));
        assert_eq!(std::fs::read(d.join("b/Versions/Current/bin")).unwrap(), b"x");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn the_sandbox_needs_chromium_inside_the_app() {
        let d = temp("verdict");
        // Bundled: framework and helper inside the app.
        let app = d.join("Fireflies.app");
        let fw = fake_framework(&app.join("Contents/Frameworks"));
        let helper = d.join("h");
        std::fs::write(&helper, b"h").unwrap();
        write_helpers(&app.join("Contents/Frameworks"), &helper, "dev.herdr.app", "1").unwrap();
        let inside = helper_exe(&app.join("Contents/Frameworks"), "");
        assert_eq!(sandbox_verdict(Some(&app), &fw, &inside), Ok(()));
        // Downloaded: outside the app.
        let data = d.join("data/Fireflies Chromium.app/Contents/Frameworks");
        let out_fw = fake_framework(&data);
        write_helpers(&data, &helper, "dev.herdr.app.chromium", "1").unwrap();
        let err = sandbox_verdict(Some(&app), &out_fw, &helper_exe(&data, "")).unwrap_err();
        assert!(err.contains("framework") && err.contains("outside the app"), "{err}");
        // A helper outside, framework inside.
        let err = sandbox_verdict(Some(&app), &fw, &helper_exe(&data, "")).unwrap_err();
        assert!(err.contains("helper"), "{err}");
        // Paths are compared resolved: a link to the app counts as the app.
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&app, d.join("Link.app")).unwrap();
            assert_eq!(sandbox_verdict(Some(&d.join("Link.app")), &fw, &inside), Ok(()));
        }
        // A framework with no sandbox library.
        std::fs::remove_file(fw.join(SANDBOX_LIBRARY)).unwrap();
        assert!(sandbox_verdict(Some(&app), &fw, &inside).unwrap_err().contains("libcef_sandbox"));
        assert!(sandbox_verdict(None, &fw, &inside).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn the_ways_out_of_the_sandbox_say_why() {
        let d = temp("choice");
        let app = d.join("Fireflies.app");
        let frameworks = app.join("Contents/Frameworks");
        let fw = fake_framework(&frameworks);
        let src = d.join("h");
        std::fs::write(&src, b"h").unwrap();
        write_helpers(&frameworks, &src, "dev.herdr.app", "1").unwrap();
        let helper = helper_exe(&frameworks, "");
        let trial = d.join(SANDBOX_TRIAL);
        assert_eq!(sandbox_choice(Some(&app), &fw, &helper, Some(&trial), false), Ok(()));
        assert!(sandbox_choice(Some(&app), &fw, &helper, Some(&trial), true).unwrap_err().contains(NO_SANDBOX_ENV));
        std::fs::write(&trial, b"").unwrap();
        let err = sandbox_choice(Some(&app), &fw, &helper, Some(&trial), false).unwrap_err();
        assert!(err.contains("didn't come up") && err.contains(SANDBOX_TRIAL), "{err}");
        let _ = std::fs::remove_dir_all(&d);
    }
}
