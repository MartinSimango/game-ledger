// No console window behind the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Game Ledger for the desktop: the sync server and the app in one program. The window is an ordinary
//! browser view of the server running inside it, so this computer sees just what the phones see.

use std::error::Error;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use game_ledger_server::{Assets, Config, Server, db};
use tauri::webview::NewWindowResponse;
use tauri::{App, AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, async_runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

/// Always the same port: browsers keep passwords and settings per address, so on another port this
/// computer and every phone would have forgotten who the game master is.
const PORT: u16 = 5180;

fn main() {
    tauri::Builder::default()
        // First, so that a second copy stops here and shows the window that is already open.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_dialog::init())
        // Its own link handler would call a command the page may not use; `on_new_window` does the job.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .setup(|app| {
            if let Err(err) = start(app) {
                let handle = app.handle().clone();
                app.dialog()
                    .message(err.to_string())
                    .title("Game Ledger could not start")
                    .kind(MessageDialogKind::Error)
                    .show(move |_| handle.exit(1));
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the desktop app could not run");
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn start(app: &App) -> Result<(), Box<dyn Error>> {
    let port = match std::env::var("GAME_LEDGER_PORT") {
        Ok(p) => p.parse().map_err(|_| format!("GAME_LEDGER_PORT must be a port number, not \"{p}\"."))?,
        Err(_) => PORT,
    };
    let in_use = || format!("Port {port} is being used by another program. Close it, then open Game Ledger again.");
    // On some systems binding succeeds even when another program answers on this computer's own address.
    let local = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    if TcpStream::connect_timeout(&local, Duration::from_millis(500)).is_ok() {
        return Err(in_use().into());
    }

    let config = Config {
        host: "0.0.0.0".into(),
        port,
        public_port: None,
        data_dir: data_dir(app)?,
        assets: embedded_app(app.handle().clone()),
    };
    let server = async_runtime::block_on(Server::bind(config)).map_err(|err| match err.kind() {
        std::io::ErrorKind::AddrInUse => in_use(),
        _ => format!("The game server could not start: {err}"),
    })?;
    async_runtime::spawn(server.run());

    let home: Url = format!("http://{local}/").parse()?;
    let (origin, links, popups) = (home.origin(), app.handle().clone(), app.handle().clone());
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(home))
        .title("Game Ledger")
        .inner_size(1200.0, 860.0)
        .min_inner_size(360.0, 560.0)
        .on_navigation(move |url| {
            let ours = url.origin() == origin || url.scheme() == "about";
            if !ours {
                open_in_browser(&links, url);
            }
            ours
        })
        .on_new_window(move |url, _| {
            open_in_browser(&popups, &url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

/// The app keeps its own games, apart from a server started by hand (`~/.game-ledger`): two servers on
/// one database would not tell each other's viewers about changes.
fn data_dir(app: &App) -> Result<PathBuf, Box<dyn Error>> {
    if std::env::var_os("GAME_LEDGER_DATA_DIR").is_some() {
        return Ok(db::data_dir_from_env());
    }
    Ok(app.path().app_local_data_dir()?.join("games"))
}

fn embedded_app(app: AppHandle) -> Assets {
    Assets::Embedded(Arc::new(move |path| {
        let asset = app.asset_resolver().get(path.to_owned())?;
        // Tauri answers unknown paths with the start page; the server does that itself, with the right headers.
        let substitute = asset.mime_type.starts_with("text/html") && !path.ends_with(".html");
        (!substitute).then_some(asset.bytes)
    }))
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}
