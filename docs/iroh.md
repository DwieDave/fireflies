# fireflies iroh: the phone's way in over iroh

The Fireflies phone app reaches a machine by SSH. On the same network (or a
VPN) it dials the machine's address; from anywhere else it can dial the
machine's iroh endpoint instead: `fireflies iroh serve`. iroh gives QUIC
between two ed25519 keys, direct where hole punching works and through a
relay otherwise. WireGuard stays; this is another way in, not a replacement.

The code is `crates/iroh-link` (package `fireflies-iroh`), used by this
binary (feature `iroh`, on by default) and by the iOS app through its
`fireflies` submodule. `src/cli.rs` only routes `fireflies iroh` and
`fireflies pair` to it; `src/iroh_setting.rs` reads settings.json's `iroh`
and keeps the endpoint running while a phone is paired.

## One QR: `fireflies pair`

`fireflies pair` in a terminal, or the palette's **Pair a phone…** in the
window (a card, `defaults/mods/phone-pair`), is the whole setup:

1. It checks that sshd answers at `127.0.0.1:22` (settings `iroh.ssh`). If
   not, it says where to turn Remote Login on (System Settings › General ›
   Sharing › Remote Login; it needs an admin password, Fireflies does not do
   it) and shows the QR once sshd answers.
2. It opens a one-time code (10 minutes) and starts the endpoint if it does
   not run (below).
3. It shows a QR of one ticket with both routes: the LAN ssh route (sshd's
   port, the machine's `.local` name, its LAN addresses, sshd's ed25519 host
   key) and the iroh address (endpoint id, relay, direct addresses), the
   user name and the code.
4. The phone scans it (Fireflies › + › scan QR): it saves one machine with
   the address first and iroh second, pins the host key from the QR (no
   trust question: the QR came from the machine), pairs over iroh with the
   code and sends its SSH public key along, which the machine adds to
   `~/.ssh/authorized_keys` (below). Then it opens the machine. No form.
5. `fireflies pair` says "Paired with iPhone" and ends; the card shows it,
   with the paired phones and their unpair.

ctrl-c (or closing the card) before the scan closes the code.

### Who serves, and when

The endpoint is its own process, `fireflies iroh serve --while-paired`,
started the way the core starts itself so it outlives what started it: on
macOS a one-shot launchd job in the GUI session
(`<app home>/iroh/serve.plist`, label `dev.fireflies.iroh.<8 hex>`; not a
login item, not kept alive; gone at logout), on Linux a process in a process
group of its own that ignores hangups (spawned without a fork); its output
goes to `<app home>/iroh/serve.log` (mode 600; the job's umask is 077). It
does not live in the window (it must outlive it, like the phone's terminals
in the core) nor in the core (whichever runs, fireflies-core or upstream's herdr-core).

The program is the executable of whatever starts it (the window's
`Fireflies` in the bundle, `target/debug/herdr-app`, a `fireflies` link),
always run under the name `fireflies`: the binary is the CLI only by that
argv[0], and by its own file name it is the window, which answers `iroh`
with "unknown argument". The job says so with `Program` (the path) and
`ProgramArguments` starting with `fireflies`; the direct start sets argv[0].
The plist is written again at every start (bootout, then bootstrap), so an
update that moves the binary moves the job with it.

A start that does not come up is said, never waited on in silence: when the
process ends first (`launchctl list <label>` has its exit status; the
direct start its child), at once; otherwise after 20 s. `fireflies pair`
prints why and the last lines `serve.log` gained (at most 12), `--json`
gives `{"state": "not-started", "why", "log", "tail"}` and the card shows
them with **Try again**. The code it opened is closed.

- A fresh install starts nothing and makes nothing: no key, no folder, no
  contact to a relay until the first pairing is opened.
- Opening a pairing (`fireflies pair`, the card) starts it.
- From then on Fireflies starts it at its own start while at least one phone
  is paired.
- It stops by itself (within 2 s) once no phone is paired and no pairing
  code is open: after the last unpair, or a first pairing that expired unused.
- settings.json `"iroh": false` stops it and refuses pairing.
- One `serve` per app home: it holds `serve.lock`; a second start does nothing.
  "Held" means held for a while: a process that forks while one of its
  threads briefly holds the lock (a check of it) gives the child a copy of
  the lock until the child's exec, so a check counts the lock as held only
  if it stays held for 300 ms, and a starting `serve` waits up to a second
  before it decides another one runs.

`fireflies iroh serve` (without `--while-paired`) stays for headless
machines: a terminal, a launch agent or a systemd unit, running until stopped.

### The phone's line in authorized_keys

Before this, the phone's key had to be copied to the machine by hand. Now
the pairing request carries the phone's SSH public key for this machine, and
`serve` adds it to `~/.ssh/authorized_keys` as one line:

```
ssh-ed25519 AAAA… fireflies-phone <the phone's endpoint id>
```

Only a plain key line goes in (a known key type whose base64 blob names that
type; the phone's comment is replaced by the marker; no options such as
`command=` or `from=`, no second line). It is added once (pairing again keeps
it, a new key replaces it in place). `fireflies iroh unpair` takes exactly
that line out again. The other lines stay byte for byte, the file keeps its
mode (a new file is 600 in a 700 `~/.ssh`), and a symlinked file is written
where the link points. Scanning the QR that the person opened is the consent;
the card and `fireflies pair` say this before the QR shows.

## What it does, and what it does not

- One iroh stream is one SSH session. `serve` pipes each stream of a
  **paired** phone to the machine's own sshd (`--ssh`, `127.0.0.1:22` by
  default), byte for byte. It never runs a command or gives a shell itself:
  sshd does the login, with the keys in `~/.ssh/authorized_keys`, and the
  phone checks the host key it pinned.
- A phone not on the paired list is closed right after the QUIC handshake,
  before a TCP connection to sshd exists (close code `NOT_PAIRED`, which the
  phone shows as "this machine does not know this phone").
- `unpair` takes effect at once for new connections, and `serve` closes a
  live connection of that phone within about 2 seconds.
- Nothing runs before the first pairing; afterwards Fireflies keeps it
  running while a phone is paired (above). It needs no window: on a Linux
  machine with the CLI alone, `fireflies pair` starts it the same way.
- Sessions over iroh are SSH only: no mosh (its UDP has no path there).

### When a route goes quiet

A route can stop carrying bytes without closing: a black hole on the way
(a carrier's NAT that forgot the mapping, a Wi-Fi that went), a sleeping
phone, a stalled stream. Every endpoint here (the machine's and the
phone's) runs QUIC with a keep-alive every 5 s and a 20 s idle timeout
(`relay.rs`: `KEEP_ALIVE`, `IDLE_TIMEOUT`), so a connection that hears
nothing for 20 s ends on both sides. A stream can also carry nothing while
QUIC stays up: the phone finds that at the SSH level (a probe every 15 s
while in front, and at once when a typed key has nothing back within 3 s),
says it on the terminal ("no answer over iroh (relay) since …", then the
route it lost and when) and redials; keys typed while the route is down
are said as not sent (the phone app's docs/machines.md, "When the route
goes quiet").

`serve`'s log says enough to tell these apart afterwards:

```
fireflies iroh: accepted 3d47e5ca1b (iPhone) over direct
fireflies iroh: stream 1 of 3d47e5ca1b opened over direct: piping to sshd
fireflies iroh: stream 1 of 3d47e5ca1b ended after 54 s: 4382 bytes to sshd, 6938 back (reading from the phone: connection lost)
fireflies iroh: connection of 3d47e5ca1b ended after 54 s: timed out
```

The bytes are counted as they go, so a stream that ends in an error still
says what it carried (before 2026-12-16 such a stream logged "0 bytes to
sshd, 0 back" whatever it had carried).

## Words

```
fireflies pair [--minutes 10] [--no-qr]                      # = fireflies iroh pair --start --wait
fireflies iroh serve [--ssh 127.0.0.1:22] [--relay n0|off|URL] [--bind ADDR[:PORT]] [--relay-only] [--while-paired]
fireflies iroh pair [--name NAME] [--minutes 10] [--no-qr] [--start] [--wait] [--json]
fireflies iroh pair <endpoint-id> [--name NAME]              # let that phone in directly
fireflies iroh ticket [--no-qr]                              # the address alone
fireflies iroh list [--json] | unpair <id-start|name> | status [--json]
fireflies iroh cancel <code-id> | start | stop
fireflies phone status [--json] | apns <AuthKey.p8> --key-id ID --team-id ID | apns --remove
fireflies phone register --id PHONE --token HEX|- --env development|production --topic BUNDLE [--events all|blocked|off] [--machine NAME]
fireflies phone unregister --id PHONE | test [--id PHONE]
```

`pair --start` starts the endpoint, `--wait` waits for the phone, `--json`
prints one line for the window's card: `{"state":"open","ticket","qr":{"width",
"rows":["0101…"]},"code","expires","id","lan","authorized_keys",…}`, or
`{"state":"sshd-off","ssh","hint","why"}`, or `{"state":"off","why"}`.
`fireflies pair` shadows a `pair` command a core might add one day;
`fireflies core pair` would still reach it.

## Notifications

The phone gets a notification when an agent here needs it, while the app is
closed: APNs, sent by this machine straight to Apple (no server of ours).
The sender is a task inside `serve` (crates/iroh-link/src/notify.rs), so it
starts and stops with the pairing (`--while-paired`); there is no second
process. It runs nothing until both are here:

1. Developer's APNs key (`fireflies phone apns <AuthKey_ID.p8> --key-id
   ID --team-id ID`, into `apns.json`, mode 600; how to make it in his Apple
   account: fireflies-ios docs/ios-push.md). Only a JWT signed with it
   (ES256, renewed every 40 minutes) goes to Apple; the key never leaves.
2. A paired phone's registration: the app runs `fireflies phone register`
   over its SSH session when it connects (its device token on stdin, its
   setting: `all`, `blocked` or `off`). It goes on the phone's entry in
   `paired.json`, so `fireflies iroh unpair` drops it; one machine knows
   any number of phones.

Then it follows the core (`fireflies events --json`, through this binary,
so it finds the core as every `fireflies` word does) and notifies by the
desktop's rule (src/model.rs `alert`): an agent entering `blocked` or
`error`, and one leaving busy for `idle` or `done` after at least 2 minutes
of work in that turn (one per stop). Sub-agents (a terminal with a parent)
and other machines' terminals (`rohan/t3`) send nothing. A change waits 3 s:
a newer one of the same terminal replaces it, one that no longer holds
(blocked, then answered at the desk) is dropped. `apns-collapse-id` is the
machine and the terminal, so the phone shows one notification per terminal.
A token Apple calls gone (410, `BadDeviceToken`) leaves the entry.
`fireflies phone status` says what is there and what is missing; `fireflies
phone test` sends one now.

What a notification carries, through Apple to the phone:

```json
{"aps": {"alert": {"title": "fix-login", "subtitle": "studio · api", "body": "Needs you: Which database?"},
         "sound": "default", "thread-id": "<machine id>", "category": "ff.blocked"},
 "ff": {"v": 1, "machine": "<this endpoint's id>", "terminal": "t9", "event": "blocked", "space": "api"}}
```

The title is the agent's name (its label, its 7501 title, the terminal's
title, the program); the subtitle the machine's name as the phone calls it
and the space; the body what happened: for `blocked` the agent's own 7501
message, else Claude Code's AskUserQuestion question (its hook record),
else "asks to use <tool>: <the tool's description>" (never the command),
capped at 160 characters; for `error` its message; for `done` how long it
worked. Never the screen. `ff` is the contract with the phone app (it opens
that terminal on a tap).

Tested against a fake APNs (tests/notify.rs: HTTP/2 on loopback checking
each JWT's signature; `examples/fake_apns.rs` for trying it by hand with
`FIREFLIES_APNS_URL=http://127.0.0.1:2320`) and a fake core; Apple's servers
are untried. The client is reqwest (HTTP/2) on rustls with ring and the
system's certificate check, all already in the app through iroh: no new
crate.

## Settings

settings.json `iroh` (read by the CLI and the window; changes apply live):

```jsonc
"iroh": false                      // off: no endpoint, no pairing
"iroh": {
  "relay": "n0",                   // n0 | off | https://relay.example.org
  "ssh": "127.0.0.1:22",           // where sshd listens
  "bind": "0.0.0.0:0",             // the endpoint's UDP socket
  "lan": "auto"                    // auto | off | host:port (the QR's LAN route)
}
```

`--relay`: `n0` (the default: n0's public relays, and n0's DNS to publish and
look up addresses by endpoint id), `off` (direct paths only: a LAN or VPN;
give `--bind` a fixed port then, so a restarted `serve` is where the ticket
said), or a self-hosted `iroh-relay`'s URL (no address lookup: the phone uses
the address in its ticket). `--relay-only` drops direct paths (tests).

## Files

`<app home>/iroh/` (`~/.config/fireflies/app/iroh`, or `$HERDR_APP_HOME/iroh`):
folder 700, every file 600, each change a locked read-modify-write to a temp
file renamed over.

| file | format |
| --- | --- |
| `secret.key` | the endpoint's ed25519 secret key, 64 hex digits; made on first use; its public key is the endpoint id |
| `paired.json` | `{"version":1,"paired":[{"id":"<endpoint id>","name":"iPhone","added":<unix s>,"via":"code"\|"cli"}]}` |
| `pending.json` | `{"version":1,"codes":[{"sha256":"<hex>","expires":<unix s>}]}`: pairing codes, hashed |
| `status.json` | what a running `serve` says about itself: pid, id, relay, address, `--ssh`, start time |
| `serve.lock` | held by the running `serve` (one per app home) |
| `serve.log`, `serve.plist` | a `serve` Fireflies started: its output; its launchd job (macOS) |
| `apns.json` | Developer's APNs key for notifications: `{"version":1,"key_id","team_id","key":"<the .p8's PEM>"}` (`fireflies phone apns`) |
| `notify.json` | what the running sender says: pid, since, `watching`, `why` (when not), `sent`, `last` |

`paired.json` entries paired by a code also have `"code"` (the code's id: the
first 8 hex digits of its SHA-256, which a waiting `fireflies pair` and the
card look for) and `"key_file"` (the authorized_keys file their line went into).
A phone that asked for notifications has `"push"`: `{"token","env","topic",
"events","machine","at"}` (unpairing takes it along).

A `paired.json` of a newer version than this build reads is never written
over, and counts as "nobody is paired".

## Pairing

1. `fireflies pair` (or `fireflies iroh pair`) makes 16 random bytes, keeps
   their SHA-256 with an expiry (10 minutes) in `pending.json`, and prints a
   ticket and its QR: the endpoint's address (id, relay, direct addresses, as
   `serve` published them), the LAN ssh route, the machine's user name, and
   the code.
2. The phone takes the ticket in (scan, or paste on its machines form) and
   dials the endpoint with its own key on the ALPN `fireflies/pair/0`,
   sending `{"code":"<hex>","name":"iPhone","ssh_key":"ssh-ed25519 AAAA…"}`
   (`ssh_key` is absent from phones before the one-QR pairing).
3. `serve` compares the code's hash with the pending ones (in constant
   time), removes it (single use, expired or not), adds the key line to
   authorized_keys, and adds the connection's authenticated endpoint id to
   `paired.json`; it answers `{"ok":true,"ssh_key":"added|kept|replaced|not
   added: <why>"}` or `{"ok":false,"error":"unknown-code|expired|too-many|bad-request"}`.
   Five wrong codes in a minute shut the door for a minute.
4. The phone then dials `fireflies/ssh/0` for its SSH session.

Without a code: the phone shows its endpoint id and the command
`fireflies iroh pair <its id> --name iPhone`; run it on the machine.

Why the code is safe enough: it has 128 random bits, works once, for ten
minutes, is stored only as a hash, and pairs exactly the key that presented
it (QUIC's handshake proves possession of the endpoint key). Since the code
also puts an SSH key into authorized_keys, it is an invitation to log in:
see the threat model.

## Ticket

Text `fireflies` + lowercase base32 of a postcard enum, the scheme of
iroh-tickets' `endpoint…` tickets with our own kind:

- `V1 { addr: EndpointAddr, user: Option<String>, code: Option<[u8; 16]> }`
  (feature l's first cut; about 110 characters with a direct address and a code);
- `V2 { addr, user, code, ssh: SshRoute { port: u16, host: Option<String>,
  addrs: Vec<IpAddr>, host_key: Option<[u8; 32]> } }` (the one-QR pairing).

A ticket without a LAN route is still written as V1 (`fireflies iroh
ticket` with `lan` off), so phones that read only V1 keep reading it; both
are read (a fixed V1 ticket is in the tests). The phone forgives spaces, line
breaks, upper case and a leading `fireflies iroh pair:`.

The QR carries the ticket in capitals: base32 upper case is QR's
alphanumeric mode (5.5 bits a character instead of 8). A full ticket (n0's
relay, two direct addresses, the `.local` name, two LAN addresses, the host
key, the code) is 374 characters: a version 10 code, 57×57 modules at error
correction L, drawn 4 px a module on the card (260 px with its quiet zone)
and two modules a character in a terminal; in lower case (byte mode) it would
need a bigger code. Up to four LAN addresses go in (private IPv4, unique-local
IPv6).

## Threat model

- **A stolen QR or ticket** (photographed from the screen, read off a
  shared clipboard): within its ten minutes and before the phone used it,
  the thief can pair their own key *and* put their SSH key into
  authorized_keys: a login as the person. Hence: the code works once (if the
  thief is first, the person's own scan is refused, and the card or
  `fireflies pair` names the phone that paired: "Paired with <their
  name>"), it is closed when the card closes or `fireflies pair` is
  interrupted, and `fireflies iroh list` shows every paired phone. Undo:
  `fireflies iroh unpair <name>` removes the phone and its line. After the
  scan, or a ticket from `ticket` (no code), it is an address, not a
  credential: unpaired connections are dropped. With n0's relays the endpoint id also lets anyone
  look up the machine's relay and IP addresses in n0's DNS (signed pkarr
  records): a metadata leak, like a public IP.
- **A stolen phone**: the phone's iroh key and SSH keys are in its Keychain
  (this device only, after first unlock). Unlocked, it reaches the machine
  from anywhere (over SSH alone: from the LAN or VPN). On the machine:
  `fireflies iroh unpair <name>` (a live connection goes too, and its
  authorized_keys line).
- **A hostile relay** (n0's or any): sees both endpoint ids, IP addresses,
  timing and sizes, and can drop or delay; it cannot read or change anything
  (QUIC's TLS 1.3 between the two endpoint keys, SSH with the pinned host key
  inside) and cannot pose as the machine (the endpoint id is its key).
- **Anyone who knows the endpoint id**: can complete a QUIC handshake and is
  closed before sshd; at most a nuisance.
- **Notifications**: what one carries (above) passes through Apple, and
  sits on the lock screen. The APNs key in `apns.json` lets whoever reads it
  send notifications to Developer's app (not read anything); it is his to
  revoke in his Apple account.

## Build and features

iroh `=1.7.0` (2026-12-10), `iroh-tickets =1.0.0`, both sides, with
`default-features = false, features = ["tls-ring"]`: ring is the TLS
backend the phone's russh already links (one backend, no aws-lc); no
`fast-apple-datapath` (private Apple API), no `metrics`, no `portmapper`
(UPnP, NAT-PMP and PCP at home routers: somewhat better direct paths, but LAN
multicast and firewall prompts). The desktop would gain a little from
`portmapper`; it is one feature of the crate (`portmapper`) if wanted. The
debug `herdr-app` grows by about 18 MB with the feature on.

## Turning it on (Developer's Mac)

1. Remote Login on (System Settings › General › Sharing › Remote Login), so
   sshd listens on port 22. `fireflies pair` checks it and says so if not.
2. `fireflies pair` in a terminal, or the palette's **Pair a phone…**.
3. On the phone: Fireflies › **+** › **scan QR**, and point it at the QR.

That is all: the endpoint runs from then on while a phone is paired.
`fireflies iroh status` shows it; settings.json `"iroh": false` turns it off.

A headless machine (no window, or a server that should answer before anyone
logs in) can run `fireflies iroh serve` itself instead, kept alive by a
launch agent:

```sh
FF=$(command -v fireflies)
cat > ~/Library/LaunchAgents/dev.fireflies.iroh.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.fireflies.iroh</string>
  <key>Program</key><string>$FF</string>
  <key>ProgramArguments</key><array><string>fireflies</string><string>iroh</string><string>serve</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/fireflies-iroh.log</string>
</dict></plist>
EOF
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.fireflies.iroh.plist
```

`ProgramArguments` starts with the name `fireflies` whatever `$FF` is
called: by another name (the bundle's `Fireflies`) the binary is the window.
Off again: `launchctl bootout gui/$(id -u)/dev.fireflies.iroh`. Then
`fireflies pair` finds it running and only opens the code.

On Linux the same with a systemd user unit:

```ini
# ~/.config/systemd/user/fireflies-iroh.service
[Service]
ExecStart=%h/.local/bin/fireflies iroh serve
Restart=on-failure
[Install]
WantedBy=default.target
```

The link's name, `fireflies`, is what makes the binary the CLI (for the
binary itself: `ExecStart=@/path/to/herdr-app fireflies iroh serve`). Then
`systemctl --user enable --now fireflies-iroh`, and
`loginctl enable-linger` to keep it running without a login session.

## Open

CloudKit pairing between Apple devices (no ticket), mosh over QUIC
datagrams, the connection order beside WireGuard (and remembering what
worked per network), a self-hosted relay (the setting is there, the relay is
not built), a LAN route that follows a changed address after pairing (the
phone keeps the `.local` name and the addresses of the moment), Windows (the
direct start is unbuilt there).
