//! The phone's way in (crates/iroh-link) as the window keeps it:
//! settings.json's `iroh`, and the endpoint started with Fireflies while a
//! phone is paired (stopped when the setting turns off). Nothing happens on
//! a fresh install: the first pairing (`fireflies pair`, the window's "Pair
//! a phone") starts it. The endpoint is its own process (`fireflies iroh
//! serve --while-paired`, a one-shot launchd job on macOS), so it outlives
//! the window as the core does.

use fireflies_iroh::pairing::{Config, Kept, with_fireflies};
use fireflies_iroh::store::Store;

/// settings.json's `iroh`, read without writing the file.
pub fn raw() -> Option<serde_json::Value> {
    let text = std::fs::read_to_string(crate::settings::path()).ok()?;
    serde_json::from_str::<serde_json::Value>(&text).ok()?.get("iroh").cloned()
}

/// The crate's config for this app home under `setting`.
pub fn config_of(setting: Option<&serde_json::Value>) -> anyhow::Result<Config> {
    Config::from_setting(setting)
}

/// The config from settings.json as it is now.
pub fn config() -> anyhow::Result<Config> {
    config_of(raw().as_ref())
}

fn store() -> Store {
    Store::in_app_home(&crate::paths::app_home())
}

/// Brings the endpoint in line with `setting` (beside the window: starting
/// it can take a few seconds).
pub fn apply(setting: Option<serde_json::Value>) {
    let run = move || {
        let config = match config_of(setting.as_ref()) {
            Ok(c) => c,
            Err(e) => return tracing::warn!("settings.json iroh: {e:#}"),
        };
        match with_fireflies(&store(), &config) {
            Ok(Kept::Started) => tracing::info!("iroh: the phone's endpoint started (a phone is paired)"),
            Ok(Kept::Stopped) => tracing::info!("iroh: the phone's endpoint stopped (settings.json iroh: false)"),
            Ok(Kept::Nothing) => {}
            Err(e) => tracing::warn!("iroh: the phone's endpoint did not start: {e:#}"),
        }
    };
    if let Err(e) = std::thread::Builder::new().name("iroh".into()).spawn(run) {
        tracing::warn!("iroh: {e}");
    }
}
