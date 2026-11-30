// @fireflies/look: the chrome of Fireflies' mods, drawn the way the shown
// layout asks (docs/plain-look.md): Nocturne's dithered, square look where the
// layout's scrim is dithered, herdr-app's plain one elsewhere (`main`, a
// person's own layout). Each primitive draws exactly today's Nocturne chrome in
// Nocturne.
//
//   import { fill, rule, lit, veil, plate } from "@fireflies/look";
//   import { density, phone, touchRow, actionBar } from "@fireflies/look";   // a finger's sizes and parts (density.ts, touch.ts)
//
// layout-look.ts and tones.ts are copies of the mods' until wave 0a serves
// them as @fireflies/layout-look and @fireflies/tones; then these import them
// by name and the copies go.

export * from "@fireflies/layout-look";

export * from "@fireflies/tones";

export * from "./paint.ts";

export * from "./icons.ts";

export * from "./text.ts";

export * from "./chrome.ts";

export * from "./cards.ts";

export * from "./density.ts";

export * from "./touch.ts";
