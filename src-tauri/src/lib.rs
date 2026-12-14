use std::sync::LazyLock;
use std::time::Duration;

use reqwest::{Client, Method};
use serde::Serialize;
use serde_json::Value;

/// Where the API is. Production unless a build points it elsewhere.
const DEFAULT_TARGET: &str = "https://api.rankyfy.com";
const TARGET: &str = env!("RANKYFY_API_TARGET");

/// How the server recognises the desktop app: listed in its CORS_ORIGINS,
/// like the browser extensions. The same on every OS, port and version, and
/// no secret is kept in the app.
const APP_ORIGIN: &str = "tauri://localhost";

static CLIENT: LazyLock<Client> = LazyLock::new(|| {
    Client::builder()
        .user_agent(concat!("RankyfyTask/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .build()
        .expect("http client")
});

#[derive(Serialize)]
struct Reply {
    status: u16,
    body: String,
}

/// One call to the Rankyfy API. `path` starts after `/api`, e.g. `/auth/me`.
#[tauri::command]
async fn api(method: String, path: String, body: Option<Value>, token: Option<String>) -> Result<Reply, String> {
    if !path.starts_with('/') || path.contains("://") {
        return Err("bad path".into());
    }
    let method = Method::from_bytes(method.to_uppercase().as_bytes()).map_err(|_| "bad method".to_owned())?;
    let base = if TARGET.is_empty() { DEFAULT_TARGET } else { TARGET.trim_end_matches('/') };
    let mut request = CLIENT
        .request(method, format!("{base}/api{path}"))
        .header("Accept", "application/json")
        .header("Origin", APP_ORIGIN);
    if let Some(token) = token.filter(|t| !t.is_empty()) {
        request = request.bearer_auth(token);
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(|error| {
        if error.is_timeout() { "timeout".to_owned() } else { "offline".to_owned() }
    })?;
    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    Ok(Reply { status, body })
}

/// Puts one file's bytes at a signed upload link from the API. The app does
/// it rather than the page, so the storage bucket needs no browser rules.
#[tauri::command]
async fn upload(request: tauri::ipc::Request<'_>) -> Result<u16, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("no file".into());
    };
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let url = header("x-upload-url").ok_or("no upload link")?;
    if !url.starts_with("https://") {
        return Err("bad upload link".into());
    }
    let content_type = header("x-content-type").unwrap_or_else(|| "application/octet-stream".into());
    let response = CLIENT
        .put(url)
        .header("Content-Type", content_type)
        .body(bytes.clone())
        // Long enough for 100 MB on a slow line.
        .timeout(Duration::from_secs(30 * 60))
        .send()
        .await
        .map_err(|error| if error.is_timeout() { "timeout".to_owned() } else { "offline".to_owned() })?;
    Ok(response.status().as_u16())
}

/// Lets the page record voice and video clips. WebKitGTK keeps the
/// microphone and camera off unless the app turns them on and says yes.
#[cfg(target_os = "linux")]
fn allow_media(window: &tauri::WebviewWindow) {
    use webkit2gtk::glib::prelude::*;
    use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};
    let _ = window.with_webview(|webview| {
        let view = webview.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
            settings.set_enable_mediasource(true);
        }
        view.connect_permission_request(|_, request| {
            if request.is::<UserMediaPermissionRequest>() {
                request.allow();
                return true;
            }
            false
        });
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        // Remembers each window's size, position and maximised state between launches.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|_app| {
            #[cfg(target_os = "linux")]
            if let Some(window) = tauri::Manager::get_webview_window(_app, "main") {
                allow_media(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api, upload])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
