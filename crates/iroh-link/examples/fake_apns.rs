//! A fake APNs on loopback for trying the sender by hand (docs/iroh.md,
//! "Notifications"): HTTP/2 without TLS on 127.0.0.1:PORT, answers 200 to
//! every request and prints each as one JSON line (path, the apns- headers,
//! the JWT's header and claims, the payload). Point `serve` at it with
//! `FIREFLIES_APNS_URL=http://127.0.0.1:PORT`. It checks no signature: the
//! crate's tests/notify.rs does.
//!
//!   cargo run -p fireflies-iroh --features machine --example fake_apns -- 2320

use base64::Engine as _;
use http_body_util::{BodyExt as _, Full};
use hyper::body::Bytes;
use serde_json::{Value, json};

#[tokio::main]
async fn main() {
    let port: u16 = std::env::args().nth(1).and_then(|p| p.parse().ok()).unwrap_or(2320);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.expect("the port");
    eprintln!("fake APNs on http://127.0.0.1:{port}");
    while let Ok((tcp, _)) = listener.accept().await {
        tokio::spawn(async move {
            let service = hyper::service::service_fn(|req: hyper::Request<hyper::body::Incoming>| async move {
                let (parts, body) = req.into_parts();
                let body = body.collect().await.map(|b| b.to_bytes()).unwrap_or_default();
                let h = |k: &str| parts.headers.get(k).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
                let jwt = h("authorization").strip_prefix("bearer ").unwrap_or_default().to_string();
                let part = |i: usize| -> Value {
                    jwt.split('.').nth(i).and_then(|p| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null)
                };
                println!(
                    "{}",
                    json!({
                        "path": parts.uri.path(), "topic": h("apns-topic"), "push_type": h("apns-push-type"),
                        "collapse": h("apns-collapse-id"), "priority": h("apns-priority"),
                        "jwt_header": part(0), "jwt_claims": part(1),
                        "payload": serde_json::from_slice::<Value>(&body).unwrap_or(Value::Null),
                    })
                );
                Ok::<_, std::convert::Infallible>(hyper::Response::builder().status(200).header("apns-id", "fake-1").body(Full::new(Bytes::new())).unwrap())
            });
            let _ = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new()).serve_connection(hyper_util::rt::TokioIo::new(tcp), service).await;
        });
    }
}
