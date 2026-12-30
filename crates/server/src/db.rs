//! The only file that knows about SQLite. Games live in one file on the host computer.
//!
//! Where: `$GAME_LEDGER_DATA_DIR`, else `~/.game-ledger/` (the desktop app chooses its own folder).
//! The file holds password hashes, so the folder is created private to the current user. Earlier
//! versions used `~/.hex-ledger/` and `hex-ledger.db` (and `$HEX_LEDGER_DATA_DIR`); those are still
//! understood and moved into place.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use std::{env, fs, io};

use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params, params_from_iter};
use serde_json::Value;

use crate::auth::hex;

pub const DB_FILE: &str = "game-ledger.db";
const OLD_DB_FILE: &str = "hex-ledger.db";
const FOLDER: &str = ".game-ledger";
const OLD_FOLDER: &str = ".hex-ledger";

/// Most boards one history request may ask for.
pub const HISTORY_BATCH: usize = 60;

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn data_dir_from_env() -> PathBuf {
    data_dir(|name| env::var(name).ok(), &home())
}

fn home() -> PathBuf {
    env::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

fn data_dir(var: impl Fn(&str) -> Option<String>, home: &Path) -> PathBuf {
    let set = var("GAME_LEDGER_DATA_DIR").or_else(|| var("HEX_LEDGER_DATA_DIR")).unwrap_or_default();
    match set.trim() {
        "" => home.join(FOLDER),
        "~" => home.to_path_buf(),
        s => match s.strip_prefix("~/") {
            Some(rest) => home.join(rest),
            None => std::path::absolute(s).unwrap_or_else(|_| PathBuf::from(s)),
        },
    }
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s: OsString = path.into();
    s.push(suffix);
    s.into()
}

/// Bring an install from before the rename along: the default folder `~/.hex-ledger` becomes
/// `~/.game-ledger`, and `hex-ledger.db` (with its -wal and -shm files, kept together) becomes
/// `game-ledger.db`. Nothing is copied or deleted, only renamed, and only when the new name is free.
fn migrate_old_data(dir: &Path, home: &Path) -> io::Result<()> {
    let old_folder = home.join(OLD_FOLDER);
    if dir == home.join(FOLDER) && !dir.exists() && old_folder.exists() {
        fs::rename(&old_folder, dir)?;
        println!("Moved {} to {}", old_folder.display(), dir.display());
    }
    let (old_db, new_db) = (dir.join(OLD_DB_FILE), dir.join(DB_FILE));
    if old_db.exists() && !new_db.exists() {
        for suffix in ["", "-wal", "-shm"] {
            let from = with_suffix(&old_db, suffix);
            if from.exists() {
                fs::rename(from, with_suffix(&new_db, suffix))?;
            }
        }
        println!("Renamed {OLD_DB_FILE} to {DB_FILE}");
    }
    Ok(())
}

/// Create the folder and an empty database file that only the current user can read.
fn create_private(dir: &Path, file: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir)?;
    if !file.exists() {
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(false);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(file)?;
    }
    Ok(())
}

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or(Duration::ZERO).as_millis() as i64
}

#[derive(Debug, Clone, PartialEq)]
pub struct GameRow {
    pub version: i64,
    /// The saved session as JSON text, passed on exactly as stored.
    pub data: Option<String>,
    pub password_hash: Option<String>,
    pub gm_hash: Option<String>,
    pub group_id: Option<String>,
    /// Finished games are read-only for good.
    pub ended_at: Option<i64>,
    /// A finished game moved out of its table when a new one started: never reused.
    pub archived: bool,
}

pub struct GroupRow {
    pub id: String,
    pub name: String,
    pub gm_hash: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub color: String,
    pub archived: bool,
}

#[derive(Default)]
pub struct MemberPatch {
    pub name: Option<String>,
    pub color: Option<String>,
    pub archived: Option<bool>,
}

pub struct GroupGame {
    pub id: String,
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub ended_at: Option<i64>,
    pub archived: bool,
    /// JSON text.
    pub summary: Option<String>,
}

pub struct SavedVersion {
    pub version: i64,
    pub last_entry: Option<String>,
    pub at: i64,
}

#[derive(Debug, PartialEq)]
pub enum Saved {
    Ok(i64),
    /// Somebody saved since the version this was based on.
    Conflict,
    /// The game is finished.
    Ended,
}

/// What the replay needs from a saved session: the board without its ledger, plus the last entry id.
fn history_copy(session: &Value) -> Option<(String, Option<&str>)> {
    let state = session.get("state")?.as_object()?;
    let last = state.get("ledger").and_then(Value::as_array).and_then(|l| l.last());
    let last = last.and_then(|e| e.get("id")).and_then(Value::as_str);
    let mut rest = state.clone();
    rest.shift_remove("ledger");
    Some((Value::Object(rest).to_string(), last))
}

/// When a saved session's game finished, and its summary.
fn ended_of(session: &Value) -> Option<(i64, Option<String>)> {
    let ended = session.get("state")?.get("ended")?;
    let at = ended.get("at")?.as_f64()? as i64;
    Some((at, ended.get("summary").filter(|s| !s.is_null()).map(Value::to_string)))
}

fn game_id_of(session: &Value) -> Option<&str> {
    session.get("state")?.get("gameId")?.as_str().filter(|s| !s.is_empty())
}

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS games (
      id            TEXT PRIMARY KEY,
      version       INTEGER NOT NULL,
      data          TEXT,
      password_hash TEXT,
      gm_hash       TEXT,
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS groups (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      gm_hash    TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    -- The permanent players of a group. Past games refer to them, so they are archived, never deleted.
    CREATE TABLE IF NOT EXISTS group_members (
      group_id   TEXT NOT NULL,
      id         TEXT NOT NULL,
      name       TEXT NOT NULL,
      color      TEXT NOT NULL,
      archived   INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, id)
    );
    -- Every save is kept for replay and rewind: the game state without its ledger (the ledger is
    -- append-only, so any earlier point is a prefix of the current one), plus the id of the last
    -- ledger entry at that moment so a ledger entry can be matched to the board as it was.
    CREATE TABLE IF NOT EXISTS game_history (
      game_id    TEXT NOT NULL,
      version    INTEGER NOT NULL,
      state      TEXT NOT NULL,
      last_entry TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (game_id, version)
    );
";

/// Columns added after the first release.
const ADDED_COLUMNS: [(&str, &str); 4] =
    [("group_id", "TEXT"), ("summary", "TEXT"), ("ended_at", "INTEGER"), ("archived", "INTEGER NOT NULL DEFAULT 0")];

const GET_GAME: &str =
    "SELECT version, data, password_hash, gm_hash, group_id, ended_at, archived FROM games WHERE id = ?";

fn game_row(r: &Row) -> rusqlite::Result<GameRow> {
    Ok(GameRow {
        version: r.get(0)?,
        data: r.get(1)?,
        password_hash: r.get(2)?,
        gm_hash: r.get(3)?,
        group_id: r.get(4)?,
        ended_at: r.get(5)?,
        archived: r.get(6)?,
    })
}

fn member_row(r: &Row) -> rusqlite::Result<Member> {
    Ok(Member { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, archived: r.get(3)? })
}

pub struct Store {
    db: Connection,
    file: PathBuf,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Store> {
        Self::open_with_home(dir, &home())
    }

    fn open_with_home(dir: &Path, home: &Path) -> Result<Store> {
        migrate_old_data(dir, home)?;
        let file = dir.join(DB_FILE);
        create_private(dir, &file)?;
        let db = Connection::open(&file)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.execute_batch(SCHEMA)?;
        let have: HashSet<String> = db
            .prepare("PRAGMA table_info(games)")?
            .query_map([], |r| r.get("name"))?
            .collect::<rusqlite::Result<_>>()?;
        for (column, ddl) in ADDED_COLUMNS {
            if !have.contains(column) {
                db.execute_batch(&format!("ALTER TABLE games ADD COLUMN {column} {ddl}"))?;
            }
        }
        db.execute_batch("CREATE INDEX IF NOT EXISTS games_group ON games (group_id)")?;
        db.set_prepared_statement_cache_capacity(64);
        Ok(Store { db, file })
    }

    /// Absolute path of the database file.
    pub fn file(&self) -> &Path {
        &self.file
    }

    pub fn get_game(&self, id: &str) -> Result<Option<GameRow>> {
        Ok(self.db.prepare_cached(GET_GAME)?.query_row([id], game_row).optional()?)
    }

    /// Insert a new game; false if the id is taken.
    pub fn create_game(
        &self,
        id: &str,
        session: &Value,
        password_hash: Option<&str>,
        gm_hash: Option<&str>,
        group_id: Option<&str>,
    ) -> Result<bool> {
        let now = now_ms();
        let added = self
            .db
            .prepare_cached(
                "INSERT OR IGNORE INTO games (id, version, data, password_hash, gm_hash, group_id, created_at, updated_at)
                 VALUES (?, 1, ?, ?, ?, ?, ?, ?)",
            )?
            .execute(params![id, session.to_string(), password_hash, gm_hash, group_id, now, now])?;
        if added > 0 {
            self.record_history(id, 1, session);
        }
        Ok(added > 0)
    }

    /// Give an unclaimed game its passwords; false if it already has them.
    pub fn claim_game(&self, id: &str, password_hash: &str, gm_hash: &str) -> Result<bool> {
        let changed = self.db.execute(
            "UPDATE games SET password_hash = ?, gm_hash = ?
             WHERE id = ? AND password_hash IS NULL AND gm_hash IS NULL",
            [password_hash, gm_hash, id],
        )?;
        Ok(changed > 0)
    }

    /// Compare-and-set: only writes if nobody saved since `base_version`. A finished game refuses every
    /// change, except a brand-new game (different game id) replacing it in place, which first moves the
    /// finished one, with its replay history, to its own archived record.
    pub fn save_game(&mut self, id: &str, base_version: i64, session: &Value) -> Result<Saved> {
        // Any early return drops the transaction, which rolls it back.
        let tx = self.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let Some(game) = tx.prepare_cached(GET_GAME)?.query_row([id], game_row).optional()? else {
            return Ok(Saved::Conflict);
        };
        if game.version != base_version {
            return Ok(Saved::Conflict);
        }
        if game.archived {
            return Ok(Saved::Ended);
        }
        if game.ended_at.is_some() {
            // Finished for good. Only a different game (the table starting its next one) may take its place.
            let stored: Value = serde_json::from_str(game.data.as_deref().unwrap_or("null"))?;
            match (game_id_of(session), game_id_of(&stored)) {
                (Some(new), Some(old)) if new != old => {}
                _ => return Ok(Saved::Ended),
            }
            let archive_id = loop {
                let candidate = hex(&rand::random::<[u8; 4]>());
                if !tx.prepare_cached("SELECT 1 FROM games WHERE id = ?")?.exists([&candidate])? {
                    break candidate;
                }
            };
            tx.execute(
                "INSERT INTO games (id, version, data, password_hash, gm_hash, group_id, summary, ended_at, archived, created_at, updated_at)
                 SELECT ?, version, data, password_hash, gm_hash, group_id, summary, ended_at, 1, created_at, updated_at FROM games WHERE id = ?",
                [&archive_id, id],
            )?;
            tx.execute("UPDATE game_history SET game_id = ? WHERE game_id = ?", [&archive_id, id])?;
        }
        let (ended_at, summary) = ended_of(session).unzip();
        tx.prepare_cached(
            "UPDATE games SET data = ?, version = version + 1, updated_at = ?, summary = ?, ended_at = ? WHERE id = ?",
        )?
        .execute(params![session.to_string(), now_ms(), summary.flatten(), ended_at, id])?;
        tx.commit()?;
        self.record_history(id, base_version + 1, session);
        Ok(Saved::Ok(base_version + 1))
    }

    /// Keep a copy of this version for replay. Never fails the save it belongs to.
    fn record_history(&self, id: &str, version: i64, session: &Value) {
        let Some((state, last)) = history_copy(session) else { return };
        let saved = self
            .db
            .prepare_cached(
                "INSERT OR IGNORE INTO game_history (game_id, version, state, last_entry, created_at) VALUES (?, ?, ?, ?, ?)",
            )
            .and_then(|mut q| q.execute(params![id, version, state, last, now_ms()]));
        if let Err(err) = saved {
            eprintln!("Could not keep replay history: {err}");
        }
    }

    pub fn history_versions(&self, id: &str) -> Result<Vec<SavedVersion>> {
        let mut q = self.db.prepare_cached(
            "SELECT version, last_entry, created_at FROM game_history WHERE game_id = ? ORDER BY version",
        )?;
        let rows =
            q.query_map([id], |r| Ok(SavedVersion { version: r.get(0)?, last_entry: r.get(1)?, at: r.get(2)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The boards (JSON text) saved at these versions, at most `HISTORY_BATCH` of them.
    pub fn history_states(&self, id: &str, versions: &[i64]) -> Result<Vec<(i64, String)>> {
        let wanted = &versions[..versions.len().min(HISTORY_BATCH)];
        if wanted.is_empty() {
            return Ok(vec![]);
        }
        let marks = vec!["?"; wanted.len()].join(",");
        let mut q = self.db.prepare(&format!(
            "SELECT version, state FROM game_history WHERE version IN ({marks}) AND game_id = ? ORDER BY version"
        ))?;
        let args = wanted.iter().map(|v| rusqlite::types::Value::from(*v)).chain([id.to_owned().into()]);
        let rows = q.query_map(params_from_iter(args), |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// False if the id is taken.
    pub fn create_group(&self, id: &str, name: &str, gm_hash: &str) -> Result<bool> {
        let added = self.db.execute(
            "INSERT OR IGNORE INTO groups (id, name, gm_hash, created_at) VALUES (?, ?, ?, ?)",
            params![id, name, gm_hash, now_ms()],
        )?;
        Ok(added > 0)
    }

    pub fn get_group(&self, id: &str) -> Result<Option<GroupRow>> {
        let mut q = self.db.prepare_cached("SELECT id, name, gm_hash FROM groups WHERE id = ?")?;
        let row = q.query_row([id], |r| Ok(GroupRow { id: r.get(0)?, name: r.get(1)?, gm_hash: r.get(2)? }));
        Ok(row.optional()?)
    }

    pub fn list_members(&self, group: &str) -> Result<Vec<Member>> {
        let mut q = self.db.prepare_cached(
            "SELECT id, name, color, archived FROM group_members WHERE group_id = ? ORDER BY created_at, id",
        )?;
        let rows = q.query_map([group], member_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn add_member(&self, group: &str, m: &Member) -> Result<()> {
        self.db.execute(
            "INSERT INTO group_members (group_id, id, name, color, archived, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            params![group, m.id, m.name, m.color, m.archived, now_ms()],
        )?;
        Ok(())
    }

    /// The changed member, or None if there is no such member.
    pub fn update_member(&self, group: &str, id: &str, patch: MemberPatch) -> Result<Option<Member>> {
        self.db.execute(
            "UPDATE group_members SET name = coalesce(?, name), color = coalesce(?, color), archived = coalesce(?, archived)
             WHERE group_id = ? AND id = ?",
            params![patch.name, patch.color, patch.archived, group, id],
        )?;
        let mut q = self
            .db
            .prepare_cached("SELECT id, name, color, archived FROM group_members WHERE group_id = ? AND id = ?")?;
        Ok(q.query_row([group, id], member_row).optional()?)
    }

    /// Every game of the group, newest first (in progress ones too).
    pub fn list_group_games(&self, group: &str) -> Result<Vec<GroupGame>> {
        let mut q = self.db.prepare_cached(
            "SELECT id, version, created_at, updated_at, ended_at, archived, summary FROM games
             WHERE group_id = ? ORDER BY COALESCE(ended_at, updated_at) DESC",
        )?;
        let rows = q.query_map([group], |r| {
            Ok(GroupGame {
                id: r.get(0)?,
                version: r.get(1)?,
                created_at: r.get(2)?,
                updated_at: r.get(3)?,
                ended_at: r.get(4)?,
                archived: r.get(5)?,
                summary: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::{TempDir, tempdir};

    fn open() -> (TempDir, Store) {
        let tmp = tempdir().unwrap();
        let s = Store::open_with_home(&tmp.path().join("data"), tmp.path()).unwrap();
        (tmp, s)
    }

    fn session(rolls: i64, entries: &[&str]) -> Value {
        let ledger: Vec<Value> = entries.iter().map(|id| json!({ "id": id })).collect();
        json!({ "state": { "rolls": rolls, "ledger": ledger, "hexes": [] }, "history": [] })
    }

    /// A session whose game has (or hasn't) ended, with a summary like the app writes.
    fn game(id: &str, rolls: i64, ended: bool) -> Value {
        let mut s = json!({ "state": { "gameId": id, "rolls": rolls, "ledger": [{ "id": format!("{id}-{rolls}") }] }, "history": [] });
        if ended {
            let at = 1_700_000_000_000 + rolls;
            s["state"]["ended"] = json!({ "at": at, "winner": 0, "summary": { "game": "catan", "endedAt": at } });
        }
        s
    }

    fn data(s: &Store, id: &str) -> Value {
        serde_json::from_str(&s.get_game(id).unwrap().unwrap().data.unwrap()).unwrap()
    }

    fn versions(s: &Store, id: &str) -> Vec<i64> {
        s.history_versions(id).unwrap().iter().map(|v| v.version).collect()
    }

    #[test]
    fn data_folder_can_be_chosen_and_the_new_name_wins() {
        let home = std::path::absolute("home").unwrap();
        let old = std::path::absolute("old").unwrap();
        let new = std::path::absolute("new").unwrap();
        let dir = |pairs: &[(&str, &str)]| {
            data_dir(|n| pairs.iter().find(|(k, _)| *k == n).map(|(_, v)| v.to_string()), &home)
        };
        assert_eq!(dir(&[]), home.join(".game-ledger"));
        assert_eq!(dir(&[("GAME_LEDGER_DATA_DIR", " ")]), home.join(".game-ledger"));
        assert_eq!(dir(&[("GAME_LEDGER_DATA_DIR", "~")]), home);
        assert_eq!(dir(&[("GAME_LEDGER_DATA_DIR", "~/games")]), home.join("games"));
        let (o, n) = (old.to_str().unwrap(), new.to_str().unwrap());
        assert_eq!(dir(&[("HEX_LEDGER_DATA_DIR", o)]), old);
        assert_eq!(dir(&[("HEX_LEDGER_DATA_DIR", o), ("GAME_LEDGER_DATA_DIR", n)]), new);
    }

    #[cfg(unix)]
    #[test]
    fn creates_a_private_folder_and_file() {
        use std::os::unix::fs::PermissionsExt;
        let (tmp, s) = open();
        let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&tmp.path().join("data")), 0o700);
        assert_eq!(mode(s.file()), 0o600);
    }

    /// A home folder with an old ~/.hex-ledger holding one saved game, as the old server left it.
    fn old_install() -> (TempDir, PathBuf) {
        let tmp = tempdir().unwrap();
        let old = tmp.path().join(".hex-ledger");
        let mut s = Store::open_with_home(&old, tmp.path()).unwrap();
        s.create_game("abc", &session(3, &[]), Some("p"), Some("g"), None).unwrap();
        s.save_game("abc", 1, &session(4, &[])).unwrap();
        drop(s);
        fs::rename(old.join(DB_FILE), old.join(OLD_DB_FILE)).unwrap();
        (tmp, old)
    }

    #[test]
    fn moves_an_old_install_keeping_every_game() {
        let (tmp, old) = old_install();
        let s = Store::open_with_home(&tmp.path().join(".game-ledger"), tmp.path()).unwrap();
        assert!(!old.exists());
        assert_eq!(data(&s, "abc"), session(4, &[]));
        assert_eq!(versions(&s, "abc"), [1, 2]);
    }

    #[test]
    fn renames_only_the_file_in_a_chosen_folder() {
        let (tmp, old) = old_install();
        let s = Store::open_with_home(&old, tmp.path()).unwrap();
        assert_eq!(s.file(), old.join(DB_FILE));
        assert_eq!(s.get_game("abc").unwrap().unwrap().version, 2);
    }

    #[test]
    fn leaves_an_old_folder_alone_when_the_new_one_exists() {
        let (tmp, old) = old_install();
        let new = tmp.path().join(".game-ledger");
        fs::create_dir(&new).unwrap();
        let s = Store::open_with_home(&new, tmp.path()).unwrap();
        assert!(old.join(OLD_DB_FILE).exists());
        assert!(s.get_game("abc").unwrap().is_none());
    }

    #[test]
    fn round_trips_a_game_across_a_restart_and_refuses_a_taken_id() {
        let (tmp, mut s) = open();
        assert!(s.create_game("abc", &session(0, &[]), Some("p"), Some("g"), None).unwrap());
        assert!(!s.create_game("abc", &session(9, &[]), Some("p"), Some("g"), None).unwrap());
        assert_eq!(s.save_game("abc", 1, &session(1, &[])).unwrap(), Saved::Ok(2));
        assert_eq!(s.save_game("abc", 1, &session(2, &[])).unwrap(), Saved::Conflict);
        assert_eq!(s.save_game("nope", 1, &session(2, &[])).unwrap(), Saved::Conflict);
        drop(s);
        let s = Store::open_with_home(&tmp.path().join("data"), tmp.path()).unwrap();
        assert_eq!(data(&s, "abc"), session(1, &[]));
        let row = s.get_game("abc").unwrap().unwrap();
        assert_eq!((row.version, row.group_id, row.ended_at, row.archived), (2, None, None, false));
    }

    #[test]
    fn claims_an_unprotected_game_once() {
        let (_tmp, s) = open();
        s.create_game("old", &session(0, &[]), None, None, None).unwrap();
        assert!(s.claim_game("old", "x", "y").unwrap());
        assert!(!s.claim_game("old", "z", "z").unwrap());
        assert_eq!(s.get_game("old").unwrap().unwrap().password_hash.as_deref(), Some("x"));
    }

    #[test]
    fn history_keeps_every_version_without_its_ledger() {
        let (_tmp, mut s) = open();
        s.create_game("abc", &session(0, &[]), None, None, None).unwrap();
        s.save_game("abc", 1, &session(1, &["e1"])).unwrap();
        s.save_game("abc", 2, &session(2, &["e1", "e2"])).unwrap();
        let last: Vec<_> = s.history_versions("abc").unwrap().into_iter().map(|v| v.last_entry).collect();
        assert_eq!(last, [None, Some("e1".into()), Some("e2".into())]);
        let states = s.history_states("abc", &[3, 1, 99]).unwrap();
        assert_eq!(states[0].0, 1);
        assert_eq!(states[1], (3, r#"{"rolls":2,"hexes":[]}"#.to_string()));
        assert!(s.history_states("abc", &[]).unwrap().is_empty());
        for v in 3..70 {
            s.save_game("abc", v, &session(v, &[])).unwrap();
        }
        assert_eq!(s.history_states("abc", &(1..=70).collect::<Vec<_>>()).unwrap().len(), HISTORY_BATCH);
    }

    #[test]
    fn a_finished_game_can_only_be_replaced_by_a_new_one_and_is_kept() {
        let (_tmp, mut s) = open();
        s.create_game("abc", &game("g1", 0, false), Some("p"), Some("g"), Some("grp")).unwrap();
        s.save_game("abc", 1, &game("g1", 5, true)).unwrap();
        assert_eq!(s.get_game("abc").unwrap().unwrap().ended_at, Some(1_700_000_000_005));
        assert_eq!(s.save_game("abc", 2, &game("g1", 4, false)).unwrap(), Saved::Ended);
        assert_eq!(s.save_game("abc", 2, &json!({ "state": {} })).unwrap(), Saved::Ended);
        assert_eq!(s.save_game("abc", 1, &game("g2", 0, false)).unwrap(), Saved::Conflict);
        assert_eq!(s.list_group_games("grp").unwrap().len(), 1);

        assert_eq!(s.save_game("abc", 2, &game("g2", 0, false)).unwrap(), Saved::Ok(3));
        assert_eq!(versions(&s, "abc"), [3]);
        let games = s.list_group_games("grp").unwrap();
        assert_eq!(games.len(), 2);
        let old = games.iter().find(|g| g.archived).unwrap();
        assert_eq!(old.ended_at, Some(1_700_000_000_005));
        assert!(old.summary.as_deref().unwrap().contains("catan"));
        assert_eq!(data(&s, &old.id), game("g1", 5, true));
        assert_eq!(versions(&s, &old.id), [1, 2]);
        assert_eq!(s.save_game(&old.id, 2, &game("g3", 0, false)).unwrap(), Saved::Ended);
    }

    #[test]
    fn an_unfinished_game_is_replaced_without_archiving() {
        let (_tmp, mut s) = open();
        s.create_game("abc", &game("g1", 0, false), None, None, Some("grp")).unwrap();
        assert_eq!(s.save_game("abc", 1, &game("g2", 0, false)).unwrap(), Saved::Ok(2));
        assert_eq!(s.list_group_games("grp").unwrap().len(), 1);
    }

    #[test]
    fn groups_keep_their_players() {
        let (_tmp, s) = open();
        assert!(s.create_group("grp", "Friday night", "hash").unwrap());
        assert!(!s.create_group("grp", "Other", "hash").unwrap());
        assert_eq!(s.get_group("grp").unwrap().unwrap().name, "Friday night");
        assert!(s.get_group("nope").unwrap().is_none());
        let m = Member { id: "m1".into(), name: "Bo".into(), color: "#36c".into(), archived: false };
        s.add_member("grp", &m).unwrap();
        let patch = MemberPatch { name: Some("Bob".into()), archived: Some(true), ..Default::default() };
        let changed = Member { name: "Bob".into(), archived: true, ..m };
        assert_eq!(s.update_member("grp", "m1", patch).unwrap(), Some(changed.clone()));
        assert_eq!(s.update_member("grp", "nope", MemberPatch::default()).unwrap(), None);
        assert_eq!(s.list_members("grp").unwrap(), [changed]);
    }

    #[test]
    fn upgrades_a_database_from_the_first_release() {
        let tmp = tempdir().unwrap();
        let old = Connection::open(tmp.path().join(DB_FILE)).unwrap();
        old.execute_batch(
            "CREATE TABLE games (id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT, password_hash TEXT, gm_hash TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
             CREATE TABLE game_history (game_id TEXT NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL, last_entry TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (game_id, version));",
        )
        .unwrap();
        old.execute("INSERT INTO games VALUES ('keep', 7, ?, 'p', 'g', 1, 2)", [session(3, &[]).to_string()]).unwrap();
        drop(old);
        let mut s = Store::open_with_home(tmp.path(), tmp.path()).unwrap();
        assert_eq!(data(&s, "keep"), session(3, &[]));
        assert_eq!(s.save_game("keep", 7, &session(4, &[])).unwrap(), Saved::Ok(8));
    }
}
