// The orchestra desk's fixtures: this session's batch (2026-12-17), anonymised
// (Developer, a home of /home/dev written ~/… in the log), at the four moments
// of the concept (orch-concept-out/concept-a.html): 09:58 working, 10:07 a
// firefly blocked, 10:31 a merge with a red test, 12:40 all idle. The shapes
// are herdr-core's terminal listing (address, state, status, status_ms, cwd,
// foreground.cwd, labels), the notifications mod's items, df -kP's lines, the
// desk's git probes' lines and the batch log bin/orchestra writes.

export const HOME = "/home/dev";
export const APP_HOME = "/home/dev/.config/fireflies/app";
export const LOG = "/Volumes/data/coding/fireflies-wt/batch-2026-12-17.jsonl";
export const BAR_LOG = "/Volumes/data/coding/fireflies-ios-wt/integrate-test-host.log";

const IOS = "~/Documents/personal/coding/fireflies-ios";
const FF = "~/Documents/personal/coding/fireflies";
export const IOS_ROOT = `${HOME}/Documents/personal/coding/fireflies-ios`;
export const FF_ROOT = `${HOME}/Documents/personal/coding/fireflies`;
const IOS_WT = "/Volumes/data/coding/fireflies-ios-wt";
const FF_WT = "/Volumes/data/coding/fireflies-wt";

/** A time on the batch's day (or `day`), as bin/orchestra writes it. */
export const at = (hm: string, day = "2026-12-17") => `${day}T${hm}:00+0100`;

/** The ms of a time on the batch's day. */
export const ms = (hm: string, day = "2026-12-17") => Date.parse(`${day}T${hm}:00+01:00`);

type Ev = Record<string, unknown>;

const spawn = (t: string, name: string, terminal: string, repo: string, wt: string, item: string, day?: string): Ev => ({
  t: at(t, day), ev: "spawn", from: "t2d4", name, terminal, repo, worktree: `${wt}/${name}`, branch: `feat/${name}`, base: "integrate",
  brief: `${wt}/briefs/${name}.md`, item,
});

/** 09:58: four working, the simulator slot held, a bar running, two asks. */
export const MAIN: Ev[] = [
  spawn("10:12", "brew", "t1zr", FF, FF_WT, "release", "2026-12-08"),
  { t: at("16:40", "2026-12-08"), ev: "report", name: "brew", item: "release", line: "released v0.1.16-1 by hand; the workflow has never run", file: `${FF_WT}/brew-report.md`, ok: true },
  { t: at("16:41", "2026-12-08"), ev: "wait", name: "brew", for: "you", text: "Apple signing secrets in the release workflow" },
  { t: at("16:42", "2026-12-08"), ev: "ask", from: "t2d4", id: "brew-secrets", kind: "yours", title: "Apple signing secrets for the release workflow", detail: "only you can add them · brew-report.md says which", path: `${FF_WT}/brew-report.md` },
  { t: at("11:02", "2026-12-04"), ev: "ask", from: "t2d4", id: "push-ios", kind: "push", title: "Push fireflies-ios integrate to main", detail: "14 commits · cc81cd8 · git push origin integrate:main", cmd: "git push origin integrate:main", yes: "push" },
  spawn("14:00", "herdr-host", "t2c9", IOS, IOS_WT, "host module", "2026-12-16"),
  { t: at("15:20", "2026-12-16"), ev: "report", name: "herdr-host", item: "host module", line: "editor follow-ups listed in herdr-host-report.md", file: `${IOS_WT}/herdr-host-report.md`, ok: true },
  { t: at("15:22", "2026-12-16"), ev: "merge", from: "t2d4", name: "herdr-host", item: "host module", repo: IOS, into: "integrate", commit: "b41e2a7" },
  { t: at("15:40", "2026-12-16"), ev: "bar", from: "t2d4", repo: IOS, commit: "b41e2a7", state: "green", passed: 201, failed: [] },
  { t: at("15:46", "2026-12-16"), ev: "ship", from: "t2d4", repo: IOS, what: "the host module, on main", commit: "b41e2a7" },
  spawn("09:10", "ios-look", "t2dx", IOS, IOS_WT, "3b"),
  spawn("09:11", "iroh", "t2j6", IOS, IOS_WT, "6"),
  spawn("09:12", "ios-connect", "t2ht", IOS, IOS_WT, "c"),
  { t: at("09:22"), ev: "send", from: "t2d4", to: "ios-look", item: "3b", text: "Item 3b: the Nerd Font fallback; then 4 and 5" },
  { t: at("09:22"), ev: "send", from: "t2d4", to: "iroh", item: "6", text: "Item 6: notifications" },
  { t: at("09:22"), ev: "send", from: "t2d4", to: "ios-connect", item: "c", text: "Item c: web panes" },
  spawn("09:23", "orch-concept", "t2q8", FF, FF_WT, "concept"),
  { t: at("09:31"), ev: "report", name: "ios-connect", item: "c", line: "merged integrate; designing the proxy on direct-tcpip", file: `${IOS_WT}/ios-connect-report.md`, ok: true },
  { t: at("09:44"), ev: "slot", from: "t2d4", slot: "simulator", holder: "ios-look", queue: ["iroh", "ios-connect"], why: "boot disk 12 GB free, floor 8" },
  { t: at("09:49"), ev: "wait", name: "iroh", for: "slot:simulator" },
  { t: at("09:51"), ev: "report", name: "ios-look", item: "3b", line: "3b done: the Nerd Font fallback, look-proof l14", file: `${IOS_WT}/ios-look-report.md`, shots: `${IOS_WT}/ios-look-shots/nerd`, ok: true },
  { t: at("09:52"), ev: "merge", from: "t2d4", name: "ios-look", item: "3b", repo: IOS, into: "integrate", commit: "7e1a0c2" },
  { t: at("09:52"), ev: "bar", from: "t2d4", repo: IOS, commit: "7e1a0c2", state: "run", log: BAR_LOG },
  { t: at("09:53"), ev: "send", from: "t2d4", to: "ios-look", item: "4", text: "Item 4: the pane map" },
];

/** 10:07: the bar went green; iroh stopped on a permission prompt. */
export const BLOCKED: Ev[] = [
  ...MAIN,
  { t: at("10:02"), ev: "bar", from: "t2d4", repo: IOS, commit: "7e1a0c2", state: "green", passed: 212, failed: [] },
];

/** 10:31: ios-look's pane map merged and one host test failed; 4a sent back. */
export const RED: Ev[] = [
  ...BLOCKED,
  { t: at("10:12"), ev: "slot", from: "t2d4", slot: "simulator", holder: "iroh", queue: ["ios-connect"], why: "ios-look released it" },
  { t: at("10:24"), ev: "report", name: "ios-look", item: "4", line: "item 4 done: the pane map, look-proof l15", file: `${IOS_WT}/ios-look-report.md`, ok: true },
  { t: at("10:25"), ev: "merge", from: "t2d4", name: "ios-look", item: "4", repo: IOS, into: "integrate", commit: "5d02e9a" },
  { t: at("10:29"), ev: "bar", from: "t2d4", repo: IOS, commit: "5d02e9a", state: "red", passed: 217, failed: ["pane_map::three_way_split_keeps_proportions"], log: BAR_LOG },
  { t: at("10:30"), ev: "send", from: "t2d4", to: "ios-look", item: "4a", text: "fix the three-way split's rounding" },
];

/** 12:40: nothing works; both bars green, fireflies shipped, two asks and a pick left. */
export const IDLE: Ev[] = [
  ...RED,
  { t: at("10:44"), ev: "report", name: "orch-concept", item: "concept", line: "two concepts, A desk and B rail, with the batch log they read", file: `${FF_WT}/orch-concept-report.md`, ok: true },
  { t: at("10:45"), ev: "wait", name: "orch-concept", for: "you", text: "your pick: concept A or B" },
  { t: at("10:46"), ev: "ask", from: "t2d4", id: "pick-orch", kind: "yours", title: "Pick a concept: A desk or B rail", detail: "orch-concept-out/README.md", path: `${FF_WT}/orch-concept-out/README.md` },
  { t: at("11:20"), ev: "report", name: "ios-look", item: "4a", line: "4a done: the widths add up to 1", ok: true },
  { t: at("11:22"), ev: "merge", from: "t2d4", name: "ios-look", item: "4a", repo: IOS, into: "integrate", commit: "8c03b11" },
  { t: at("11:52"), ev: "report", name: "ios-look", item: "5", line: "item 5 done: blocked agents answered from the phone; 4a fixed", ok: true },
  { t: at("11:53"), ev: "merge", from: "t2d4", name: "ios-look", item: "5", repo: IOS, into: "integrate", commit: "91aa0e4" },
  { t: at("12:05"), ev: "report", name: "iroh", item: "6", line: "notifications: sender, registration, settings; sim+ui shots", ok: true },
  { t: at("12:06"), ev: "merge", from: "t2d4", name: "iroh", item: "6", repo: IOS, into: "integrate", commit: "e27b4c9" },
  { t: at("12:21"), ev: "report", name: "ios-connect", item: "c", line: "web panes through the machine, by address and over iroh", ok: true },
  { t: at("12:22"), ev: "merge", from: "t2d4", name: "ios-connect", item: "c", repo: IOS, into: "integrate", commit: "a91f3d0" },
  { t: at("12:31"), ev: "bar", from: "t2d4", repo: IOS, commit: "a91f3d0", state: "green", passed: 236, failed: [] },
  { t: at("12:36"), ev: "ship", from: "t2d4", repo: FF, what: "main → origin", commit: "40f78a5" },
  { t: at("12:38"), ev: "ask", from: "t2d4", id: "switch", kind: "yours", title: "darwin-rebuild switch, then restart Fireflies", detail: "nix build ok · uncommitted in /private/etc/nix-darwin: flake.lock", cmd: "sudo darwin-rebuild switch --flake /private/etc/nix-darwin" },
];

/** The log's text: a JSON object a line, as bin/orchestra appends them; `extra` lines as they are. */
export const logText = (events: Ev[], extra: string[] = []) => [...events.map((e) => JSON.stringify(e)), ...extra].join("\n") + "\n";

type Status = "working" | "blocked" | "done" | "idle";

const term = (address: string, name: string, cwd: string, status: Status | null, labels: Record<string, string> = {}, since = ms("09:20")) => ({
  address, state: "live", status, status_ms: since, cwd, foreground: { cwd }, name: status === null ? "zsh" : "claude",
  labels: { "herdr.space": "sp1", "nocturne.name": name, ...labels },
});

/** The terminals at a moment: each firefly's status; `labelled` false: tier 0 (no orchestra labels at all), "by": tier 1 (no log). */
export function terminals(status: Record<string, Status>, labelled: boolean | "by" = true, since: Record<string, number> = {}) {
  const by = (brief: string): Record<string, string> => (labelled === false ? {} : { "orchestra.by": "t2d4", "orchestra.brief": brief });
  const f = (address: string, name: string, wt: string) => term(address, name, `${wt}/${name}`, status[name] ?? "idle", by(`${wt}/briefs/${name}.md`), since[name]);

  return [
    term("t2d4", "orchestrator", FF_ROOT, "working", labelled === true ? { "orchestra.log": LOG } : {}),
    f("t2dx", "ios-look", IOS_WT),
    f("t2j6", "iroh", IOS_WT),
    f("t2ht", "ios-connect", IOS_WT),
    f("t2c9", "herdr-host", IOS_WT),
    f("t2q8", "orch-concept", FF_WT),
    f("t1zr", "brew", FF_WT),
    term("t3aa", "shell", "/Volumes/data/coding/fireflies-wt/integrate", null),
    { address: "t1aa", state: "finished", status: null, cwd: "/tmp", labels: {} },
  ];
}

export const AT_MAIN = { "ios-look": "working", iroh: "working", "ios-connect": "working", "herdr-host": "idle", "orch-concept": "working", brew: "idle" } as const;
export const AT_BLOCKED = { ...AT_MAIN, iroh: "blocked" } as const;
export const AT_RED = { ...AT_MAIN } as const;
export const AT_IDLE = { "ios-look": "idle", iroh: "done", "ios-connect": "idle", "herdr-host": "idle", "orch-concept": "done", brew: "idle" } as const;

/** The agents as the app lists them (address and status), from the terminals. */
export const agentsOf = (terms: ReturnType<typeof terminals>) => terms.flatMap((t) => (t.state === "live" && t.status !== null ? [{ address: t.address, status: t.status }] : []));

/** The notifications mod's item for iroh's prompt (its shared items, the fields any reader sees). */
export const IROH_NOTE = {
  id: "t2j6:permission", address: "t2j6", machine: null, adapter: "claude", type: "permission", status: "blocked", kind: null, msg: "", name: "iroh",
  program: "claude", app: "claude", logo: "", space: "sp1", spaceName: "fireflies", tab: "tb1", tabName: "iroh", tabIndex: 3, since: ms("10:05"),
  request: null, tail: null, answerable: true, title: "Bash: security find-identity -v -p codesigning", line: "List the code signing identities in the login keychain",
};

/** GIT_PROBE's answer per folder: top, git dir, common dir, branch, base, "behind\tahead". */
const wt = (top: string, root: string, branch: string, behind: number, ahead: number) => [top, `${root}/.git/worktrees/${top.split("/").at(-1)}`, `${root}/.git`, branch, "integrate", `${behind}\t${ahead}`].join("\n") + "\n";

export const GIT: Record<string, string> = {
  [FF_ROOT]: [FF_ROOT, `${FF_ROOT}/.git`, `${FF_ROOT}/.git`, "main", "integrate", "0\t0"].join("\n") + "\n",
  [`${IOS_WT}/ios-look`]: wt(`${IOS_WT}/ios-look`, IOS_ROOT, "feat/ios-look", 0, 1),
  [`${IOS_WT}/iroh`]: wt(`${IOS_WT}/iroh`, IOS_ROOT, "feat/iroh", 0, 3),
  [`${IOS_WT}/ios-connect`]: wt(`${IOS_WT}/ios-connect`, IOS_ROOT, "feat/ios-connect", 0, 0),
  [`${IOS_WT}/herdr-host`]: wt(`${IOS_WT}/herdr-host`, IOS_ROOT, "feat/herdr-host", 42, 0),
  [`${FF_WT}/orch-concept`]: wt(`${FF_WT}/orch-concept`, FF_ROOT, "feat/orch-concept", 0, 0),
  [`${FF_WT}/brew`]: wt(`${FF_WT}/brew`, FF_ROOT, "feat/brew", 0, 0),
};

/** REPO_PROBE's answer per repository: the default branch, the integration head, commits main lacks. */
export const REPOS: Record<string, string> = {
  [IOS_ROOT]: "main\ncc81cd8\n14\n",
  [FF_ROOT]: "main\n40f78a5\n0\n",
};

/** df -kP: the boot disk with 12 GB free, the data disk with 356 GB. */
export const DF = [
  "Filesystem     1024-blocks      Used Available Capacity Mounted on",
  "/dev/disk3s1s1   482797652 470214740  12582912      98% /",
  "/dev/disk5s1    1953514584 1580221528 373293056     81% /Volumes/data",
].join("\n") + "\n";

/** settings.json with the orchestra section: the disks' floors. */
export const SETTINGS = JSON.stringify({ zoom: 0.9, orchestra: { disks: [{ mount: "/", floor: 8, name: "boot" }, { mount: "/Volumes/data", floor: 50, name: "data" }] } });

/** A running bar's log: 118 of 212 passed so far. */
export const BAR_RUNNING = [...Array.from({ length: 118 }, (_, i) => `test host::case_${i} ... ok`), "test host::slow_one ... "].join("\n") + "\n";

/** A report as a firefly writes it. */
export const REPORT = [
  "# ios-look: report",
  "",
  "## 3b",
  "- changed: Symbols Nerd Font Mono bundled (OFL, in the notices), the terminal's fallback for E000–F8FF",
  "- verified: host test for the ranges; look-proof l14: eza --icons, a powerline prompt",
  "- not verified: on a device",
  "- commits: 7e1a0c2",
  "- next: item 4, the pane map: holds the simulator slot",
].join("\n") + "\n";

/** iroh's screen while it waits on the prompt. */
export const IROH_SCREEN = [
  " Bash command",
  "   security find-identity -v -p codesigning",
  "   List the code signing identities in the login keychain",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and don't ask again for security commands in /Volumes/data/coding/fireflies-ios-wt/iroh",
  "   3. No, and tell Claude what to do differently (esc)",
].join("\n");
