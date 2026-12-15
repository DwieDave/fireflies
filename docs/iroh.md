# fireflies iroh: the phone's way in over iroh

The Fireflies phone app reaches a machine by SSH. On the same network (or a
VPN) it dials the machine's address; from anywhere else it can dial the
machine's iroh endpoint instead: `fireflies iroh serve`. iroh gives QUIC
between two ed25519 keys, direct where hole punching works and through a
relay otherwise. WireGuard stays; this is another way in, not a replacement.

The code is `crates/iroh-link` (package `fireflies-iroh`), used by this
binary (feature `iroh`, on by default) and by the iOS app through its
`fireflies` submodule. `src/cli.rs` only routes `fireflies iroh` to it.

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
- Nothing starts it by itself: the route is off until `serve` runs (a
  terminal, a launchd agent, a systemd user unit). The window does not start
  it (an open question, below). It needs no window: it works on a Linux
  machine with the CLI alone.
- Sessions over iroh are SSH only: no mosh (its UDP has no path there).

## Words

```
fireflies iroh serve [--ssh 127.0.0.1:22] [--relay n0|off|URL] [--bind ADDR[:PORT]] [--relay-only]
fireflies iroh pair [--name NAME] [--minutes 10] [--no-qr]   # a pairing ticket
fireflies iroh pair <endpoint-id> [--name NAME]              # let that phone in directly
fireflies iroh ticket [--no-qr]                              # the address alone
fireflies iroh list [--json] | unpair <id-start|name> | status [--json]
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

A `paired.json` of a newer version than this build reads is never written
over, and counts as "nobody is paired".

## Pairing

1. `fireflies iroh pair` makes 16 random bytes, keeps their SHA-256 with an
   expiry (10 minutes) in `pending.json`, and prints a ticket and its QR: the
   endpoint's address (id, relay, direct addresses, as `serve` published
   them), the machine's user name (the phone's form fills it in), and the code.
2. The phone takes the ticket in (paste on its machines form) and dials the
   endpoint with its own key on the ALPN `fireflies/pair/0`, sending
   `{"code":"<hex>","name":"iPhone"}`.
3. `serve` compares the code's hash with the pending ones (in constant
   time), removes it (single use, expired or not), and adds the connection's
   authenticated endpoint id to `paired.json`; it answers
   `{"ok":true}` or `{"ok":false,"error":"unknown-code|expired|too-many|bad-request"}`.
   Five wrong codes in a minute shut the door for a minute.
4. The phone then dials `fireflies/ssh/0` for its SSH session.

Without a code: the phone shows its endpoint id and the command
`fireflies iroh pair <its id> --name iPhone`; run it on the machine.

Why the code is safe enough: it has 128 random bits, works once, for ten
minutes, is stored only as a hash, and pairs exactly the key that presented
it (QUIC's handshake proves possession of the endpoint key). Whoever uses it
gets what a neighbour on the LAN has without it: sshd's login prompt.

## Ticket

Text `fireflies` + lowercase base32 of a postcard record
`V1 { addr: EndpointAddr, user: Option<String>, code: Option<[u8; 16]> }`,
the scheme of iroh-tickets' `endpoint…` tickets with our own kind. About 110
characters with a direct address and a code. The phone forgives spaces, line
breaks, upper case and a leading `fireflies iroh pair:`.

## Threat model

- **A stolen ticket**: within its ten minutes and before the phone used it,
  the thief can pair their own key and reach sshd's login, nothing more
  (no shell without a key in authorized_keys). `fireflies iroh list` shows
  every paired id with its name and time. After that, or a ticket from
  `ticket` (no code), it is an address, not a credential: unpaired
  connections are dropped. With n0's relays the endpoint id also lets anyone
  look up the machine's relay and IP addresses in n0's DNS (signed pkarr
  records): a metadata leak, like a public IP.
- **A stolen phone**: the phone's iroh key and SSH keys are in its Keychain
  (this device only, after first unlock). Unlocked, it reaches the machine
  from anywhere (over SSH alone: from the LAN or VPN). On the machine:
  `fireflies iroh unpair <name>` (a live connection goes too) and remove the
  phone's line from `~/.ssh/authorized_keys`.
- **A hostile relay** (n0's or any): sees both endpoint ids, IP addresses,
  timing and sizes, and can drop or delay; it cannot read or change anything
  (QUIC's TLS 1.3 between the two endpoint keys, SSH with the pinned host key
  inside) and cannot pose as the machine (the endpoint id is its key).
- **Anyone who knows the endpoint id**: can complete a QUIC handshake and is
  closed before sshd; at most a nuisance.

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

1. Remote Login on (System Settings › General › Sharing), so sshd listens
   on 127.0.0.1:22. `fireflies iroh serve` reaches it there.
2. Try it in a terminal: `fireflies iroh serve`. It prints its id and
   addresses; `fireflies iroh status` in another terminal shows the same.
3. To keep it running, a launch agent (written as you, loaded as you):

   ```sh
   FF=$(command -v fireflies)
   cat > ~/Library/LaunchAgents/dev.fireflies.iroh.plist <<EOF
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0"><dict>
     <key>Label</key><string>dev.fireflies.iroh</string>
     <key>ProgramArguments</key><array><string>$FF</string><string>iroh</string><string>serve</string></array>
     <key>RunAtLoad</key><true/>
     <key>KeepAlive</key><true/>
     <key>StandardErrorPath</key><string>$HOME/Library/Logs/fireflies-iroh.log</string>
   </dict></plist>
   EOF
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.fireflies.iroh.plist
   ```

   Off again: `launchctl bootout gui/$(id -u)/dev.fireflies.iroh`.
4. `fireflies iroh pair`: paste the ticket on the phone within ten minutes
   (copy it to the phone through the clipboard you share with it, or a note).

On Linux the same with a systemd user unit:

```ini
# ~/.config/systemd/user/fireflies-iroh.service
[Service]
ExecStart=%h/.local/bin/fireflies iroh serve
Restart=on-failure
[Install]
WantedBy=default.target
```

`systemctl --user enable --now fireflies-iroh`, and
`loginctl enable-linger` to keep it running without a login session.

## Open

CloudKit pairing between Apple devices (no ticket), mosh over QUIC
datagrams, the connection order beside WireGuard (and remembering what
worked per network), a self-hosted relay (the setting is there, the relay is
not built), the window starting the endpoint itself, a QR scanned by the
phone's camera (it pastes today).
