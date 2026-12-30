//! Sync server for Game Ledger, used by the desktop app and by the `game-ledger-server` command.
//!
//! Holds any number of games in a SQLite file (see `db`). Each game has a join password (players can
//! watch) and a game-master password (only the game master can change the game). Every change is pushed
//! to that game's viewers over Server-Sent Events. It can also serve the built app, so devices only
//! need one address. The routes are listed in `routes`.

pub mod auth;
pub mod db;
mod events;
mod net;
mod routes;

use std::io;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use tokio::net::TcpListener;

/// Looks up a file of the built app by its path, e.g. `assets/index.js`.
pub type AssetLookup = Arc<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync>;

/// Where the built app comes from.
#[derive(Clone)]
pub enum Assets {
    /// Only the API is served.
    None,
    Folder(PathBuf),
    /// Files built into the program.
    Embedded(AssetLookup),
}

pub struct Config {
    pub host: String,
    pub port: u16,
    /// Port other devices use to reach the app, when a dev server on another port forwards to this one.
    pub public_port: Option<u16>,
    pub data_dir: PathBuf,
    pub assets: Assets,
}

pub struct Server {
    listener: TcpListener,
    state: Arc<routes::App>,
    pub addr: SocketAddr,
    /// The database file.
    pub file: PathBuf,
}

impl Server {
    /// Take the port, then open the database. A port that is in use fails before any data is touched.
    pub async fn bind(config: Config) -> io::Result<Server> {
        let listener = TcpListener::bind((config.host.as_str(), config.port)).await?;
        let addr = listener.local_addr()?;
        let store = db::Store::open(&config.data_dir).map_err(io::Error::other)?;
        let file = store.file().to_path_buf();
        let state = Arc::new(routes::App::new(store, config.assets, config.public_port.unwrap_or(addr.port())));
        Ok(Server { listener, state, addr, file })
    }

    /// Serve until the process ends.
    pub async fn run(self) -> io::Result<()> {
        let pinger = self.state.clone();
        tokio::spawn(async move {
            // Keeps idle connections open, and notices the ones that are gone.
            let mut tick = tokio::time::interval(Duration::from_secs(25));
            loop {
                tick.tick().await;
                pinger.table().events.ping();
            }
        });
        let app = Router::new().fallback(routes::handle).with_state(self.state);
        axum::serve(self.listener, app.into_make_service_with_connect_info::<SocketAddr>()).await
    }
}
