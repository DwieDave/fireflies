//! A login popup opened as a tab keeps talking to the page that opened it
//! (WebKit engine). A fake identity provider on loopback, two origins on two
//! ports: an app page whose login button opens a popup, and provider pages
//! for each way a popup hands its result back:
//!
//! - a: `opener.postMessage` from the provider's page, then `window.close()`
//! - b: a redirect back to the app's origin; the opener polls `popup.closed`
//!   and reads `popup.location`, then closes the popup itself
//! - c: a redirect back to the app's origin, which tells the opener on a
//!   `BroadcastChannel`, then `window.close()`
//! - d: a `rel=noopener` link: the tab has no opener (and stays without one)
//! - e: a `window.open` with no user gesture: blocked, no tab at all
//! - g: a popup that closes itself before its tab took its view: it goes,
//!   and its page sees it closed
//! - f: the opener's tab closes while its popup is open: the popup's tab
//!   stays and keeps working
//!
//! The test plays the browser mod: it makes the opener's view with
//! `macos::ensure` as the mod's tab does, opens a tab for each `web.newTab`
//! (with its `popup` token, as the mod does), and disposes a tab on its
//! `web.close`. A click is `evaluateJavaScript`, which WebKit runs as a user
//! gesture. No window: the views sit in a plain view, off screen (no
//! NSApplication, no NSWindow).
//!
//! The run is a one-shot launchd job (`main` says why) with its own HOME
//! (CFFIXED_USER_HOME): the persistent store the mod uses (`persist: true`)
//! lands in a folder that goes after the run.

#[cfg(not(target_os = "macos"))]
fn main() {
    println!("popup: macOS only");
}

#[cfg(target_os = "macos")]
fn main() {
    mac::main();
}

#[cfg(target_os = "macos")]
#[path = "popup/common.rs"]
mod common;

#[cfg(target_os = "macos")]
mod mac {
    use super::common::{self, Engine, Harness};
    use objc2_foundation::NSString;
    use std::time::{Duration, Instant};

    /// WebKit runs `evaluateJavaScript` as a user gesture.
    fn click(h: &Harness, _key: &str, host: usize, script: &str) {
        let web = h.web_view(host);
        unsafe { web.evaluateJavaScript_completionHandler(&NSString::from_str(script), None) };
    }

    fn run() {
        common::run(Engine { kind: "web", click });
    }

    pub fn main() {
        if std::env::var_os("FF_POPUP_TEST_HOME").is_some() {
            run();
            return;
        }
        // A WKWebView makes its process an app for LaunchServices (it gets an
        // ASN), and an app that ends takes its launchd coalition with it
        // (the coalition of the terminal it ran in: Developer's core and
        // agents). So the run is a one-shot launchd job, a coalition of its
        // own, with a HOME of its own for WebKit's store; this process waits
        // for it and prints what it printed. /private/tmp: the boot drive, whatever TMPDIR says.
        let home = std::path::PathBuf::from(format!("/private/tmp/ff-popup-test-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let out = home.join("out.txt");
        let label = format!("dev.fireflies.native-view.popup-test.{}", std::process::id());
        let plist = home.join(format!("{label}.plist"));
        // A copy on the boot drive: a launchd job may not open a binary on
        // an external volume (target/ on one waits for a privacy prompt).
        let exe = home.join("popup-run");
        std::fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
        std::fs::write(&plist, format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>{label}</string>
<key>ProgramArguments</key><array><string>{exe}</string></array>
<key>EnvironmentVariables</key><dict>
<key>CFFIXED_USER_HOME</key><string>{home}</string>
<key>FF_POPUP_TEST_HOME</key><string>{home}</string>
</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><false/>
<key>StandardOutPath</key><string>{out}</string>
<key>StandardErrorPath</key><string>{out}</string>
</dict></plist>"#,
            exe = esc(&exe.to_string_lossy()),
            home = esc(&home.to_string_lossy()),
            out = esc(&out.to_string_lossy()),
        )).unwrap();
        let uid = String::from_utf8(std::process::Command::new("/usr/bin/id").arg("-u").output().unwrap().stdout).unwrap();
        let domain = format!("gui/{}", uid.trim());
        let target = format!("{domain}/{label}");
        let launchctl = |args: &[&str]| std::process::Command::new("/bin/launchctl").args(args).output().unwrap();
        let booted = launchctl(&["bootstrap", &domain, &plist.to_string_lossy()]);
        assert!(booted.status.success(), "launchctl bootstrap: {}", String::from_utf8_lossy(&booted.stderr));
        let until = Instant::now() + Duration::from_secs(300);
        let mut code = None;
        while Instant::now() < until {
            std::thread::sleep(Duration::from_millis(500));
            let p = String::from_utf8_lossy(&launchctl(&["print", &target]).stdout).into_owned();
            if p.contains("state = running") {
                continue;
            }
            code = p.lines().find_map(|l| l.trim().strip_prefix("last exit code = ").map(|c| c.trim().parse::<i32>().unwrap_or(1)));
            if code.is_some() {
                break;
            }
        }
        launchctl(&["bootout", &target]);
        print!("{}", std::fs::read_to_string(&out).unwrap_or_default());
        let _ = std::fs::remove_dir_all(&home);
        match code {
            Some(0) => {}
            Some(c) => std::process::exit(c),
            None => {
                println!("popup: the run did not end in 300 s");
                std::process::exit(1);
            }
        }
    }
}
