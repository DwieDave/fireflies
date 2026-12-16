// Pair a phone: the window's side of `fireflies pair` (the palette's "Pair a
// phone…", `mod.open phone-pair`). It runs `fireflies iroh pair --start
// --json` (this app's own CLI: it checks sshd, starts the endpoint, opens a
// one-time code) and shows the QR the Fireflies phone app scans: the LAN ssh
// route and the iroh address in one ticket. Under it the state (waiting with
// the time left, paired with <name>, expired) and the paired phones, each
// with unpair (`fireflies iroh unpair`, a second click confirms). Before the
// QR it says where the phone's SSH key goes. sshd off: where to turn Remote
// Login on, checked again every 2 s; the QR shows once it answers. An
// endpoint that does not start: why, and the last lines of its serve.log,
// with try again.
//
// It reads `<app home>/iroh/paired.json` every second (no process) to see
// the phone arrive. Closed while waiting, it closes its code
// (`fireflies iroh cancel`), so a photo of the QR is no use afterwards.
//
// Keys: esc closes, n a new code (once expired or paired), r checks again.
// Model and drawing helpers: pairing.ts (scripts/phone-pair.test.ts).

import { View, div } from "gpui-kit";
import type { AsyncContext, Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex } from "gpui-base";
import { exec, readTextFile, appHome, props, closeOverlay, theme, checking, settings } from "herdr";
import type { ExecResult, Theme } from "herdr";
import { button, frameBox, heading, titleBar, dot, hairline } from "@fireflies/look";
import { answerOf, phonesOf, stageOf, clock, runsOf, moduleSize, short, lanLine } from "./pairing.ts";
import type { Answer, Phone, Stage, Matrix } from "./pairing.ts";
import { Option, Schema } from "effect";

/** The QR's square on the card, quiet zone included (px). */
const QR_SPACE = 280;

/** How long the CLI may take: sshd's check, the endpoint's start (n0's relay can take seconds). */
const OPEN_LIMIT = 60_000;

const OverlayProps = Schema.Struct({ overlay: Schema.String });

/** This dialog's overlay id. */
const overlayId = (): string | null => Option.getOrNull(Option.map(Schema.decodeUnknownOption(OverlayProps)(props()), (p) => p.overlay));

/** An exec that could not start, as the result it would have given. */
const failed = (e: Error): ExecResult => ({ code: -1, stdout: "", stderr: e.message });

export default class PhonePair extends View {
  answer: Answer | null = null;
  phones: readonly Phone[] = [];
  now = Date.now() / 1000;
  /** An open or re-check is running. */
  opening = false;
  /** The phone whose unpair was clicked once (a second click unpairs). */
  armed: string | null = null;
  /** A line about the last unpair. */
  note = "";
  handle: FocusHandle | null = null;
  lastCheck = 0;

  override init(_props: Props | undefined, cx: AsyncContext): void {
    this.handle = cx.focus_handle();
    this.handle.focus();

    // `herdr-app check` runs init for real: nothing starts there.
    if (checking()) return;
    this.open(cx);
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  /** Opens a pairing (again): a new code and its QR. */
  open(cx: AsyncContext | Context): void {
    if (this.opening) return;

    this.opening = true;

    this.answer = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("fireflies", ["iroh", "pair", "--start", "--json"], { timeout: OPEN_LIMIT }).catch(failed);

      this.answer = answerOf(r.code, r.stdout, r.stderr);
      this.phones = await this.readPhones();
      this.opening = false;
      this.lastCheck = Date.now() / 1000;
      cx.notify();
    });
  }

  async readPhones(): Promise<readonly Phone[]> {
    return phonesOf(await readTextFile(`${appHome()}/iroh/paired.json`).catch(() => null));
  }

  /** Every second: the time, the paired list; sshd off: check again every 2 s. */
  tick(cx: AsyncContext): void {
    this.now = Date.now() / 1000;

    if (this.answer?.state === "sshd-off" && this.now - this.lastCheck >= 2) {
      this.open(cx);

      return;
    }

    cx.spawn(async (cx) => {
      this.phones = await this.readPhones();
      cx.notify();
    });
  }

  stage(): Stage {
    return stageOf(this.answer, this.phones, this.now);
  }

  unpair(phone: Phone, cx: Context): void {
    if (this.armed !== phone.id) {
      this.armed = phone.id;
      cx.notify();

      return;
    }

    this.armed = null;
    cx.spawn(async (cx) => {
      const r = await exec("fireflies", ["iroh", "unpair", phone.id]).catch(failed);

      this.note = r.code === 0 ? `unpaired ${phone.name}: its line left authorized_keys` : `unpair failed: ${(r.stderr || r.stdout).trim()}`;
      this.phones = await this.readPhones();
      cx.notify();
    });
  }

  /** Closed: an unused code is closed too. */
  override close(_cx: AsyncContext): void {
    const a = this.answer;

    if (a?.state === "open" && this.stage().kind === "waiting") void exec("fireflies", ["iroh", "cancel", a.code]).catch(() => null);
  }

  key(e: KeyEvent, cx: Context): void {
    const kind = this.stage().kind;

    if (e.key === "escape") {
      const id = overlayId();

      if (id !== null) closeOverlay(id);
    } else if (e.key === "n" && (kind === "expired" || kind === "paired" || kind === "failed")) {
      this.open(cx);
    } else if (e.key === "r" && (kind === "sshd-off" || kind === "off" || kind === "failed" || kind === "not-started")) {
      this.open(cx);
    } else {
      return;
    }

    cx.stop_propagation();
  }

  render(cx: Context): Element {
    const t = theme();
    const stage = this.stage();

    const root = v_flex().id("phone-pair").size_full().min_h(0).bg(t.background).text_size(12).text_color(t.foreground)
      .on_key_down((e: KeyEvent, cx: Context) => this.key(e, cx));

    const focused = this.handle === null ? root : root.track_focus(this.handle);

    return frameBox(t, focused
      .child(titleBar(t, { id: "pp-title", art: "plug", plain: "plug", title: "Pair a phone" }, [div().flex_1(), div().text_size(11).text_color(t.dim).child("esc")]))
      .child(v_flex().id("pp-body").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(12)
        .child(this.main(t, stage, cx))
        .child(this.paired(t, cx))));
  }

  main(t: Theme, stage: Stage, cx: Context): Element {
    switch (stage.kind) {
      case "starting":
        return line(t, t.working, "Checking sshd and starting this machine's endpoint…");

      case "off":
        return v_flex().gap(6).child(line(t, t.blocked, "The phone's way in is off.")).child(small(t, "settings.json: \"iroh\": true turns it on (r checks again)."));

      case "sshd-off":
        return v_flex().id("pp-sshd").gap(6)
          .child(line(t, t.blocked, `sshd does not answer at ${stage.ssh}.`))
          .child(small(t, `The phone signs in over SSH: ${stage.hint}.`))
          .child(small(t, "The QR shows here once it answers (checked every 2 s)."));

      case "failed":
        return v_flex().gap(6).child(line(t, t.blocked, "The pairing could not open.")).child(small(t, stage.why))
          .child(this.action(t, "pp-again", "Try again", cx));

      case "not-started":
        return v_flex().id("pp-not-started").gap(6)
          .child(line(t, t.blocked, "This machine's endpoint did not start."))
          .child(small(t, `${stage.why[0]?.toUpperCase() ?? ""}${stage.why.slice(1)}. The last lines of ${stage.log}:`))
          .child(logLines(t, stage.tail))
          .child(this.action(t, "pp-again", "Try again (r)", cx));

      default:
        return this.qrPart(t, stage, cx);
    }
  }

  /** The note on the key, the QR, the state under it, the route. */
  qrPart(t: Theme, stage: Stage, cx: Context): Element {
    const a = this.answer;

    if (a?.state !== "open") return div();

    const keys = a.authorized_keys ?? "~/.ssh/authorized_keys";

    const state = stage.kind === "paired"
      ? line(t, t.done, `Paired with ${stage.phone.name} (${short(stage.phone.id)}).`)
      : stage.kind === "waiting"
        ? line(t, t.working, `Waiting for the phone · ${clock(stage.left)} left · the code works once`)
        : line(t, t.blocked, "The code expired.");

    return v_flex().gap(10)
      .child(small(t, `Scanning puts the phone's SSH key into ${keys} as one line marked fireflies-phone <its id>; unpairing takes it out.`))
      .child(h_flex().justify_center().child(qrPlate(a.qr, stage.kind === "waiting")))
      .child(div().id("pp-state").child(state))
      .child(small(t, `On the phone: Fireflies › + › scan QR. Route: ${lanLine(a.lan)} ${short(a.id)}.`))
      .child(stage.kind === "waiting" ? div() : this.action(t, "pp-new", "New code (n)", cx));
  }

  action(t: Theme, id: string, label: string, cx: Context): Element {
    return h_flex().child(button(t, h_flex().id(id).h(26).px(10).items_center().child(label)).on_click(() => this.open(cx)));
  }

  /** The paired phones, each with unpair. */
  paired(t: Theme, cx: Context): Element {
    const rows = this.phones.map((p) => {
      const armed = this.armed === p.id;

      return h_flex().id(`pp-phone-${p.id}`).gap(8).items_center().h(26)
        .child(dot(t.done))
        .child(div().flex_1().truncate().child(`${p.name} · ${short(p.id)}`))
        .child(button(t, h_flex().id(`pp-unpair-${p.id}`).h(22).px(8).items_center().child(armed ? "unpair? click again" : "unpair"))
          .on_click(() => this.unpair(p, cx)));
    });

    return v_flex().gap(6)
      .child(h_flex().gap(8).items_center().child(heading(t, "Paired phones")).child(hairline(t)))
      .children(rows.length > 0 ? rows : [small(t, "None yet.")])
      .child(this.note === "" ? div() : small(t, this.note));
  }
}

function line(t: Theme, color: Theme["done"], text: string): Element {
  return h_flex().gap(8).items_center().child(dot(color)).child(div().text_color(t.foreground).child(text));
}

function small(t: Theme, text: string): Element {
  return div().text_size(11).text_color(t.muted).child(text);
}

/** serve.log's lines as they are, in the terminal's font. */
function logLines(t: Theme, tail: readonly string[]): Element {
  const lines = tail.length > 0 ? tail : ["(nothing new in serve.log)"];

  const code = settings().font_family || "JetBrains Mono";

  return v_flex().id("pp-log").p(8).rounded(4).bg(t.surface).font_family(code).text_size(11).text_color(t.foreground)
    .children(lines.map((l) => div().child(l)));
}

/** The QR on white with its quiet zone, dark runs drawn black (phones read dark on light). */
export function qrPlate(m: Matrix, live: boolean): Element {
  const px = moduleSize(m, QR_SPACE);
  const side = (m.width + 8) * px;

  return div().id("pp-qr").relative().size(side).flex_none().bg("#ffffff").opacity(live ? 1 : 0.25)
    .children(runsOf(m).map((r) => div().absolute().left((r.x + 4) * px).top((r.y + 4) * px).w(r.w * px).h(px).bg("#000000")));
}
