//! The phone's endpoint as Fireflies starts it, with this build's own binary
//! (crates/iroh-link's tests use stand-ins): `serve` must run as the CLI in
//! every start path and from every file the binary is installed as (the
//! build's `herdr-app`, the bundle's `Fireflies`, a `fireflies` link). By
//! its own file name the binary is the window, which answers `iroh` with
//! "unknown argument": what an endpoint started by launchd from the window
//! did until the job named it `fireflies`.
//!
//! launchd itself is played by the test (a stand-in `launchctl` whose
//! kickstart the test answers by running the written plist the way launchd
//! does: `Program`, `ProgramArguments`, its environment only). Every run has
//! its own HOME and app home, relay off, everything on 127.0.0.1.
#![cfg(all(unix, feature = "iroh"))]

use fireflies_iroh::launch::{How, start, stop};
use fireflies_iroh::pairing::Config;
use fireflies_iroh::store::Store;
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

struct Scratch {
    dir: PathBuf,
}

impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("fireflies-iroh-start-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for sub in ["home", "bin", "Fireflies.app/Contents/MacOS"] {
            std::fs::create_dir_all(dir.join(sub)).unwrap();
        }
        Scratch { dir }
    }

    /// The files this binary is run as: the build's own, the bundle's
    /// (a hard link where the folders share a disk), a `fireflies` link.
    fn exes(&self) -> Vec<(&'static str, PathBuf)> {
        let built = PathBuf::from(env!("CARGO_BIN_EXE_herdr-app"));
        let bundle = self.dir.join("Fireflies.app/Contents/MacOS/Fireflies");
        if std::fs::hard_link(&built, &bundle).is_err() {
            std::os::unix::fs::symlink(&built, &bundle).unwrap();
        }
        let link = self.dir.join("bin/fireflies");
        std::os::unix::fs::symlink(&built, &link).unwrap();
        vec![("herdr-app", built), ("Fireflies.app", bundle), ("a fireflies link", link)]
    }

    fn command(&self, exe: &Path, app: &Path) -> Command {
        let mut cmd = Command::new(exe);
        let home = self.dir.join("home");
        cmd.env("HOME", &home)
            .env("HERDR_APP_HOME", app)
            .env("XDG_CONFIG_HOME", home.join(".config"))
            .env("XDG_CACHE_HOME", home.join(".cache"))
            .env("XDG_STATE_HOME", home.join(".local/state"))
            .env("XDG_DATA_HOME", home.join(".local/share"))
            .env("FIREFLIES_IROH_LAUNCH", "direct")
            .stdin(Stdio::null());
        cmd
    }

    /// settings.json's `iroh` in an app home of its own.
    fn app(&self, name: &str, iroh: serde_json::Value) -> PathBuf {
        let app = self.dir.join(name);
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("settings.json"), serde_json::json!({ "iroh": iroh }).to_string()).unwrap();
        app
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// A port nothing listens on.
fn closed_port() -> std::net::SocketAddr {
    std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap()
}

/// An sshd stand-in: it says its version and nothing more.
fn banner() -> std::net::SocketAddr {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = l.local_addr().unwrap();
    std::thread::spawn(move || {
        for mut c in l.incoming().flatten() {
            use std::io::Write as _;
            let _ = c.write_all(b"SSH-2.0-OpenSSH_9.9 stand-in\r\n");
        }
    });
    addr
}

/// A process's command line as `ps` sees it (its argv[0] first).
fn args_of(pid: u32) -> String {
    let out = Command::new("ps").args(["-o", "args=", "-p", &pid.to_string()]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

#[test]
fn the_binary_is_the_cli_by_the_name_fireflies_whatever_its_file() {
    let s = Scratch::new("name");
    let app = s.app("app", serde_json::json!({"relay": "off"}));
    for (what, exe) in s.exes() {
        let out = s.command(&exe, &app).arg0("fireflies").args(["iroh", "status", "--json"]).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success(), "{what}: {}{}", text, String::from_utf8_lossy(&out.stderr));
        let v: serde_json::Value = serde_json::from_str(text.trim()).unwrap_or_else(|e| panic!("{what}: {e}: {text}"));
        assert_eq!(v["enabled"], true, "{what}: {v}");
    }
    // By its own name, the window: what the plist's job got before.
    let built = Path::new(env!("CARGO_BIN_EXE_herdr-app"));
    let out = s.command(built, &app).args(["iroh", "serve"]).output().unwrap();
    assert_eq!(out.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&out.stderr).contains("unknown argument \"iroh\""));
}

/// launchd played by the test: once the stand-in launchctl is kicked, the
/// plist runs as launchd runs it (`Program` with `ProgramArguments` as its
/// argv, its environment and nothing else, output to `StandardOutPath`).
struct Launchd {
    launchctl: PathBuf,
    job: std::thread::JoinHandle<Option<std::process::Child>>,
}

impl Launchd {
    fn new(dir: &Path, store: &Store) -> Launchd {
        std::fs::create_dir_all(dir).unwrap();
        let kicked = dir.join("kicked");
        let launchctl = dir.join("launchctl");
        std::fs::write(&launchctl, format!("#!/bin/sh\ncase \"$1\" in kickstart) : > '{}';; esac\n", kicked.display())).unwrap();
        std::fs::set_permissions(&launchctl, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let plist = store.dir().join("serve.plist");
        let job = std::thread::spawn(move || {
            let until = Instant::now() + Duration::from_secs(20);
            while !kicked.exists() {
                if Instant::now() > until {
                    return None;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            let out = Command::new("plutil").args(["-convert", "json", "-o", "-"]).arg(&plist).output().unwrap();
            let job: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
            let argv: Vec<&str> = job["ProgramArguments"].as_array().unwrap().iter().map(|a| a.as_str().unwrap()).collect();
            let log = std::fs::OpenOptions::new().append(true).create(true).open(job["StandardOutPath"].as_str().unwrap()).unwrap();
            let mut cmd = Command::new(job["Program"].as_str().unwrap());
            cmd.arg0(argv[0]).args(&argv[1..]).env_clear().env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin");
            for (k, v) in job["EnvironmentVariables"].as_object().unwrap() {
                cmd.env(k, v.as_str().unwrap());
            }
            cmd.stdin(Stdio::null()).stdout(log.try_clone().unwrap()).stderr(log).process_group(0);
            Some(cmd.spawn().unwrap())
        });
        Launchd { launchctl, job }
    }
}

/// The started `serve` from every file and both ways (the window's launchd
/// job, the direct process): it comes up as `fireflies iroh serve …`.
#[test]
fn a_started_endpoint_runs_as_the_cli_from_every_file_and_way() {
    let s = Scratch::new("ways");
    let ways: &[&str] = if cfg!(target_os = "macos") { &["direct", "launchd"] } else { &["direct"] };
    for (what, exe) in s.exes() {
        for way in ways {
            let app = s.dir.join(format!("app-{}-{way}", what.replace(' ', "-")));
            let store = Store::in_app_home(&app);
            // An open code keeps a `--while-paired` serve up until it is stopped.
            store.new_code(Duration::from_secs(60)).unwrap();
            let setting = serde_json::json!({"relay": "off", "ssh": closed_port().to_string(), "bind": "127.0.0.1:0"});
            let mut config = Config::from_setting(Some(&setting)).unwrap();
            config.exe = Some(exe.clone());
            config.env = vec![("HOME".into(), s.dir.join("home").display().to_string())];
            let launchd = (*way == "launchd").then(|| Launchd::new(&s.dir.join(format!("launchd-{}", what.replace(' ', "-"))), &store));
            let how = match &launchd {
                Some(l) => How::Launchd { launchctl: l.launchctl.clone() },
                None => How::Direct,
            };
            let program = config.program(&store).unwrap();
            let started = start(&store, &program, &how, Duration::from_secs(30));
            let log = std::fs::read_to_string(store.dir().join("serve.log")).unwrap_or_default();
            assert!(matches!(started, Ok(true)), "{what}, {way}: {started:?}\nserve.log:\n{log}");
            let status = store.status().expect("its status");
            let args = args_of(status.pid);
            assert!(args.starts_with("fireflies iroh serve --while-paired "), "{what}, {way}: {args}");
            assert!(stop(&store), "{what}, {way}: stopped");
            if let Some(l) = launchd {
                let _ = l.job.join().unwrap().map(|mut c| c.wait());
            }
        }
    }
}

/// `fireflies iroh pair --start --json` from this binary: the endpoint it
/// starts comes up (the card's QR), and one that cannot (its UDP port taken)
/// is said at once with serve.log's lines (the card's "did not start").
#[test]
fn the_pairing_starts_the_endpoint_or_says_why_not() {
    let s = Scratch::new("pair");
    let (_, exe) = s.exes().into_iter().next().unwrap();
    let ssh = banner();

    let app = s.app("app-up", serde_json::json!({"relay": "off", "ssh": ssh.to_string(), "bind": "127.0.0.1:0", "lan": "off"}));
    let out = s.command(&exe, &app).arg0("fireflies").args(["iroh", "pair", "--start", "--json", "--minutes", "1"]).output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout);
    let line: serde_json::Value = serde_json::from_str(text.trim()).unwrap_or_else(|e| panic!("{e}: {text}{}", String::from_utf8_lossy(&out.stderr)));
    assert_eq!(line["state"], "open", "{line}");
    assert_eq!(line["started"], true, "{line}");
    let store = Store::in_app_home(&app);
    let status = store.status().expect("serving");
    assert!(args_of(status.pid).starts_with("fireflies iroh serve --while-paired "), "{}", args_of(status.pid));
    let stopped = s.command(&exe, &app).arg0("fireflies").args(["iroh", "stop"]).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&stopped.stdout).trim(), "stopped");

    let taken = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let port = taken.local_addr().unwrap();
    let app = s.app("app-taken", serde_json::json!({"relay": "off", "ssh": ssh.to_string(), "bind": port.to_string(), "lan": "off"}));
    let begun = Instant::now();
    let out = s.command(&exe, &app).arg0("fireflies").args(["iroh", "pair", "--start", "--json", "--minutes", "1"]).output().unwrap();
    assert!(begun.elapsed() < Duration::from_secs(10), "said at once: {:?}", begun.elapsed());
    assert_eq!(out.status.code(), Some(1));
    let text = String::from_utf8_lossy(&out.stdout);
    let line: serde_json::Value = serde_json::from_str(text.trim()).unwrap_or_else(|e| panic!("{e}: {text}"));
    assert_eq!(line["state"], "not-started", "{line}");
    assert!(line["why"].as_str().unwrap().starts_with("it ended at once"), "{line}");
    let tail = line["tail"].as_array().unwrap();
    assert!(!tail.is_empty(), "{line}");
    let store = Store::in_app_home(&app);
    assert_eq!(store.pending_codes(), 0, "the code closed");
    assert_eq!(line["log"], store.dir().join("serve.log").display().to_string());
    // The same in a terminal: the error, with the log's lines.
    let out = s.command(&exe, &app).arg0("fireflies").args(["iroh", "pair", "--start", "--no-qr"]).output().unwrap();
    let err = String::from_utf8_lossy(&out.stderr);
    assert_eq!(out.status.code(), Some(1), "{err}");
    assert!(err.contains("the iroh endpoint did not start: it ended at once"), "{err}");
    drop(taken);
}
