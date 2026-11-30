// The preview's tests, in one place (the pane, preview/main.ts, over the
// viewer library, @fireflies/viewer):
// - the one stand-in for herdr: what the viewer reads in a render, a key or
//   a press (theme, layout, device, settings, props, shared state, panes,
//   run, the native views' answers), plain values the test sets, no app
//   calls that wait; every run(name, args) and every native call recorded;
// - gpui-kit and gpui-base as recorders (draw-record.ts), the native view
//   among them;
// - the states the draw tests show a file in (`STATES`): every way of
//   showing one, set on the view as a read leaves it (no reads run here).
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { layouts, make } from "./draw-record.ts";

export { byId, callOf, handler, kids, layouts, texts, theme, tree } from "./draw-record.ts";

/** What the window shows: a test sets and reads these. */
export interface PreviewHost {
  props: unknown;
  readonly shared: Record<string, unknown>;
  layout: unknown;
  device: DeviceInfo;
  /** The system's native views (a PDF view, the player): the desktop's Mac has them. */
  native: boolean;
  readonly commands: [string, unknown][];
  readonly calls: [string, string, unknown][];
}

export const newHost = (): PreviewHost => ({ props: null, shared: {}, layout: layouts.nocturne, device: DESKTOP, native: true, commands: [], calls: [] });

let looks = 0;

/** Draws in `name`'s look on `d` from the next turn (a new layout name: the look library reads it
 *  again; the look and the device are read once a turn). */
export function use(host: PreviewHost, name: "nocturne" | "main", d: DeviceInfo = DESKTOP): void {
  looks += 1;
  host.layout = layouts[name];
  host.shared.layout = `${name}-${looks}`;
  host.device = d;
}

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file). */
export function standIn(host: PreviewHost, theme: unknown): void {
  // What waits on the app (a read, the next command): no draw test asks it.
  const never = () => {
    throw new Error("the preview's draw tests run no reads");
  };

  mock.module("herdr", () => ({
    theme: () => theme, layout: () => host.layout, device: () => host.device, props: () => host.props,
    settings: () => ({ zoom: 1, font_family: "", ui_font_family: "Departure Mono" }), window: () => ({ platform: "macos" }),
    home: () => "/home/me", appHome: () => "/app", keys: () => [],
    shared: (k: string) => host.shared[k] ?? null, setShared: (k: string, v: unknown) => { host.shared[k] = v; return null; },
    panes: () => [], spaces: () => [], focused: () => null, terminals: () => [],
    run: (name: string, args: unknown) => { host.commands.push([name, args]); return null; },
    notify: () => null, openOverlay: () => "o1", closeOverlay: () => null, highlight: () => [], languageOf: () => null,
    nativeViewCapabilities: () => ({ available: host.native }),
    nativeViewCall: (id: string, method: string, args: unknown) => { host.calls.push([id, method, args]); return null; },
    nativeView: { new: make("nativeView") },
    nextNativeViewEvent: never, nextCommand: never, watchFolder: never,
    exec: never, readTextFile: never, writeTextFile: never,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), image: make("image"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), TextView: { markdown: make("markdown") } }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

const info = (bytes: number, width = 0, height = 0, format: string | null = null) => ({ bytes, width, height, format, orientation: 1, animated: false, frames: null });

/** A picture shown fitted in an 800x560 pane, the third of five in its folder. */
const PICTURE = {
  path: "/home/me/pics/moon.png", kind: "image", how: { how: "image" }, info: info(245_000, 1920, 1080, "png"),
  src: "cache/preview/1-245000.png", copy: { name: "1-245000.png", abs: "/app/cache/preview/1-245000.png", format: "png" },
  names: ["a.png", "b.jpg", "moon.png", "sky.webp", "z.gif"], port: { width: 800, height: 560 },
};

const CSV = [["name", "size", "kind"], ["moon", "3474", "rock"], ["earth", "12742", "home"], ["mars", "6779", "rock"]];

const PATCH = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n const c = 4;\ndiff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-x\n+y\n";

/** A state: what a read left on the view (the viewer's own fields). `table` and `patch` are made with the library's parsers. */
export interface State {
  readonly set: Record<string, unknown>;
  readonly table?: readonly (readonly string[])[];
  readonly patch?: string;
}

/** The states the draw tests show: every way of showing a file, and what's said instead. */
export const STATES: Record<string, State> = {
  picture: { set: PICTURE },
  actual: { set: { ...PICTURE, view: { fit: false, scale: 1, x: 0, y: 0, rot: 0 } } },
  turned: { set: { ...PICTURE, view: { fit: true, scale: 0.29, x: 0, y: 0, rot: 1 }, checker: false } },
  keys: { set: { ...PICTURE, keysShown: true } },
  narrow: { set: { ...PICTURE, port: { width: 300, height: 400 } } },
  pages: { set: { path: "/home/me/docs/paper.pdf", kind: "pdf", how: { how: "raster", tool: "pdftoppm" }, info: info(1_200_000, 1224, 1584, "png"), src: "cache/preview/p3.png", copy: { name: "p.pdf", abs: "/app/cache/preview/p.pdf", format: "pdf" }, page: 3, pages: 12, names: ["paper.pdf"], port: { width: 800, height: 560 } } },
  pdf: { set: { path: "/home/me/docs/paper.pdf", kind: "pdf", how: { how: "native", view: "pdf" }, info: info(1_200_000), local: "/app/cache/preview/p.pdf", pdf: { page: 2, pageCount: 9, scale: 1.2, autoScales: false }, names: ["paper.pdf"], port: { width: 800, height: 560 } } },
  video: { set: { path: "/home/me/clips/talk.mp4", kind: "video", how: { how: "native", view: "media" }, info: info(48_000_000), local: "/app/cache/preview/v.mp4", media: { duration: 125 }, names: ["talk.mp4"], port: { width: 800, height: 560 } } },
  table: { set: { path: "/home/me/data/planets.csv", kind: "table", how: { how: "table" }, info: info(120), names: ["planets.csv", "stars.csv"], port: { width: 800, height: 560 } }, table: CSV },
  sqlite: { set: { path: "/home/me/data/app.db", kind: "sqlite", how: { how: "table" }, info: info(40_960), db: { tables: [{ name: "users", type: "table" }, { name: "recent", type: "view" }], at: 0 }, names: ["app.db"], port: { width: 800, height: 560 } }, table: CSV },
  patch: { set: { path: "/home/me/work/fix.patch", kind: "diff", how: { how: "diff" }, info: info(300), names: ["fix.patch"], port: { width: 800, height: 560 } }, patch: PATCH },
  none: { set: { path: "/home/me/work/blob.heic", kind: "image", how: { how: "none", why: "no converter" }, info: info(10), error: "This picture needs a converter (sips)", names: ["blob.heic"], port: { width: 800, height: 560 } } },
  reading: { set: { path: "/home/me/pics/moon.png", kind: "image", how: { how: "image" }, busy: "Reading…", names: [], port: { width: 800, height: 560 } } },
  remote: { set: { ...PICTURE, on: "box" } },
};
