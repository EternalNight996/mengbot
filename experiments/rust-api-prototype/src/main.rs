use std::io::Cursor;

use axum::{
    body::Body,
    extract::Query,
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ed25519_dalek::{Signer, SigningKey};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(health))
        .route("/api/unlock/pubkey", get(unlock_pubkey))
        .route("/api/unlock/sign", post(sign_unlock))
        .route("/qr", get(qr_png))
        .route("/api/notify/feishu", post(feishu_payload))
        .route("/api/db/ping", get(db_ping));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:18888").await.unwrap();
    println!("rust prototype on http://127.0.0.1:18888");
    axum::serve(listener, app).await.unwrap();
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "ok": true, "runtime": "rust", "db": std::env::var("DATABASE_URL").is_ok() }))
}

#[derive(Deserialize)]
struct SignInput { sku: String, id: String }

async fn sign_unlock(Json(input): Json<SignInput>) -> Json<serde_json::Value> {
    let key = signing_key();
    let payload = format!("{{\"sku\":\"{}\",\"id\":\"{}\"}}", input.sku, input.id);
    let sig = key.sign(payload.as_bytes());
    let code = format!("MBU1.{}.{}", URL_SAFE_NO_PAD.encode(payload.as_bytes()), URL_SAFE_NO_PAD.encode(sig.to_bytes()));
    Json(serde_json::json!({ "code": code }))
}

async fn unlock_pubkey() -> Json<serde_json::Value> {
    let public = signing_key().verifying_key();
    Json(serde_json::json!({ "public": base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(public.to_bytes()) }))
}

fn signing_key() -> SigningKey {
    // Prototype only: a fixed seed. Production loads the same PEM as the Node service.
    SigningKey::from_bytes(&[7u8; 32])
}

#[derive(Deserialize)]
struct QrInput { text: Option<String> }

async fn qr_png(Query(input): Query<QrInput>) -> Response {
    let text = input.text.unwrap_or_else(|| "https://pay.mengbot.com.cn".into());
    let code = match qrcode::QrCode::new(text.as_bytes()) {
        Ok(code) => code,
        Err(_) => return (StatusCode::BAD_REQUEST, "bad text").into_response(),
    };
    let image = code.render::<image::Luma<u8>>().build();
    let mut bytes = Cursor::new(Vec::new());
    if image::DynamicImage::ImageLuma8(image).write_to(&mut bytes, image::ImageFormat::Png).is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "encode failed").into_response();
    }
    Response::builder()
        .header(header::CONTENT_TYPE, "image/png")
        .body(Body::from(bytes.into_inner()))
        .unwrap()
}

async fn feishu_payload() -> Json<serde_json::Value> {
    let secret = std::env::var("FEISHU_SECRET").unwrap_or_else(|_| "demo-secret".into());
    let timestamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs().to_string();
    let mut mac = HmacSha256::new_from_slice(format!("{}\n{}", timestamp, secret).as_bytes()).unwrap();
    mac.update(b"");
    let sign = base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes());
    let mut result = serde_json::json!({ "timestamp": timestamp, "sign": sign });
    if let Ok(webhook) = std::env::var("FEISHU_WEBHOOK") {
        let body = serde_json::json!({ "timestamp": timestamp, "sign": sign, "msg_type": "text", "content": { "text": "Rust prototype" } });
        match reqwest::Client::new().post(webhook).json(&body).send().await {
            Ok(response) => result["sent_status"] = serde_json::json!(response.status().as_u16()),
            Err(error) => result["error"] = serde_json::json!(error.to_string()),
        }
    }
    Json(result)
}

async fn db_ping() -> Json<serde_json::Value> {
    let url = match std::env::var("DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return Json(serde_json::json!({ "ok": false, "error": "DATABASE_URL not set" })),
    };
    match tokio_postgres::connect(&url, tokio_postgres::NoTls).await {
        Ok((client, connection)) => {
            tokio::spawn(async move { let _ = connection.await; });
            match client.query_one("select count(*) from orders", &[]).await {
                Ok(row) => Json(serde_json::json!({ "ok": true, "orders": row.get::<_, i64>(0) })),
                Err(error) => Json(serde_json::json!({ "ok": false, "error": error.to_string() })),
            }
        }
        Err(error) => Json(serde_json::json!({ "ok": false, "error": error.to_string() })),
    }
}
