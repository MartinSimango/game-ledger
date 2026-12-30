//! `game-ledger-server`: the sync server on its own, set up through environment variables.
//!
//! PORT (3001), HOST (0.0.0.0), PUBLIC_PORT (PORT), STATIC_DIR (unset: API only),
//! GAME_LEDGER_DATA_DIR (~/.game-ledger).

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

use game_ledger_server::{Assets, Config, Server, db};

fn port(name: &str) -> Result<Option<u16>, String> {
    match env::var(name) {
        Ok(v) if !v.trim().is_empty() => {
            v.trim().parse().map(Some).map_err(|_| format!("{name} must be a port number, not \"{v}\"."))
        }
        _ => Ok(None),
    }
}

async fn start() -> Result<(), String> {
    let host = env::var("HOST").ok().filter(|h| !h.is_empty()).unwrap_or_else(|| "0.0.0.0".into());
    let static_dir = env::var_os("STATIC_DIR").filter(|d| !d.is_empty()).map(PathBuf::from);
    let port_number = port("PORT")?.unwrap_or(3001);
    let config = Config {
        host: host.clone(),
        port: port_number,
        public_port: port("PUBLIC_PORT")?,
        data_dir: db::data_dir_from_env(),
        assets: static_dir.clone().map_or(Assets::None, Assets::Folder),
    };
    let server = Server::bind(config).await.map_err(|e| format!("Could not start on {host}:{port_number}: {e}"))?;
    let serving = static_dir.map(|d| format!(" (serving {})", d.display())).unwrap_or_default();
    println!("Game Ledger sync server on http://{}{serving}", server.addr);
    println!("Games are stored in {}", server.file.display());
    server.run().await.map_err(|e| e.to_string())
}

#[tokio::main]
async fn main() -> ExitCode {
    match start().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
