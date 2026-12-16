//! Hears of new notifications the moment they are sent.
//!
//! One gRPC-Web stream of `rankyfy.agency.v1.NotificationService`, from
//! `protobuf/agency.proto` of the backend. gRPC-Web passes the proxies that
//! plain gRPC does not. The few messages are written out here, so that building
//! the app needs no `protoc`; their numbers must match the .proto file.

use std::sync::LazyLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use prost::Message;
use reqwest::{Client, StatusCode};
use serde::Serialize;
use tauri::ipc::Channel;

use crate::{APP_ORIGIN, base};

const METHOD: &str = "/api/grpc/rankyfy.agency.v1.NotificationService/WatchNotifications";
/// The flag of the frame that ends a stream and says how it went.
const TRAILERS: u8 = 0x80;
/// Far more than one notification takes.
const MAX_FRAME: usize = 1 << 20;

/// The server sends something every 25 seconds: longer silence is a dead line.
static CLIENT: LazyLock<Client> = LazyLock::new(|| {
    Client::builder()
        .user_agent(concat!("RankyfyTask/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(70))
        .build()
        .expect("http client")
});

/// The page's number for the stream it listens to, 0 for none. One that was
/// replaced, or stopped by signing out, ends without a word.
static CURRENT: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, PartialEq, Message, Serialize)]
pub struct Notification {
    #[prost(string, tag = "1")]
    id: String,
    #[prost(string, tag = "5")]
    #[serde(rename = "type")]
    kind: String,
    #[prost(string, tag = "6")]
    title: String,
    #[prost(string, tag = "7")]
    description: String,
    #[prost(string, tag = "8")]
    entity_type: String,
    #[prost(string, tag = "9")]
    entity_id: String,
    #[prost(string, tag = "10")]
    action_url: String,
    #[prost(string, tag = "11")]
    dedupe_key: String,
    #[prost(bool, tag = "12")]
    is_read: bool,
    #[prost(string, tag = "14")]
    created_at: String,
}

#[derive(Clone, PartialEq, Message, Serialize)]
pub struct Read {
    #[prost(string, repeated, tag = "1")]
    ids: Vec<String>,
}

#[derive(Clone, PartialEq, Message, Serialize)]
pub struct Nothing {}

#[derive(Clone, PartialEq, prost::Oneof, Serialize)]
#[serde(tag = "kind", content = "data", rename_all = "lowercase")]
pub enum Update {
    #[prost(message, tag = "1")]
    Created(Notification),
    #[prost(message, tag = "2")]
    Read(Read),
    #[prost(message, tag = "3")]
    Heartbeat(Nothing),
    #[prost(message, tag = "4")]
    Resync(Nothing),
}

#[derive(Clone, PartialEq, Message)]
struct NotificationUpdate {
    #[prost(oneof = "Update", tags = "1, 2, 3, 4")]
    update: Option<Update>,
}

/// Takes the next whole frame off the front of `buffer`: its flag and content.
fn next_frame(buffer: &mut Vec<u8>) -> Result<Option<(u8, Vec<u8>)>, String> {
    let Some(&[flag, a, b, c, d]) = buffer.first_chunk::<5>() else { return Ok(None) };
    let length = u32::from_be_bytes([a, b, c, d]) as usize;
    if length > MAX_FRAME {
        return Err("bad answer".into());
    }
    if buffer.len() < 5 + length {
        return Ok(None);
    }
    let content = buffer[5..5 + length].to_vec();
    buffer.drain(..5 + length);
    Ok(Some((flag, content)))
}

/// Sends every update to the page until the stream ends. The server ends it
/// now and then: the page watches again. Fails with `unauthorized` when the
/// token is no longer good.
#[tauri::command]
pub async fn watch(id: u64, token: String, on_update: Channel<Update>) -> Result<(), String> {
    CURRENT.store(id, Ordering::Relaxed);
    let mut response = CLIENT
        .post(format!("{}{METHOD}", base()))
        .header("Content-Type", "application/grpc-web+proto")
        .header("Accept", "application/grpc-web+proto")
        .header("X-Grpc-Web", "1")
        .header("Origin", APP_ORIGIN)
        .bearer_auth(token)
        // An empty message: no flag, no length.
        .body(vec![0u8; 5])
        .send()
        .await
        .map_err(|_| "offline".to_owned())?;
    match response.status() {
        StatusCode::OK => {}
        StatusCode::UNAUTHORIZED => return Err("unauthorized".into()),
        status => return Err(format!("status {}", status.as_u16())),
    }
    let mut buffer = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|_| "offline".to_owned())? {
        buffer.extend_from_slice(&part);
        while let Some((flag, content)) = next_frame(&mut buffer)? {
            if CURRENT.load(Ordering::Relaxed) != id {
                return Ok(());
            }
            if flag & TRAILERS != 0 {
                return Ok(());
            }
            let update = NotificationUpdate::decode(content.as_slice()).map_err(|_| "bad answer".to_owned())?;
            // One of a kind this version does not know is skipped.
            if let Some(update) = update.update {
                on_update.send(update).map_err(|error| error.to_string())?;
            }
        }
    }
    Ok(())
}

/// Ends this stream, at its next update or heartbeat.
#[tauri::command]
pub fn unwatch(id: u64) {
    let _ = CURRENT.compare_exchange(id, 0, Ordering::Relaxed, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_may_come_in_pieces_or_together() {
        let mut buffer = vec![0, 0, 0, 0, 2, 7];
        assert_eq!(next_frame(&mut buffer), Ok(None));
        buffer.extend([8, TRAILERS, 0, 0, 0, 0]);
        assert_eq!(next_frame(&mut buffer), Ok(Some((0, vec![7, 8]))));
        assert_eq!(next_frame(&mut buffer), Ok(Some((TRAILERS, vec![]))));
        assert_eq!(next_frame(&mut buffer), Ok(None));
        assert!(next_frame(&mut vec![0, 255, 255, 255, 255]).is_err());
    }

    #[test]
    fn the_page_gets_the_same_names_as_from_the_list() {
        let update = Update::Created(Notification { id: "1".into(), kind: "escalation".into(), ..Default::default() });
        let json = serde_json::to_value(update).unwrap();
        assert_eq!(json["kind"], "created");
        assert_eq!(json["data"]["type"], "escalation");
        assert_eq!(json["data"]["is_read"], false);
    }
}
