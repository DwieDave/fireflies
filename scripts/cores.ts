// The two cores as `core()` answers them (defaults/herdr.d.ts), for tests that check a mod under both.
export type Core = { command: "ffc" | "hc"; name: "fireflies-core" | "herdr-core"; env: "FF_" | "HC_"; path: string };

export const HC: Core = { command: "hc", name: "herdr-core", env: "HC_", path: "/home/test/.local/bin/herdr-core" };
export const FFC: Core = { command: "ffc", name: "fireflies-core", env: "FF_", path: "/home/test/.local/bin/ffc" };
export const CORES = [HC, FFC] as const;
