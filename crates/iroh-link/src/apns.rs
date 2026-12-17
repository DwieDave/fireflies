//! Apple's push service (APNs) from the machine: Developer's key, the
//! token-based login (a JWT signed ES256 with that key) and one HTTP/2
//! request per notification, straight to Apple. No server of ours sits in
//! between; what a notification carries passes through Apple to the phone.
//!
//! The key (`AuthKey_<key id>.p8` from Developer's Apple account), its key
//! id and his team id live in `<app home>/iroh/apns.json`, mode 600, put
//! there by `fireflies phone apns`. They are never sent anywhere: only the
//! short-lived JWT signed with the key goes to Apple.
//!
//! [`URL_ENV`] points the client at another server instead of Apple's (a
//! test's fake; `http://` speaks HTTP/2 without TLS).

use crate::store::{Push, Store, now};
use anyhow::{Context as _, Result, anyhow, bail};
use ring::rand::SystemRandom;
use ring::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Apple's server for apps signed for distribution (`aps-environment` production).
pub const PRODUCTION: &str = "https://api.push.apple.com";
/// Apple's server for development builds (`aps-environment` development).
pub const SANDBOX: &str = "https://api.sandbox.push.apple.com";
/// Another server in place of both (tests).
pub const URL_ENV: &str = "FIREFLIES_APNS_URL";
/// How long one JWT is used: Apple takes one up to an hour old and refuses
/// a new one more often than every 20 minutes.
pub const TOKEN_LIFE: Duration = Duration::from_secs(40 * 60);
/// How long Apple keeps trying a phone that is off: a notification older
/// than this says nothing worth knowing.
pub const EXPIRES: Duration = Duration::from_secs(60 * 60);

/// Developer's APNs key, its key id and his team id.
#[derive(Clone, Serialize, Deserialize)]
pub struct Credentials {
    pub key_id: String,
    pub team_id: String,
    /// The .p8 file's text (a PKCS#8 P-256 private key, PEM).
    key: String,
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Credentials {{ key_id: {:?}, team_id: {:?} }}", self.key_id, self.team_id)
    }
}

#[derive(Serialize, Deserialize)]
struct File {
    version: u32,
    #[serde(flatten)]
    credentials: Credentials,
}

impl Credentials {
    /// Checks the key (it must sign) and both ids (ten letters and digits, as Apple gives them).
    pub fn new(pem: &str, key_id: &str, team_id: &str) -> Result<Credentials> {
        check_id("the key id", key_id)?;
        check_id("the team id", team_id)?;
        let c = Credentials { key_id: key_id.into(), team_id: team_id.into(), key: pem.trim().to_string() + "\n" };
        c.signer()?;
        Ok(c)
    }

    fn signer(&self) -> Result<EcdsaKeyPair> {
        let der = pem_der(&self.key)?;
        EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &der, &SystemRandom::new())
            .map_err(|e| anyhow!("not an APNs key (a P-256 private key in PKCS#8, as Apple's .p8 files are): {e}"))
    }

    /// The provider token Apple wants (`authorization: bearer …`), issued at `iat` (seconds since 1970).
    pub fn jwt(&self, iat: u64) -> Result<String> {
        let header = b64(serde_json::json!({ "alg": "ES256", "kid": self.key_id }).to_string().as_bytes());
        let claims = b64(serde_json::json!({ "iss": self.team_id, "iat": iat }).to_string().as_bytes());
        let input = format!("{header}.{claims}");
        let sig = self.signer()?.sign(&SystemRandom::new(), input.as_bytes()).map_err(|_| anyhow!("signing the APNs token"))?;
        Ok(format!("{input}.{}", b64(sig.as_ref())))
    }

    /// The public half of the key (uncompressed SEC1 point), for a check of a signature.
    pub fn public_key(&self) -> Result<Vec<u8>> {
        use ring::signature::KeyPair as _;
        Ok(self.signer()?.public_key().as_ref().to_vec())
    }
}

fn check_id(what: &str, id: &str) -> Result<()> {
    if id.len() != 10 || !id.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()) {
        bail!("{what} is ten capital letters and digits, as Apple shows it (got {id:?})");
    }
    Ok(())
}

fn pem_der(pem: &str) -> Result<Vec<u8>> {
    use base64::Engine as _;
    let body: String = pem
        .lines()
        .map(str::trim)
        .skip_while(|l| *l != "-----BEGIN PRIVATE KEY-----")
        .skip(1)
        .take_while(|l| !l.starts_with("-----END"))
        .collect();
    if body.is_empty() {
        bail!("no \"BEGIN PRIVATE KEY\" block: an APNs key is the .p8 file Apple gave");
    }
    base64::engine::general_purpose::STANDARD.decode(body).context("the key's base64")
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// The key in the store, if Developer put one there.
pub fn load(store: &Store) -> Result<Option<Credentials>> {
    if !store.path("apns.json").exists() {
        return Ok(None);
    }
    let f: Option<File> = store.read_json("apns.json")?;
    match f {
        Some(f) if f.version > 1 => bail!("apns.json is version {}, newer than this fireflies reads", f.version),
        Some(f) => Ok(Some(f.credentials)),
        None => Ok(None),
    }
}

/// Keeps `c` in the store (mode 600).
pub fn save(store: &Store, c: &Credentials) -> Result<()> {
    store.locked(|| store.write_json("apns.json", &File { version: 1, credentials: c.clone() }))
}

/// Takes the key out of the store; whether there was one.
pub fn remove(store: &Store) -> Result<bool> {
    match std::fs::remove_file(store.path("apns.json")) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e).context("removing apns.json"),
    }
}

/// What Apple said to one notification.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Sent {
    /// Taken (Apple's id for it).
    Ok(String),
    /// The phone's token is no good any more (the app was removed, the
    /// token belongs to another app or environment): drop it.
    Gone(String),
    /// Refused for another reason: the HTTP status and Apple's reason.
    Refused(u16, String),
    /// No answer (network, TLS).
    Failed(String),
}

impl std::fmt::Display for Sent {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Sent::Ok(_) => f.write_str("ok"),
            Sent::Gone(why) => write!(f, "the phone's token is gone ({why}): dropped"),
            Sent::Refused(status, why) => write!(f, "refused: {status} {why}"),
            Sent::Failed(why) => write!(f, "not sent: {why}"),
        }
    }
}

/// One notification: what collapses it with others, and its JSON.
#[derive(Clone, Debug)]
pub struct Note {
    /// `apns-collapse-id`: a later note with the same id replaces this one on the phone (64 bytes at most).
    pub collapse: String,
    pub payload: serde_json::Value,
}

/// A connection to APNs (HTTP/2, kept open between notifications) and the current JWT.
pub struct Client {
    http: reqwest::Client,
    base: Option<String>,
    jwt: Mutex<Option<(String, String, Instant)>>,
}

impl Client {
    /// To Apple's servers, or to `base` (else [`URL_ENV`]) when given.
    pub fn new(base: Option<String>) -> Result<Client> {
        use rustls_platform_verifier::BuilderVerifierExt as _;
        let base = base.or_else(|| std::env::var(URL_ENV).ok()).filter(|s| !s.is_empty());
        // ring, as iroh's own TLS here (feature tls-ring); deprecated in
        // rustls only for lacking post-quantum key exchange.
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let mut tls = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .context("TLS versions")?
            .with_platform_verifier()
            .context("the system's certificate check")?
            .with_no_client_auth();
        // APNs speaks HTTP/2 only.
        tls.alpn_protocols = vec![b"h2".to_vec()];
        let http = reqwest::Client::builder()
            .tls_backend_preconfigured(tls)
            .http2_prior_knowledge()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .build()
            .context("the HTTP client")?;
        Ok(Client { http, base, jwt: Mutex::new(None) })
    }

    /// Where `push`'s notifications go.
    pub fn url(&self, push: &Push) -> String {
        let base = self.base.as_deref().unwrap_or(if push.env == "production" { PRODUCTION } else { SANDBOX });
        format!("{}/3/device/{}", base.trim_end_matches('/'), push.token)
    }

    fn token(&self, c: &Credentials) -> Result<String> {
        let mut held = self.jwt.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some((who, jwt, made)) = held.as_ref()
            && *who == format!("{}/{}", c.team_id, c.key_id)
            && made.elapsed() < TOKEN_LIFE
        {
            return Ok(jwt.clone());
        }
        let jwt = c.jwt(now())?;
        *held = Some((format!("{}/{}", c.team_id, c.key_id), jwt.clone(), Instant::now()));
        Ok(jwt)
    }

    fn forget_token(&self) {
        *self.jwt.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    }

    /// Sends `note` to the phone `push` names.
    pub async fn send(&self, c: &Credentials, push: &Push, note: &Note) -> Sent {
        if !valid_token(&push.token) {
            return Sent::Gone("not a device token".into());
        }
        let jwt = match self.token(c) {
            Ok(j) => j,
            Err(e) => return Sent::Failed(format!("{e:#}")),
        };
        let sent = self
            .http
            .post(self.url(push))
            .header("authorization", format!("bearer {jwt}"))
            .header("apns-topic", &push.topic)
            .header("apns-push-type", "alert")
            .header("apns-priority", "10")
            .header("apns-expiration", (now() + EXPIRES.as_secs()).to_string())
            .header("apns-collapse-id", &note.collapse)
            .header("content-type", "application/json")
            .body(note.payload.to_string())
            .send()
            .await;
        let answer = match sent {
            Ok(a) => a,
            // Without the URL: it holds the phone's token.
            Err(e) => return Sent::Failed(error_chain(&e.without_url())),
        };
        let status = answer.status().as_u16();
        let id = answer.headers().get("apns-id").and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
        if status == 200 {
            return Sent::Ok(id);
        }
        let body = answer.text().await.unwrap_or_default();
        let reason = serde_json::from_str::<serde_json::Value>(&body).ok().and_then(|v| v["reason"].as_str().map(String::from)).unwrap_or(body);
        if matches!(reason.as_str(), "ExpiredProviderToken" | "InvalidProviderToken") {
            self.forget_token();
        }
        if status == 410 || matches!(reason.as_str(), "BadDeviceToken" | "DeviceTokenNotForTopic" | "Unregistered") {
            Sent::Gone(reason)
        } else {
            Sent::Refused(status, reason)
        }
    }
}

/// A device token as the phone sends it: hex, 32 bytes or more.
pub fn valid_token(token: &str) -> bool {
    (64..=200).contains(&token.len()) && token.len() % 2 == 0 && token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn error_chain(e: &dyn std::error::Error) -> String {
    let mut out = e.to_string();
    let mut source = e.source();
    while let Some(s) = source {
        out.push_str(": ");
        out.push_str(&s.to_string());
        source = s.source();
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use base64::Engine as _;

    /// A throwaway P-256 key as a .p8 file's text.
    pub(crate) fn throwaway_p8() -> String {
        let der = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new()).unwrap();
        let b = base64::engine::general_purpose::STANDARD.encode(der.as_ref());
        let lines: Vec<&str> = b.as_bytes().chunks(64).map(|c| std::str::from_utf8(c).unwrap()).collect();
        format!("-----BEGIN PRIVATE KEY-----\n{}\n-----END PRIVATE KEY-----\n", lines.join("\n"))
    }

    /// Whether `jwt` is signed by `public` (what Apple checks), and its two JSON parts.
    pub(crate) fn verify(jwt: &str, public: &[u8]) -> Option<(serde_json::Value, serde_json::Value)> {
        let d = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s).ok();
        let mut parts = jwt.split('.');
        let (h, c, s) = (parts.next()?, parts.next()?, parts.next()?);
        let key = ring::signature::UnparsedPublicKey::new(&ring::signature::ECDSA_P256_SHA256_FIXED, public);
        key.verify(format!("{h}.{c}").as_bytes(), &d(s)?).ok()?;
        Some((serde_json::from_slice(&d(h)?).ok()?, serde_json::from_slice(&d(c)?).ok()?))
    }

    #[test]
    fn a_key_signs_a_token_apple_can_check() {
        let c = Credentials::new(&throwaway_p8(), "ABC123DEFG", "TEAM123456").unwrap();
        let jwt = c.jwt(1_800_000_000).unwrap();
        let (header, claims) = verify(&jwt, &c.public_key().unwrap()).expect("a good ES256 signature");
        assert_eq!(header, serde_json::json!({ "alg": "ES256", "kid": "ABC123DEFG" }));
        assert_eq!(claims, serde_json::json!({ "iss": "TEAM123456", "iat": 1_800_000_000u64 }));
        // Another key's signature does not pass.
        let other = Credentials::new(&throwaway_p8(), "ABC123DEFG", "TEAM123456").unwrap();
        assert!(verify(&jwt, &other.public_key().unwrap()).is_none());
        assert!(!format!("{c:?}").contains("PRIVATE"), "the key stays out of logs");
    }

    #[test]
    fn what_is_not_a_key_or_an_id_is_said() {
        let p8 = throwaway_p8();
        assert!(format!("{:#}", Credentials::new("hello", "ABC123DEFG", "TEAM123456").unwrap_err()).contains("BEGIN PRIVATE KEY"));
        assert!(format!("{:#}", Credentials::new(&p8, "abc", "TEAM123456").unwrap_err()).contains("key id"));
        assert!(format!("{:#}", Credentials::new(&p8, "ABC123DEFG", "team").unwrap_err()).contains("team id"));
        let not_ec = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n";
        assert!(format!("{:#}", Credentials::new(not_ec, "ABC123DEFG", "TEAM123456").unwrap_err()).contains("not an APNs key"));
    }

    #[test]
    fn the_key_is_kept_private_and_can_go() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        assert!(load(&store).unwrap().is_none());
        let c = Credentials::new(&throwaway_p8(), "ABC123DEFG", "TEAM123456").unwrap();
        save(&store, &c).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            assert_eq!(std::fs::metadata(store.path("apns.json")).unwrap().permissions().mode() & 0o777, 0o600);
        }
        let back = load(&store).unwrap().unwrap();
        assert_eq!((back.key_id.as_str(), back.team_id.as_str()), ("ABC123DEFG", "TEAM123456"));
        assert_eq!(back.public_key().unwrap(), c.public_key().unwrap());
        assert!(remove(&store).unwrap());
        assert!(!remove(&store).unwrap());
        assert!(load(&store).unwrap().is_none());
    }

    #[test]
    fn a_token_is_hex_of_a_phones_length() {
        assert!(valid_token(&"ab".repeat(32)));
        assert!(!valid_token(&"AB".repeat(32)));
        assert!(!valid_token("abcd"));
        assert!(!valid_token(&format!("{}/x", "ab".repeat(32))));
    }

    #[test]
    fn the_server_follows_the_apps_environment() {
        let c = Client::new(None).unwrap();
        let p = |env: &str| Push { token: "ab".repeat(32), env: env.into(), topic: "t".into(), events: "all".into(), machine: String::new(), at: 0 };
        if std::env::var(URL_ENV).is_err() {
            assert!(c.url(&p("production")).starts_with("https://api.push.apple.com/3/device/abab"));
            assert!(c.url(&p("development")).starts_with("https://api.sandbox.push.apple.com/3/device/"));
        }
        let local = Client::new(Some("http://127.0.0.1:9/".into())).unwrap();
        assert_eq!(local.url(&p("production")), format!("http://127.0.0.1:9/3/device/{}", "ab".repeat(32)));
    }
}
