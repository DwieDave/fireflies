//! Starting `serve` so it outlives whatever started it (the window, a
//! `fireflies pair` in a terminal), the way herdr-core starts itself: on
//! macOS a one-shot launchd job in the person's GUI session (not a login
//! item, not kept alive: it runs until it stops itself, and is gone at
//! logout), elsewhere a process in a process group of its own that ignores
//! hangups.
//!
//! The job is `<app home>/iroh/serve.plist`, label
//! `dev.fireflies.iroh.<8 hex of the folder's path>` (so a scratch home's
//! never meets the real one's); its output goes to `serve.log`. A second
//! start while one runs does nothing: `serve` holds `serve.lock`.

use crate::store::Store;
use anyhow::{Context as _, Result, bail};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// How to start it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum How {
    /// A one-shot job through this `launchctl` (macOS).
    Launchd { launchctl: PathBuf },
    /// A process in a new session, its output to `serve.log` (Linux, and
    /// proofs on macOS with `FIREFLIES_IROH_LAUNCH=direct`).
    Direct,
}

impl How {
    /// launchd on macOS, else a direct process; `FIREFLIES_IROH_LAUNCH=direct`
    /// chooses the direct one (scratch machines and proofs: no job in the
    /// person's launchd).
    pub fn for_this_system() -> How {
        if std::env::var("FIREFLIES_IROH_LAUNCH").is_ok_and(|v| v == "direct") || !cfg!(target_os = "macos") {
            How::Direct
        } else {
            How::Launchd { launchctl: PathBuf::from("/bin/launchctl") }
        }
    }
}

/// What to run: the program (this fireflies) and `serve`'s arguments.
#[derive(Clone, Debug)]
pub struct Program {
    pub exe: PathBuf,
    pub args: Vec<String>,
    /// Environment the job gets (launchd starts it with almost none).
    pub env: Vec<(String, String)>,
}

/// The launchd label for a store.
pub fn label(store: &Store) -> String {
    use sha2::Digest as _;
    let digest = sha2::Sha256::digest(store.dir().to_string_lossy().as_bytes());
    format!("dev.fireflies.iroh.{}", &crate::hex(&digest)[..8])
}

/// Starts `program` unless a `serve` runs on `store` already; waits up to
/// `wait` for its status. Ok(false): it was running.
pub fn start(store: &Store, program: &Program, how: &How, wait: Duration) -> Result<bool> {
    if store.serving() {
        return Ok(false);
    }
    std::fs::create_dir_all(store.dir()).with_context(|| format!("making {}", store.dir().display()))?;
    match how {
        How::Launchd { launchctl } => launchd(store, program, launchctl)?,
        How::Direct => direct(store, program)?,
    }
    let until = Instant::now() + wait;
    while Instant::now() < until {
        if store.status().is_some() {
            return Ok(true);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    bail!("the endpoint did not come up within {} s (see {})", wait.as_secs(), store.dir().join("serve.log").display())
}

/// Asks the running `serve` to stop (SIGTERM); whether one ran. Only a
/// `serve` that holds this folder's lock is signalled (a stale status file's
/// pid may belong to another program by now).
pub fn stop(store: &Store) -> bool {
    let Some(status) = store.status().filter(|_| store.serving()) else { return false };
    #[cfg(unix)]
    unsafe {
        libc::kill(status.pid as libc::pid_t, libc::SIGTERM);
    }
    #[cfg(not(unix))]
    let _ = status;
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until && store.serving() {
        std::thread::sleep(Duration::from_millis(100));
    }
    true
}

fn uid() -> u32 {
    #[cfg(unix)]
    return unsafe { libc::getuid() };
    #[cfg(not(unix))]
    0
}

fn launchd(store: &Store, program: &Program, launchctl: &Path) -> Result<()> {
    let label = label(store);
    let plist = store.dir().join("serve.plist");
    std::fs::write(&plist, plist_text(&label, program, &store.dir().join("serve.log"))).with_context(|| format!("writing {}", plist.display()))?;
    let domain = format!("gui/{}", uid());
    let target = format!("{domain}/{label}");
    // A job of an earlier start that has ended is still loaded: replace it
    // (its program or arguments may have changed).
    let _ = std::process::Command::new(launchctl).args(["bootout", &target]).output();
    let out = std::process::Command::new(launchctl).args(["bootstrap", &domain]).arg(&plist).output().context("running launchctl")?;
    if !out.status.success() {
        bail!("launchctl bootstrap: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    // One demand request starts it (RunAtLoad can be deferred at login).
    let out = std::process::Command::new(launchctl).args(["kickstart", &target]).output().context("running launchctl")?;
    if !out.status.success() {
        bail!("launchctl kickstart: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}

fn xml(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// The job: not kept alive, not run at load; started by kickstart.
pub fn plist_text(label: &str, program: &Program, log: &Path) -> String {
    let mut args = format!("    <string>{}</string>\n", xml(&program.exe.to_string_lossy()));
    for a in &program.args {
        args.push_str(&format!("    <string>{}</string>\n", xml(a)));
    }
    let mut env = String::new();
    for (k, v) in &program.env {
        env.push_str(&format!("    <key>{}</key><string>{}</string>\n", xml(k), xml(v)));
    }
    let log = xml(&log.to_string_lossy());
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
<plist version=\"1.0\">\n<dict>\n\
  <key>Label</key><string>{label}</string>\n\
  <key>ProgramArguments</key>\n  <array>\n{args}  </array>\n\
  <key>EnvironmentVariables</key>\n  <dict>\n{env}  </dict>\n\
  <key>RunAtLoad</key><false/>\n\
  <key>KeepAlive</key><false/>\n\
  <key>ProcessType</key><string>Background</string>\n\
  <key>StandardOutPath</key><string>{log}</string>\n\
  <key>StandardErrorPath</key><string>{log}</string>\n\
</dict>\n</plist>\n"
    )
}

fn direct(store: &Store, program: &Program) -> Result<()> {
    let log = store.dir().join("serve.log");
    let out = std::fs::OpenOptions::new().create(true).append(true).open(&log).with_context(|| format!("opening {}", log.display()))?;
    let mut cmd = std::process::Command::new(&program.exe);
    cmd.args(&program.args).envs(program.env.iter().cloned()).stdin(std::process::Stdio::null()).stdout(out.try_clone()?).stderr(out);
    // A process group of its own: a terminal's ctrl-c and the window's group
    // do not reach it, and (`serve --while-paired` ignores SIGHUP) neither
    // does a closed terminal. No pre_exec: std then spawns without a fork
    // (posix_spawn), so no child holds copies of this process's descriptors,
    // a lock among them, between a fork and its exec.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    let mut child = cmd.spawn().with_context(|| format!("starting {}", program.exe.display()))?;
    // Reaped when it ends, while this process lives (the window).
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(exe: &str, args: &[&str]) -> Program {
        Program { exe: exe.into(), args: args.iter().map(|a| a.to_string()).collect(), env: vec![("HERDR_APP_HOME".into(), "/tmp/a&b".into())] }
    }

    #[test]
    fn the_job_is_one_shot_with_its_arguments_and_environment() {
        let p = program("/Applications/Fireflies.app/Contents/MacOS/herdr-app", &["iroh", "serve", "--while-paired"]);
        let text = plist_text("dev.fireflies.iroh.0123abcd", &p, Path::new("/x/serve.log"));
        assert!(text.contains("<key>Label</key><string>dev.fireflies.iroh.0123abcd</string>"));
        assert!(text.contains("<string>--while-paired</string>"));
        assert!(text.contains("<key>HERDR_APP_HOME</key><string>/tmp/a&amp;b</string>"));
        assert!(text.contains("<key>KeepAlive</key><false/>"));
        assert!(text.contains("<key>RunAtLoad</key><false/>"));
    }

    #[test]
    fn labels_differ_by_folder() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let (sa, sb) = (Store::in_app_home(a.path()), Store::in_app_home(b.path()));
        assert_ne!(label(&sa), label(&sb));
        assert_eq!(label(&sa), label(&sa));
        assert!(label(&sa).starts_with("dev.fireflies.iroh."));
    }

    /// A fake launchctl: it writes what it was asked, and its kickstart
    /// runs the job's program as launchd would (here: a status file).
    #[cfg(unix)]
    #[test]
    fn launchd_gets_bootout_bootstrap_kickstart_and_the_job_runs() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(&dir.path().join("app"));
        let log = dir.path().join("launchctl.log");
        let fake = dir.path().join("launchctl");
        let status = store.dir().join("status.json");
        let id = crate::new_secret_key().public();
        let json = serde_json::json!({"pid": std::process::id(), "id": id.to_string(), "relay": "off", "addr": iroh::EndpointAddr::new(id), "ssh": "127.0.0.1:22", "started": 0}).to_string();
        std::fs::write(&fake, format!("#!/bin/sh\necho \"$@\" >> '{}'\ncase \"$1\" in kickstart) printf '%s' '{}' > '{}';; esac\n", log.display(), json, status.display())).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let how = How::Launchd { launchctl: fake.clone() };
        assert!(start(&store, &program("/bin/echo", &["iroh", "serve"]), &how, Duration::from_secs(5)).unwrap());
        let calls = std::fs::read_to_string(&log).unwrap();
        let target = format!("gui/{}/{}", uid(), label(&store));
        let expected = format!("bootout {target}\nbootstrap gui/{} {}\nkickstart {target}\n", uid(), store.dir().join("serve.plist").display());
        assert_eq!(calls, expected);
        assert!(std::fs::read_to_string(store.dir().join("serve.plist")).unwrap().contains("<string>/bin/echo</string>"));
    }

    #[cfg(unix)]
    #[test]
    fn a_running_serve_is_not_started_twice() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let held = store.serve_lock().unwrap().expect("free");
        assert!(store.serving());
        let how = How::Launchd { launchctl: "/nonexistent/launchctl".into() };
        assert!(!start(&store, &program("/bin/echo", &[]), &how, Duration::from_secs(1)).unwrap());
        drop(held);
        assert!(!store.serving());
    }

    /// A copy of the lock that outlives its holder for a moment (a fork
    /// before its exec) is not a running serve: `serving` waits it out, and
    /// a starting serve gets the lock once the copy is gone.
    #[cfg(unix)]
    #[test]
    fn a_passing_copy_of_the_lock_is_not_a_serve() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let copy = store.serve_lock().unwrap().expect("free");
        let gone = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            drop(copy);
        });
        assert!(!store.serving(), "held for 80 ms only");
        gone.join().unwrap();
        let copy = store.serve_lock().unwrap().expect("free");
        let gone = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            drop(copy);
        });
        assert!(store.serve_lock().unwrap().is_some(), "a starting serve waits the copy out");
        gone.join().unwrap();
    }

    /// The direct way: the process runs in a process group of its own (no
    /// terminal's ctrl-c or the window's group reaches it) with the
    /// environment given.
    #[cfg(unix)]
    #[test]
    fn a_direct_start_is_its_own_process_group() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        std::fs::create_dir_all(store.dir()).unwrap();
        let out = dir.path().join("out");
        let script = format!("echo \"$$ $(ps -o pgid= -p $$) $HERDR_APP_HOME\" > '{}.tmp' && mv '{0}.tmp' '{0}'", out.display());
        direct(&store, &program("/bin/sh", &["-c", &script])).unwrap();
        let until = Instant::now() + Duration::from_secs(5);
        while !out.exists() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        let text = std::fs::read_to_string(&out).unwrap();
        let words: Vec<&str> = text.split_whitespace().collect();
        assert_eq!(words.len(), 3, "{text}");
        assert_eq!(words[0], words[1], "its own group, led by itself: {text}");
        assert_eq!(words[2], "/tmp/a&b");
        let me = unsafe { libc::getpgrp() }.to_string();
        assert_ne!(words[1], me, "{text}");
    }
}
