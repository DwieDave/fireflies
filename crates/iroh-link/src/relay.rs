//! Which relay an endpoint uses: n0's public ones (the default), a
//! self-hosted `iroh-relay` by URL, or none (direct paths only).

use anyhow::{Context as _, Result};
use iroh::endpoint::QuicTransportConfig;
use iroh::{RelayMode, RelayUrl, endpoint::presets};
use std::time::Duration;

/// A QUIC keep-alive this often on every connection, both ways (iroh's own
/// heartbeat, stated here so an iroh update cannot drop it).
pub const KEEP_ALIVE: Duration = Duration::from_secs(5);
/// A connection that hears nothing this long is closed on both sides, so a
/// route that went dead (a black hole, a sleeping peer) ends in a known
/// time instead of holding a stream that carries nothing.
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(20);

/// The QUIC transport of every endpoint here: iroh's defaults (its
/// multipath and hole punching settings) with [`KEEP_ALIVE`] and
/// [`IDLE_TIMEOUT`].
pub fn transport() -> QuicTransportConfig {
    QuicTransportConfig::builder()
        .keep_alive_interval(KEEP_ALIVE)
        .max_idle_timeout(Some(IDLE_TIMEOUT.try_into().expect("20 s is a valid idle timeout")))
        .build()
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub enum Relay {
    /// n0's public relays, and n0's DNS to publish and look up addresses by
    /// endpoint id (pkarr). The relays see ids, IPs and timing, never content.
    #[default]
    N0,
    /// One relay of your own (`iroh-relay`), and no address lookup: the
    /// phone dials the address the ticket carries.
    Custom(RelayUrl),
    /// No relay and no lookup: direct IP paths only (a LAN, a VPN, loopback).
    Off,
}

impl Relay {
    /// `n0` (or `default`), `off` (or `none`), or a relay's URL.
    pub fn parse(text: &str) -> Result<Relay> {
        Ok(match text.trim() {
            "" | "n0" | "default" => Relay::N0,
            "off" | "none" => Relay::Off,
            url => Relay::Custom(url.parse().with_context(|| format!("{url:?} is not a relay URL (or n0, off)"))?),
        })
    }

    /// The builder for an endpoint with this relay (and [`transport`]).
    pub fn builder(&self) -> iroh::endpoint::Builder {
        let builder = match self {
            Relay::N0 => iroh::Endpoint::builder(presets::N0),
            Relay::Custom(url) => iroh::Endpoint::builder(presets::Minimal).relay_mode(RelayMode::custom([url.clone()])),
            Relay::Off => iroh::Endpoint::builder(presets::Minimal).relay_mode(RelayMode::Disabled),
        };
        builder.transport_config(transport())
    }
}

impl std::fmt::Display for Relay {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Relay::N0 => f.write_str("n0"),
            Relay::Off => f.write_str("off"),
            Relay::Custom(url) => write!(f, "{url}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_words_and_a_url() {
        assert_eq!(Relay::parse("n0").unwrap(), Relay::N0);
        assert_eq!(Relay::parse("").unwrap(), Relay::N0);
        assert_eq!(Relay::parse("off").unwrap(), Relay::Off);
        let r = Relay::parse("https://relay.example.org").unwrap();
        assert_eq!(r.to_string(), "https://relay.example.org/");
        assert_eq!(Relay::parse(&r.to_string()).unwrap(), r);
        assert!(Relay::parse("not a url").is_err());
    }
}
