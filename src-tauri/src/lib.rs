mod live;
mod voice;

use std::sync::LazyLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use reqwest::{Client, Method};
use serde::Serialize;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::StateFlags;

/// How often the page is told to look for new messages.
const TICK: Duration = Duration::from_secs(10);

/// Whether closing the window hides it and keeps the app running. The page
/// turns it on once someone is signed in, unless they chose otherwise.
static KEEP_RUNNING: AtomicBool = AtomicBool::new(false);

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

fn base() -> &'static str {
    if TARGET.is_empty() { DEFAULT_TARGET } else { TARGET.trim_end_matches('/') }
}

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
    let mut request = CLIENT
        .request(method, format!("{}/api{path}", base()))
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

#[tauri::command]
fn keep_running(on: bool) {
    KEEP_RUNNING.store(on, Ordering::Relaxed);
}

/// Shows a notification from the operating system.
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).show().map_err(|error| error.to_string())
}

/// Brings the window back from the tray, the taskbar or behind other windows.
fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn add_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Rankyfy Task", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Rankyfy Task")
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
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
        // First, so a second launch stops here and shows the window already open.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_window(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        // Remembers each window's size, position and maximised state between launches.
        // Not whether it was hidden: the app always opens with its window.
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() - StateFlags::VISIBLE).build())
        .setup(|app| {
            if let Err(error) = add_tray(app.handle()) {
                eprintln!("no tray icon: {error}");
            }
            // Timers in a hidden page are slowed down or stopped, so the app keeps the time.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(TICK);
                    let _ = handle.emit("tick", ());
                }
            });
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                allow_media(&window);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if KEEP_RUNNING.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![api, upload, notify, keep_running, live::watch, live::unwatch, voice::can_speak, voice::speak])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, _event| {
            // Clicking the Dock icon brings the window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_window(_app);
            }
        });
}
