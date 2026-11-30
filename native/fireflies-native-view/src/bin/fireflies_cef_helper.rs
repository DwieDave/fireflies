//! Chromium's helper process for Fireflies (GPU, renderer, plugin, alerts and
//! utility processes), copied into each `Fireflies Helper*.app` beside the
//! CEF framework (crate::cef_layout: inside the app, or in its data folder).
//!
//! Its other job, for the installers: `fireflies-cef-helper --fireflies-bundle
//! <App.app> <Chromium Embedded Framework.framework> [bundle id]` puts the
//! framework and the helper apps (made from this executable) into the app.
fn main() {
    #[cfg(target_os = "macos")]
    {
        use fireflies_native_view::cef_layout;
        let argv: Vec<String> = std::env::args().collect();
        if argv.get(1).map(String::as_str) == Some(cef_layout::BUNDLE_SWITCH) {
            std::process::exit(bundle(&argv[2..]));
        }
        // The first load of a framework file the system hasn't seen costs
        // seconds (its checks of a new 330 MB binary), later ones ms, in any
        // process: the app has this throwaway process pay it (crate::chromium::preload).
        if argv.get(1).map(String::as_str) == Some(cef_layout::PRELOAD_SWITCH) {
            let Some(lib) = argv.get(2) else { std::process::exit(2) };
            std::process::exit(if sandbox::preload(lib) { 0 } else { 1 });
        }
        let exe = std::env::current_exe().expect("helper path");
        // The sandbox first, as CEF's own helpers do: from here on this
        // process reads only what Chromium's seatbelt profile allows (the
        // app's bundle among it), the framework included.
        if let Err(e) = sandbox::enter(&exe, &argv) {
            eprintln!("fireflies-cef-helper: {e}");
            std::process::exit(1);
        }
        let args = cef::args::Args::new();
        // The framework sits beside the helper apps: ../../.. from Contents/MacOS.
        let loader = cef::library_loader::LibraryLoader::new(&exe, true);
        if !loader.load() {
            eprintln!("fireflies-cef-helper: can't load the Chromium framework");
            std::process::exit(1);
        }
        let _ = cef::api_hash(cef::sys::CEF_API_VERSION_LAST, 0);
        let code = cef::execute_process(Some(args.as_main_args()), None, std::ptr::null_mut());
        std::process::exit(code.max(0));
    }
}

/// `--fireflies-bundle <App.app> <framework> [bundle id]`: prints the
/// Frameworks folder it filled; 0 done, 1 failed, 2 wrong arguments.
#[cfg(target_os = "macos")]
fn bundle(args: &[String]) -> i32 {
    use fireflies_native_view::cef_layout;
    let [app, framework, rest @ ..] = args else {
        eprintln!("usage: fireflies-cef-helper {} <App.app> <Chromium Embedded Framework.framework> [bundle id]", cef_layout::BUNDLE_SWITCH);
        return 2;
    };
    let Some(helper) = std::env::current_exe().ok().map(|e| std::fs::canonicalize(&e).unwrap_or(e)) else {
        eprintln!("fireflies-cef-helper: can't find its own executable");
        return 1;
    };
    let version = fireflies_native_view::cef_install::CEF_VERSION.split('+').next().unwrap_or("0");
    match cef_layout::bundle_into(std::path::Path::new(app), std::path::Path::new(framework), &helper, rest.first().map(String::as_str), version) {
        Ok(dir) => {
            println!("{}", dir.display());
            0
        }
        Err(e) => {
            eprintln!("fireflies-cef-helper: {e}");
            1
        }
    }
}

/// CEF's `cef_sandbox_initialize` (libcef_sandbox.dylib, in the framework),
/// called the way CEF's own helpers call it (`CefScopedSandboxContext`).
#[cfg(target_os = "macos")]
mod sandbox {
    use std::ffi::{CString, c_char, c_int, c_void};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    unsafe extern "C" {
        fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        fn dlerror() -> *const c_char;
    }
    // <dlfcn.h> on macOS.
    const RTLD_LAZY: c_int = 0x1;
    const RTLD_LOCAL: c_int = 0x4;
    const RTLD_FIRST: c_int = 0x100;

    fn last_error() -> String {
        // SAFETY: dlerror returns a C string or null.
        let e = unsafe { dlerror() };
        if e.is_null() { "unknown error".into() } else { unsafe { std::ffi::CStr::from_ptr(e) }.to_string_lossy().into_owned() }
    }

    /// Loads a library and nothing else (`--fireflies-preload`).
    pub fn preload(lib: &str) -> bool {
        let Ok(path) = CString::new(lib) else { return false };
        // SAFETY: a path to a library; the process ends right after.
        !unsafe { dlopen(path.as_ptr(), RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST) }.is_null()
    }

    /// Applies the seatbelt profile Chromium sent (`--seatbelt-client=<fd>`).
    /// Nothing to do when it sent none (it runs this process unsandboxed).
    /// The library and its context stay for the life of the process.
    pub fn enter(exe: &Path, argv: &[String]) -> Result<(), String> {
        use fireflies_native_view::cef_layout;
        if !cef_layout::seatbelt_requested(argv) {
            return Ok(());
        }
        let lib = cef_layout::sandbox_library_for_helper(exe).ok_or("the helper is not inside a Frameworks folder")?;
        let path = CString::new(lib.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
        // SAFETY: a path to a library; the handle is never closed.
        let handle = unsafe { dlopen(path.as_ptr(), RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST) };
        if handle.is_null() {
            return Err(format!("Chromium asked for its sandbox, but {} doesn't load: {}", lib.display(), last_error()));
        }
        // SAFETY: a symbol name; checked for null below.
        let sym = unsafe { dlsym(handle, c"cef_sandbox_initialize".as_ptr()) };
        if sym.is_null() {
            return Err(format!("{} has no cef_sandbox_initialize: {}", lib.display(), last_error()));
        }
        // SAFETY: `void* cef_sandbox_initialize(int argc, char** argv)` (cef_sandbox_mac.h).
        let init: extern "C" fn(c_int, *mut *mut c_char) -> *mut c_void = unsafe { std::mem::transmute(sym) };
        let owned: Vec<CString> = argv.iter().map(|a| CString::new(a.as_bytes()).unwrap_or_default()).collect();
        let mut ptrs: Vec<*mut c_char> = owned.iter().map(|a| a.as_ptr().cast_mut()).collect();
        ptrs.push(std::ptr::null_mut());
        let context = init(owned.len() as c_int, ptrs.as_mut_ptr());
        // Its arguments outlive the call: CEF may keep pointers into them.
        std::mem::forget(owned);
        std::mem::forget(ptrs);
        if context.is_null() {
            return Err("the sandbox didn't start (libcef_sandbox's lines above say why)".into());
        }
        Ok(())
    }
}
