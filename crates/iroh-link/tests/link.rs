//! The machine's endpoint and the phone's dialer on loopback, no relay, no
//! address lookup: nothing leaves 127.0.0.1. A fake sshd counts every TCP
//! connection it gets, so "refused before sshd" is a number.

use fireflies_iroh::machine::{Event, Options, Server};
use fireflies_iroh::phone::{Closed, Dialer, PairOutcome, refused, why_closed};
use fireflies_iroh::proto::PairError;
use fireflies_iroh::store::Store;
use fireflies_iroh::{Relay, new_secret_key};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

const LIMIT: Duration = Duration::from_secs(10);

/// Answers like sshd's first line, then echoes; counts connections.
async fn fake_sshd() -> (SocketAddr, Arc<AtomicUsize>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let count = Arc::new(AtomicUsize::new(0));
    let seen = count.clone();
    tokio::spawn(async move {
        while let Ok((mut tcp, _)) = listener.accept().await {
            seen.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(async move {
                tcp.write_all(b"SSH-2.0-fake\r\n").await.unwrap();
                let mut buf = vec![0u8; 64 * 1024];
                loop {
                    match tcp.read(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if tcp.write_all(&buf[..n]).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            });
        }
    });
    (addr, count)
}

struct Machine {
    store: Store,
    addr: fireflies_iroh::EndpointAddr,
    events: Arc<Mutex<Vec<Event>>>,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    _dir: tempfile::TempDir,
}

async fn machine(ssh: SocketAddr) -> Machine {
    machine_with(ssh, |_, _| {}).await.0
}

/// A machine whose options `change` sets (given its folder); and its serve's end.
async fn machine_with(ssh: SocketAddr, change: impl FnOnce(&mut Options, &std::path::Path)) -> (Machine, tokio::task::JoinHandle<()>) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::in_app_home(dir.path());
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let mut options = Options { ssh, relay: Relay::Off, bind: Some("127.0.0.1:0".parse().unwrap()), ..Options::default() };
    change(&mut options, dir.path());
    let server = Server::bind(store.clone(), options, move |e| sink.lock().unwrap().push(e)).await.unwrap();
    let addr = server.addr();
    assert!(!addr.addrs.is_empty(), "a loopback address to dial");
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let ended = tokio::spawn(async move {
        server
            .run(async move {
                let _ = stopped.await;
            })
            .await
            .unwrap();
    });
    (Machine { store, addr, events, stop: Some(stop), _dir: dir }, ended)
}

async fn phone() -> Dialer {
    Dialer::bind_on(new_secret_key(), Relay::Off, Some("127.0.0.1:0".parse().unwrap())).await.unwrap()
}

/// Dials for SSH, speaks first as an SSH client does, and says why the
/// machine closed: at the dial already (it closes an unknown phone right
/// after the handshake) or after.
async fn turned_away(p: &Dialer, addr: fireflies_iroh::EndpointAddr) -> Closed {
    match p.ssh(addr, LIMIT).await {
        Err(e) => refused(&e).unwrap_or_else(|| panic!("not a refusal: {e:#}")),
        Ok((conn, mut stream)) => {
            let _ = stream.write_all(b"SSH-2.0-phone\r\n").await;
            assert!(read_some(&mut stream, 4).await.is_err(), "no byte may come back");
            tokio::time::timeout(LIMIT, conn.closed()).await.expect("closed");
            why_closed(&conn).expect("a reason")
        }
    }
}

async fn read_some(stream: &mut (impl tokio::io::AsyncRead + Unpin), want: usize) -> std::io::Result<Vec<u8>> {
    let mut out = vec![0u8; want];
    tokio::time::timeout(LIMIT, stream.read_exact(&mut out)).await.map_err(|_| std::io::Error::other("timed out"))??;
    Ok(out)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_unknown_phone_is_closed_before_sshd_sees_a_byte() {
    let (sshd, count) = fake_sshd().await;
    let m = machine(sshd).await;
    let p = phone().await;
    // The SSH client speaks first; the machine must not pass it on.
    assert_eq!(turned_away(&p, m.addr.clone()).await, Closed::NotPaired);
    assert_eq!(count.load(Ordering::SeqCst), 0, "sshd never got a connection");
    assert!(m.events.lock().unwrap().iter().any(|e| matches!(e, Event::Refused { peer } if *peer == p.id())));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn pairing_by_code_then_the_pipe_to_sshd() {
    let (sshd, count) = fake_sshd().await;
    let m = machine(sshd).await;
    let p = phone().await;

    // A wrong code, then the right one, then the right one again.
    let code = m.store.new_code(Duration::from_secs(60)).unwrap();
    assert_eq!(p.pair(m.addr.clone(), &[9; 16], "iPhone", None, LIMIT).await, Err(PairOutcome::Refused(PairError::UnknownCode)));
    assert!(!m.store.is_paired(&p.id()));
    assert_eq!(p.pair(m.addr.clone(), &code, "iPhone", None, LIMIT).await, Ok(None), "no key sent, none said");
    assert!(m.store.is_paired(&p.id()));
    assert_eq!(m.store.paired().unwrap().paired[0].name, "iPhone");
    assert_eq!(m.store.paired().unwrap().paired[0].via, "code");
    assert_eq!(p.pair(m.addr.clone(), &code, "iPhone", None, LIMIT).await, Err(PairOutcome::Refused(PairError::UnknownCode)), "a code works once");
    assert_eq!(count.load(Ordering::SeqCst), 0, "pairing never touches sshd");

    // Now SSH's stream reaches sshd, both ways.
    let (_conn, mut stream) = p.ssh(m.addr.clone(), LIMIT).await.unwrap();
    stream.write_all(b"SSH-2.0-phone\r\n").await.unwrap();
    assert_eq!(read_some(&mut stream, 14).await.unwrap(), b"SSH-2.0-fake\r\n");
    assert_eq!(read_some(&mut stream, 15).await.unwrap(), b"SSH-2.0-phone\r\n");
    // A MiB through and back.
    let big: Vec<u8> = (0..1 << 20).map(|i| (i % 251) as u8).collect();
    let (mut r, mut w) = tokio::io::split(stream);
    let sent = big.clone();
    let writer = tokio::spawn(async move {
        w.write_all(&sent).await.unwrap();
        w
    });
    let back = read_some(&mut r, big.len()).await.unwrap();
    assert!(back == big, "the MiB came back unchanged");
    let _ = writer.await;
    assert_eq!(count.load(Ordering::SeqCst), 1);
    assert!(m.events.lock().unwrap().iter().any(|e| matches!(e, Event::Accepted { peer, name, .. } if *peer == p.id() && name == "iPhone")));
}

/// The machine's log says when a stream opened and on which path, what it
/// carried when it ended (also when it ended in an error: the phone gone
/// mid-session), and why the connection ended. (Before, a stream that
/// ended in an error said "0 bytes to sshd, 0 back" whatever it carried.)
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stream_says_its_path_its_bytes_and_why_it_ended() {
    let (sshd, _count) = fake_sshd().await;
    let m = machine(sshd).await;
    let p = phone().await;
    m.store.add(&p.id(), "iPhone", "cli").unwrap();
    let (conn, mut stream) = p.ssh(m.addr.clone(), LIMIT).await.unwrap();
    stream.write_all(b"SSH-2.0-phone\r\n").await.unwrap();
    assert_eq!(read_some(&mut stream, 14).await.unwrap(), b"SSH-2.0-fake\r\n");
    assert_eq!(read_some(&mut stream, 15).await.unwrap(), b"SSH-2.0-phone\r\n");
    // The phone goes away without finishing its stream.
    conn.close(7u32.into(), b"the phone left");
    let until = tokio::time::Instant::now() + LIMIT;
    let ended = loop {
        let events = m.events.lock().unwrap();
        let piped = events.iter().find_map(|e| match e {
            Event::Piped { peer, stream, up, down, error, .. } if *peer == p.id() => Some((*stream, *up, *down, error.clone())),
            _ => None,
        });
        let closed = events.iter().find_map(|e| match e {
            Event::Closed { peer, why, .. } if *peer == p.id() => Some(why.clone()),
            _ => None,
        });
        if let (Some(piped), Some(closed)) = (piped, closed) {
            break (piped, closed);
        }
        drop(events);
        assert!(tokio::time::Instant::now() < until, "no end logged: {:?}", m.events.lock().unwrap().iter().map(|e| e.to_string()).collect::<Vec<_>>());
        tokio::time::sleep(Duration::from_millis(50)).await;
    };
    let ((stream_no, up, down, error), why) = ended;
    assert_eq!((stream_no, up, down), (1, 15, 29), "the bytes it carried, though it ended in an error");
    assert!(error.as_deref().is_some_and(|e| e.contains("from the phone")), "{error:?}");
    assert!(why.contains("the phone left") || why.contains("closed"), "{why}");
    let lines: Vec<String> = m.events.lock().unwrap().iter().map(|e| e.to_string()).collect();
    assert!(lines.iter().any(|l| l.ends_with("(iPhone) over direct")), "{lines:?}");
    assert!(lines.iter().any(|l| l.starts_with("stream 1 of ") && l.ends_with(" opened over direct: piping to sshd")), "{lines:?}");
    assert!(lines.iter().any(|l| l.starts_with("stream 1 of ") && l.contains(" ended after ") && l.contains(": 15 bytes to sshd, 29 back (reading from the phone: ")), "{lines:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unpairing_drops_a_live_connection() {
    let (sshd, _count) = fake_sshd().await;
    let m = machine(sshd).await;
    let p = phone().await;
    m.store.add(&p.id(), "iPhone", "cli").unwrap();
    let (conn, mut stream) = p.ssh(m.addr.clone(), LIMIT).await.unwrap();
    stream.write_all(b"SSH-2.0-phone\r\n").await.unwrap();
    assert_eq!(read_some(&mut stream, 14).await.unwrap(), b"SSH-2.0-fake\r\n");
    m.store.remove("iPhone").unwrap();
    tokio::time::timeout(LIMIT, conn.closed()).await.expect("closed within the sweep");
    assert_eq!(why_closed(&conn), Some(Closed::Unpaired));
    // And it cannot come back.
    assert_eq!(turned_away(&p, m.addr.clone()).await, Closed::NotPaired);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn no_sshd_is_said_as_such() {
    // A port nothing listens on.
    let free = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap();
    let m = machine(free).await;
    let p = phone().await;
    m.store.add(&p.id(), "iPhone", "cli").unwrap();
    assert_eq!(turned_away(&p, m.addr.clone()).await, Closed::NoSshd);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn too_many_wrong_codes_close_the_door() {
    let (sshd, _count) = fake_sshd().await;
    let m = machine(sshd).await;
    let p = phone().await;
    let code = m.store.new_code(Duration::from_secs(60)).unwrap();
    for _ in 0..5 {
        assert_eq!(p.pair(m.addr.clone(), &[1; 16], "x", None, LIMIT).await, Err(PairOutcome::Refused(PairError::UnknownCode)));
    }
    assert_eq!(p.pair(m.addr.clone(), &code, "x", None, LIMIT).await, Err(PairOutcome::Refused(PairError::TooMany)));
    assert!(!m.store.is_paired(&p.id()));
    drop(m.stop);
}

const PHONE_KEY: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ fireflies-phone";

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_phones_ssh_key_goes_into_authorized_keys_once_and_out_at_unpair() {
    let (sshd, _count) = fake_sshd().await;
    let keys = Arc::new(Mutex::new(None));
    let file = keys.clone();
    let (m, _ended) = machine_with(sshd, move |o, dir| {
        let f = dir.join("home/.ssh/authorized_keys");
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(&f, "ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB mine\n").unwrap();
        *file.lock().unwrap() = Some(f.clone());
        o.authorized_keys = Some(f);
    })
    .await;
    let file = keys.lock().unwrap().clone().unwrap();
    let p = phone().await;
    let code = m.store.new_code(Duration::from_secs(60)).unwrap();
    assert_eq!(p.pair(m.addr.clone(), &code, "iPhone", Some(PHONE_KEY), LIMIT).await, Ok(Some("added".into())));
    let text = std::fs::read_to_string(&file).unwrap();
    assert_eq!(text.matches(&format!("fireflies-phone {}", p.id())).count(), 1, "{text}");
    assert!(text.starts_with("ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB mine\n"));
    let entry = m.store.paired().unwrap().paired[0].clone();
    assert_eq!(entry.code.as_deref(), Some(fireflies_iroh::ticket::code_id(&code).as_str()));
    assert_eq!(entry.key_file.as_deref(), Some(file.to_str().unwrap()));
    assert_eq!(m.store.paired_by(&fireflies_iroh::ticket::code_id(&code)).map(|q| q.id), Some(p.id().to_string()));
    // Pairing again by a new code: still one line.
    let again = m.store.new_code(Duration::from_secs(60)).unwrap();
    assert_eq!(p.pair(m.addr.clone(), &again, "iPhone", Some(PHONE_KEY), LIMIT).await, Ok(Some("kept".into())));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), text);
    // A key with options is refused, the pairing still holds.
    let third = m.store.new_code(Duration::from_secs(60)).unwrap();
    let said = p.pair(m.addr.clone(), &third, "iPhone", Some("command=\"sh\" ssh-ed25519 AAAA"), LIMIT).await.unwrap().unwrap();
    assert!(said.starts_with("not added"), "{said}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), text);
    // Unpair takes the line out, the rest byte for byte.
    let gone = fireflies_iroh::pairing::unpair(&m.store, "iPhone").unwrap();
    assert_eq!(gone.len(), 1);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB mine\n");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_serve_fireflies_started_stops_at_the_last_unpair() {
    let (sshd, _count) = fake_sshd().await;
    let (m, ended) = machine_with(sshd, |o, _| o.while_paired = true).await;
    // Started by a pairing: its code is open, so it stays.
    let code = m.store.new_code(Duration::from_secs(60)).unwrap();
    tokio::time::sleep(fireflies_iroh::machine::SWEEP * 2).await;
    assert!(!ended.is_finished(), "a pairing is open");
    let p = phone().await;
    p.pair(m.addr.clone(), &code, "iPhone", None, LIMIT).await.unwrap();
    let q = phone().await;
    m.store.add(&q.id(), "iPad", "cli").unwrap();
    tokio::time::sleep(fireflies_iroh::machine::SWEEP * 2).await;
    assert!(!ended.is_finished(), "phones are paired");
    m.store.remove("iPhone").unwrap();
    tokio::time::sleep(fireflies_iroh::machine::SWEEP * 2).await;
    assert!(!ended.is_finished(), "one is left");
    m.store.remove("iPad").unwrap();
    tokio::time::timeout(LIMIT, ended).await.expect("stopped by itself").unwrap();
    assert!(m.events.lock().unwrap().contains(&Event::Idle));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pairing_closed_unused_stops_a_serve_with_no_phone() {
    let (sshd, _count) = fake_sshd().await;
    let (m, ended) = machine_with(sshd, |o, _| o.while_paired = true).await;
    let code = m.store.new_code(Duration::from_secs(60)).unwrap();
    tokio::time::sleep(fireflies_iroh::machine::SWEEP * 2).await;
    assert!(!ended.is_finished());
    assert!(m.store.cancel_code(&fireflies_iroh::ticket::code_id(&code)).unwrap());
    tokio::time::timeout(LIMIT, ended).await.expect("stopped by itself").unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_serve_started_by_hand_stays_with_no_phone() {
    let (sshd, _count) = fake_sshd().await;
    let (m, ended) = machine_with(sshd, |_, _| {}).await;
    tokio::time::sleep(fireflies_iroh::machine::SWEEP * 2).await;
    assert!(!ended.is_finished(), "`fireflies iroh serve` runs until stopped");
    drop(m);
}
