// The Homebrew release (docs: README's Install, FIREFLIES.md): scripts/package-fireflies
// packs Fireflies.app, scripts/render-cask fills distribution/homebrew/fireflies.rb.tmpl,
// .github/workflows/fireflies-release.yml publishes both. These pin what the three
// have to agree on: the tag, the tarball's name, the bundle's executable, the commands.
import { test, expect } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(root + p, "utf8");

const group = (text: string, re: RegExp) => {
  const m = text.match(re);

  if (!m) throw new Error(`${re} not found`);

  return m[1];
};

const template = read("distribution/homebrew/fireflies.rb.tmpl");
const pack = read("scripts/package-fireflies");
const workflow = read(".github/workflows/fireflies-release.yml");
const version = group(read("Cargo.toml"), /^version = "(.*)"/m);
const sha = "a".repeat(64);

const render = (release: string, files: Record<string, string>) => {
  const dist = mkdtempSync(join(tmpdir(), "render-cask-"));

  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, name), text);

    return spawnSync("sh", [root + "scripts/render-cask", release, dist], { encoding: "utf8" });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
};

const tarball = (release: string) => `Fireflies-${release}-macos-aarch64.tar.gz`;

test("render-cask fills the version and the tarball's checksum", () => {
  const r = render("0.1.16-1", { [tarball("0.1.16-1") + ".sha256"]: `${sha}  ${tarball("0.1.16-1")}\n` });
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('version "0.1.16-1"');
  expect(r.stdout).toContain(`sha256 "${sha}"`);
  expect(r.stdout).not.toMatch(/@[A-Z0-9_]+@/);
});

test("render-cask prints nothing without a good checksum or release", () => {
  for (const [release, files] of [
    ["0.1.16-1", {}],
    ["0.1.16-1", { [tarball("0.1.16-1") + ".sha256"]: "not-a-sum  x\n" }],
    ["0.1.16", { [tarball("0.1.16") + ".sha256"]: `${sha}  x\n` }],
  ] as const) {
    const r = render(release, files);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe("");
  }
});

test("the cask downloads what package-fireflies packs, from the tag the workflow publishes", () => {
  // package-fireflies' tarball name, with the release in it.
  expect(pack).toContain('out="dist/Fireflies-$release-macos-aarch64.tar.gz"');
  expect(template).toContain(
    'url "https://github.com/DwieDave/fireflies/releases/download/fireflies-v#{version}/Fireflies-#{version}-macos-aarch64.tar.gz"',
  );
  // The workflow runs on those tags and takes the release from them.
  expect(workflow).toContain('tags: ["fireflies-v*"]');
  expect(workflow).toContain("release=${GITHUB_REF_NAME#fireflies-v}");
  // Herdr's own release.yml publishes `v*` tags to its bucket: never ours.
  expect(read(".github/workflows/release.yml")).toContain('tags: ["v*"]');
  // livecheck reads the same tags.
  const regex = group(template, /regex\(\/(.*)\/i\)/);
  expect(new RegExp(regex).exec(`fireflies-v${version}-3`)?.[1]).toBe(`${version}-3`);
  expect(new RegExp(regex).test(`v${version}`)).toBe(false);
});

test("the cask's app and commands are the bundle package-fireflies builds", () => {
  expect(pack).toContain('app="$work/Fireflies.app"');
  expect(pack).toContain('cp target/release/herdr-app "$app/Contents/MacOS/Fireflies"');
  expect(pack).toContain("<key>CFBundleExecutable</key><string>Fireflies</string>");
  expect(template).toContain('app "Fireflies.app"');
  const binaries = [...template.matchAll(/binary "([^"]+)", target: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
  expect(binaries).toEqual([
    ["#{appdir}/Fireflies.app/Contents/MacOS/Fireflies", "fireflies"],
    ["#{appdir}/Fireflies.app/Contents/MacOS/Fireflies", "ff"],
  ]);
  // herdr-app stays the app's own ~/.local/bin link (src/core_bin/cli_link.rs):
  // Herdr's cask links a binary of that name, and both casks may stay installed.
  expect(template).not.toContain('target: "herdr-app"');
});

test("the packed app never updates itself from Herdr's bucket", () => {
  // src/update.rs: HERDR_APP_RELEASE at build time turns on the updater (releases.herdr.dev).
  expect(read("src/update.rs")).toContain('option_env!("HERDR_APP_RELEASE")');
  expect(pack).toContain("env -u HERDR_APP_RELEASE cargo build --release --locked");
  expect(pack).not.toMatch(/^\s*(export )?HERDR_APP_RELEASE=/m);
  expect(template).not.toContain("auto_updates");
});

test("zap trashes Fireflies' own folders, never Herdr's or the core's", () => {
  const zap = group(template, /zap trash: \[([\s\S]*?)\]/);
  const paths = [...zap.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  expect(paths).toEqual(["~/.cache/fireflies", "~/.config/fireflies", "~/.local/state/fireflies"]);
});

test("the release step signs with the Chromium entitlements, notarizes only with a certificate", () => {
  expect(pack).toContain('scripts/mac-sign "$app/Contents/MacOS/fireflies-cef-helper" "$entitlements"');
  expect(pack).toContain('scripts/mac-sign "$app" "$entitlements"');
  const entitlements = read("scripts/fireflies-entitlements.plist");

  for (const key of ["allow-jit", "allow-unsigned-executable-memory", "disable-library-validation"])
    expect(entitlements).toContain(`com.apple.security.cs.${key}`);
  expect(read("scripts/mac-sign")).toContain('entitlements=${2:-$(dirname "$0")/macos-entitlements.plist}');
  expect(pack).toContain('if [[ -n ${APPLE_CERTIFICATE_P12:-} && -n ${APPLE_API_KEY:-} ]]; then');
});

test("Chromium goes inside the app, where it runs in CEF's sandbox, unless left out on purpose", () => {
  expect(pack).toContain('if [[ ${FIREFLIES_CHROMIUM_BUNDLE:-1} != 0 ]]; then');
  expect(pack).toContain('"$app/Contents/MacOS/fireflies-cef-helper" --fireflies-bundle "$app" "$framework" dev.herdr.app');
  // No framework found is an error, never an app that quietly runs Chromium unsandboxed.
  expect(pack).toContain("package-fireflies: no CEF framework to put in the app");
});

test("package-fireflies refuses a release that isn't Cargo.toml's version and a number", () => {
  for (const release of ["9.9.9-1", version, `${version}-x`]) {
    const r = spawnSync("bash", [root + "scripts/package-fireflies", release], {
      encoding: "utf8",
      env: { ...process.env, PATH: "/usr/bin:/bin" },
    });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`is not ${version}-<n>`);
  }
});
