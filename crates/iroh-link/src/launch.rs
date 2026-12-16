//! Starting `serve` so it outlives whatever started it (the window, a
//! `fireflies pair` in a terminal), the way herdr-core starts itself: on
//! macOS a one-shot launchd job in the person's GUI session (not a login
//! item, not kept alive: it runs until it stops itself, and is gone at
//! logout), elsewhere a process in a process group of its own that ignores
//! hangups.
//!
//! The job is `<app home>/iroh/serve.plist`, label
//! `dev.fireflies.iroh.<8 hex of the folder's path>` (so a scratch home's
//! never meets the real one's); its output goes to `serve.log` (mode 600).
//! A second start while one runs does nothing: `serve` holds `serve.lock`.
//!
//! The program is this fireflies' own executable, run under the name
//! [`Program::arg0`] (`fireflies`): the app's binary answers as the CLI only
//! by that name, and by its own (`herdr-app`, the bundle's `Fireflies`) it is
//! the window, which has no `iroh`. launchd gets the path as `Program` and
//! the name as `ProgramArguments[0]`.
//!
//! A start that does not come up says so with what `serve.log` gained
//! ([`NotStarted`]): at once when the process ends first, else after the
//! wait.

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
    /// The name it runs under (its argv[0]); None: its path.
    pub arg0: Option<String>,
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

/// The endpoint did not come up: why, and the last lines `serve.log` gained
/// during the start.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NotStarted {
    pub why: String,
    pub log: PathBuf,
    pub tail: Vec<String>,
}

impl std::fmt::Display for NotStarted {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "the iroh endpoint did not start: {}", self.why)?;
        if self.tail.is_empty() {
            return write!(f, "; {} says nothing new", self.log.display());
        }
        write!(f, "; the last lines of {}:", self.log.display())?;
        for line in &self.tail {
            write!(f, "\n    {line}")?;
        }
        Ok(())
    }
}

impl std::error::Error for NotStarted {}

/// At most this many of `serve.log`'s lines in a [`NotStarted`].
pub const TAIL_LINES: usize = 12;

/// The last `TAIL_LINES` non-empty lines of `log` after byte `from`, each at
/// most 300 characters.
pub fn tail(log: &Path, from: u64) -> Vec<String> {
    use std::io::{Read as _, Seek as _};
    let mut text = Vec::new();
    if let Ok(mut f) = std::fs::File::open(log) {
        let _ = f.seek(std::io::SeekFrom::Start(from)).and_then(|_| f.read_to_end(&mut text));
    }
    let text = String::from_utf8_lossy(&text);
    let lines: Vec<String> = text.lines().map(str::trim_end).filter(|l| !l.trim().is_empty()).map(|l| l.chars().take(300).collect()).collect();
    lines[lines.len().saturating_sub(TAIL_LINES)..].to_vec()
}

/// `serve.log`, made or kept private (600); its length now.
fn private_log(log: &Path) -> Result<(std::fs::File, u64)> {
    let mut opts = std::fs::OpenOptions::new();
    opts.create(true).append(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
    let file = opts.open(log).with_context(|| format!("opening {}", log.display()))?;
    // One made 644 by an earlier start (launchd's umask) becomes 600.
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600)).with_context(|| format!("setting the mode of {}", log.display()))?;
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    Ok((file, len))
}

/// A started `serve` whose end the start watches for.
enum Started {
    /// The direct way's child (reaped here).
    Child(std::process::Child),
    /// A launchd job: `launchctl list <label>` tells.
    Job { launchctl: PathBuf, label: String, since: Instant },
}

impl Started {
    /// How it ended, if it has.
    fn ended(&mut self) -> Option<String> {
        match self {
            Started::Child(c) => c.try_wait().ok().flatten().map(|s| s.to_string()),
            Started::Job { launchctl, label, since } => {
                // A moment for launchd to spawn it before its absence counts.
                if since.elapsed() < Duration::from_millis(300) {
                    return None;
                }
                let out = std::process::Command::new(&*launchctl).args(["list", label.as_str()]).output().ok()?;
                job_ended(&String::from_utf8_lossy(&out.stdout))
            }
        }
    }

    /// Left running: the child is reaped when it ends, while this process lives.
    fn keep(self) {
        if let Started::Child(mut c) = self {
            std::thread::spawn(move || {
                let _ = c.wait();
            });
        }
    }
}

/// From `launchctl list <label>`'s answer: how the job ended, or None while
/// it runs (a `"PID"`) or when the answer says neither.
fn job_ended(text: &str) -> Option<String> {
    let value = |key: &str| {
        text.lines().find_map(|l| {
            let (k, v) = l.trim().split_once('=')?;
            (k.trim() == format!("\"{key}\"")).then(|| v.trim().trim_end_matches(';').trim().to_string())
        })
    };
    if value("PID").is_some() {
        return None;
    }
    let raw: i64 = value("LastExitStatus")?.parse().ok()?;
    // A wait status: the exit code in the high byte, or the signal.
    Some(if raw & 0x7f == 0 { format!("exit status: {}", raw >> 8) } else { format!("signal: {}", raw & 0x7f) })
}

/// Starts `program` unless a `serve` runs on `store` already; waits up to
/// `wait` for its status. Ok(false): it was running. One that ends before
/// its status, or is not up in time, is a [`NotStarted`].
pub fn start(store: &Store, program: &Program, how: &How, wait: Duration) -> Result<bool> {
    if store.serving() {
        return Ok(false);
    }
    std::fs::create_dir_all(store.dir()).with_context(|| format!("making {}", store.dir().display()))?;
    let log = store.dir().join("serve.log");
    let (out, from) = private_log(&log)?;
    let mut started = match how {
        How::Launchd { launchctl } => {
            drop(out);
            launchd(store, program, launchctl)?;
            Started::Job { launchctl: launchctl.clone(), label: label(store), since: Instant::now() }
        }
        How::Direct => Started::Child(direct(program, out)?),
    };
    let until = Instant::now() + wait;
    let why = loop {
        if store.status().is_some() {
            started.keep();
            return Ok(true);
        }
        if let Some(end) = started.ended() {
            // Its last words may have come with its status.
            if store.status().is_some() {
                return Ok(true);
            }
            break format!("it ended at once ({end})");
        }
        if Instant::now() >= until {
            started.keep();
            break format!("it did not come up within {} s", wait.as_secs());
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    Err(NotStarted { why, tail: tail(&log, from), log }.into())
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

/// The job: not kept alive, not run at load; started by kickstart. It runs
/// `Program` (the path) with `ProgramArguments` (the name first), and its
/// files are private (umask 077).
pub fn plist_text(label: &str, program: &Program, log: &Path) -> String {
    let exe = xml(&program.exe.to_string_lossy());
    let arg0 = program.arg0.as_deref().map(xml).unwrap_or_else(|| exe.clone());
    let mut args = format!("    <string>{arg0}</string>\n");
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
  <key>Program</key><string>{exe}</string>\n\
  <key>ProgramArguments</key>\n  <array>\n{args}  </array>\n\
  <key>EnvironmentVariables</key>\n  <dict>\n{env}  </dict>\n\
  <key>RunAtLoad</key><false/>\n\
  <key>KeepAlive</key><false/>\n\
  <key>ProcessType</key><string>Background</string>\n\
  <key>Umask</key><integer>63</integer>\n\
  <key>StandardOutPath</key><string>{log}</string>\n\
  <key>StandardErrorPath</key><string>{log}</string>\n\
</dict>\n</plist>\n"
    )
}

/// The direct way: `program` with its output to `out` (serve.log).
fn direct(program: &Program, out: std::fs::File) -> Result<std::process::Child> {
    let mut cmd = std::process::Command::new(&program.exe);
    #[cfg(unix)]
    if let Some(name) = &program.arg0 {
        std::os::unix::process::CommandExt::arg0(&mut cmd, name);
    }
    cmd.args(&program.args).envs(program.env.iter().cloned()).stdin(std::process::Stdio::null()).stdout(out.try_clone()?).stderr(out);
    // A process group of its own: a terminal's ctrl-c and the window's group
    // do not reach it, and (`serve --while-paired` ignores SIGHUP) neither
    // does a closed terminal. No pre_exec: std then spawns without a fork
    // (posix_spawn), so no child holds copies of this process's descriptors,
    // a lock among them, between a fork and its exec.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    cmd.spawn().with_context(|| format!("starting {}", program.exe.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(exe: &str, args: &[&str]) -> Program {
        Program { exe: exe.into(), arg0: Some("fireflies".into()), args: args.iter().map(|a| a.to_string()).collect(), env: vec![("HERDR_APP_HOME".into(), "/tmp/a&b".into())] }
    }

    #[test]
    fn the_job_is_one_shot_with_its_arguments_and_environment() {
        let p = program("/Applications/Nix Apps/Fireflies.app/Contents/MacOS/Fireflies", &["iroh", "serve", "--while-paired"]);
        let text = plist_text("dev.fireflies.iroh.0123abcd", &p, Path::new("/x/serve.log"));
        assert!(text.contains("<key>Label</key><string>dev.fireflies.iroh.0123abcd</string>"));
        // The bundle's binary by its path, under the name that makes it the CLI.
        assert!(text.contains("<key>Program</key><string>/Applications/Nix Apps/Fireflies.app/Contents/MacOS/Fireflies</string>"), "{text}");
        assert!(text.contains("<key>ProgramArguments</key>\n  <array>\n    <string>fireflies</string>\n    <string>iroh</string>\n"), "{text}");
        assert!(text.contains("<key>Umask</key><integer>63</integer>"), "files private: 077");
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
        assert!(std::fs::read_to_string(store.dir().join("serve.plist")).unwrap().contains("<key>Program</key><string>/bin/echo</string>"));
        assert_eq!(mode(&store.dir().join("serve.log")), 0o600);
    }

    #[cfg(unix)]
    fn mode(p: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::metadata(p).unwrap().permissions().mode() & 0o777
    }

    /// A serve that answers as the window (`herdr-app: unknown argument
    /// "iroh"`, exit 2) is said at once, with what serve.log gained (not the
    /// lines of earlier starts); serve.log is made private if it was not.
    #[cfg(unix)]
    #[test]
    fn a_direct_start_that_ends_at_once_says_why_with_its_log() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        std::fs::create_dir_all(store.dir()).unwrap();
        let log = store.dir().join("serve.log");
        std::fs::write(&log, "an earlier start\n").unwrap();
        std::fs::set_permissions(&log, std::os::unix::fs::PermissionsExt::from_mode(0o644)).unwrap();
        let script = "echo \"named: $(ps -o args= -p $$)\"; echo 'herdr-app: unknown argument \"iroh\"' >&2; exit 2";
        let begun = Instant::now();
        let e = start(&store, &program("/bin/sh", &["-c", script]), &How::Direct, Duration::from_secs(20)).unwrap_err();
        assert!(begun.elapsed() < Duration::from_secs(5), "said at once, not after the wait: {:?}", begun.elapsed());
        let ns = e.downcast_ref::<NotStarted>().expect("a NotStarted");
        assert_eq!(ns.why, "it ended at once (exit status: 2)");
        assert_eq!(ns.log, log);
        assert_eq!(ns.tail.len(), 2, "{:?}", ns.tail);
        assert!(ns.tail[0].starts_with("named: fireflies -c "), "run under the name fireflies: {:?}", ns.tail);
        assert_eq!(ns.tail[1], "herdr-app: unknown argument \"iroh\"");
        let text = e.to_string();
        assert!(text.contains("did not start: it ended at once (exit status: 2); the last lines of "), "{text}");
        assert!(text.ends_with("\n    herdr-app: unknown argument \"iroh\""), "{text}");
        assert_eq!(mode(&log), 0o600);
    }

    /// The launchd way: the job's end comes from `launchctl list <label>`
    /// (its last exit status as a wait status), its words from serve.log.
    #[cfg(unix)]
    #[test]
    fn a_launchd_job_that_ends_at_once_says_why_with_its_log() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(&dir.path().join("app"));
        let fake = dir.path().join("launchctl");
        let log = store.dir().join("serve.log");
        let list = format!("{{\n\t\"StandardOutPath\" = \"{}\";\n\t\"LimitLoadToSessionType\" = \"Aqua\";\n\t\"Label\" = \"{}\";\n\t\"OnDemand\" = true;\n\t\"LastExitStatus\" = 512;\n}};", log.display(), label(&store));
        std::fs::write(&fake, format!("#!/bin/sh\ncase \"$1\" in\n kickstart) echo 'herdr-app: unknown argument \"iroh\"' >> '{}';;\n list) cat <<'EOF'\n{list}\nEOF\n;;\nesac\n", log.display())).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let begun = Instant::now();
        let e = start(&store, &program("/bin/echo", &["iroh", "serve"]), &How::Launchd { launchctl: fake }, Duration::from_secs(20)).unwrap_err();
        assert!(begun.elapsed() < Duration::from_secs(5), "{:?}", begun.elapsed());
        let ns = e.downcast_ref::<NotStarted>().expect("a NotStarted");
        assert_eq!(ns.why, "it ended at once (exit status: 2)");
        assert_eq!(ns.tail, ["herdr-app: unknown argument \"iroh\""]);
        assert_eq!(mode(&log), 0o600, "made before launchd opens it");
    }

    #[test]
    fn launchctl_list_tells_a_running_job_from_an_ended_one() {
        assert_eq!(job_ended("{\n\t\"PID\" = 4242;\n\t\"LastExitStatus\" = 0;\n};"), None);
        assert_eq!(job_ended("{\n\t\"LastExitStatus\" = 512;\n};").as_deref(), Some("exit status: 2"));
        assert_eq!(job_ended("{\n\t\"LastExitStatus\" = 15;\n};").as_deref(), Some("signal: 15"));
        assert_eq!(job_ended(""), None, "no answer: not known to have ended");
    }

    /// Not up within the wait (and still running): said after it, with the log.
    #[cfg(unix)]
    #[test]
    fn a_start_that_does_not_come_up_says_so_after_the_wait() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let e = start(&store, &program("/bin/sh", &["-c", "echo binding; exec sleep 3"]), &How::Direct, Duration::from_secs(1)).unwrap_err();
        let ns = e.downcast_ref::<NotStarted>().expect("a NotStarted");
        assert_eq!(ns.why, "it did not come up within 1 s");
        assert_eq!(ns.tail, ["binding"]);
    }

    #[test]
    fn the_tail_is_the_last_lines_after_the_start() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("serve.log");
        let old = "old 1\nold 2\n";
        let new: String = (1..=20).map(|i| format!("line {i}\n\n")).collect();
        std::fs::write(&log, format!("{old}{new}")).unwrap();
        let t = tail(&log, old.len() as u64);
        assert_eq!(t.len(), TAIL_LINES);
        assert_eq!(t.first().map(String::as_str), Some("line 9"));
        assert_eq!(t.last().map(String::as_str), Some("line 20"));
        assert!(tail(&dir.path().join("none"), 0).is_empty());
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
        let log = std::fs::File::create(store.dir().join("serve.log")).unwrap();
        direct(&program("/bin/sh", &["-c", &script]), log).unwrap();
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
