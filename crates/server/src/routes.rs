//! The HTTP API and the app's files.
//!
//! ```text
//! GET   /api/health                 → { ok, lanUrls }
//! GET   /api/games/:id/history?key= → { versions } · &versions=1,2 → { states }  (replay)
//! POST  /api/games                  ← { password, gmPassword, session }   → { id, version }
//! GET   /api/games/:id              → { exists, claimed, open }
//! POST  /api/games/:id/join         ← { password }                       → { version, session, archived }
//! POST  /api/games/:id/gm           ← { gmPassword }                     → { ok }
//! POST  /api/games/:id/claim        ← { password, gmPassword }           → { ok }   (games without passwords only)
//! PUT   /api/games/:id              ← X-GM-Password, { baseVersion, session, clientId } → { version } | 409 | 403 (game over)
//! GET   /api/games/:id/events?key=  → SSE: { type: 'game', version, session, origin } | { type: 'clients', clients }
//! POST  /api/groups                 ← { name, gmPassword }                → { id }
//! GET   /api/groups/:id             → { exists, name, open }
//! POST  /api/groups/:id/auth        ← { gmPassword }                      → { ok, name, open }
//! GET   /api/groups/:id/overview    ← X-GM-Password → { name, members, games }   (history and permanent players)
//! POST  /api/groups/:id/members     ← X-GM-Password, { name, color }      → { member }
//! PATCH /api/groups/:id/members/:m  ← X-GM-Password, { name?, color?, archived? } → { member }
//! ```
//!
//! tests/api/contract.test.ts checks all of this against a running server.

use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use axum::body::{Body, to_bytes};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::response::Response;
use futures_util::stream;
use percent_encoding::percent_decode_str;
use serde_json::value::RawValue;
use serde_json::{Value, json};

use crate::auth::{AttemptLimiter, OPEN_SECRET, hash_secret, is_valid_id, new_id, verify_secret};
use crate::db::{GameRow, GroupRow, Member, MemberPatch, Saved, Store};
use crate::events::Events;
use crate::{Assets, net};

const MAX_BODY: usize = 5 * 1024 * 1024;

/// The games and who is watching them, behind one lock: a save and its live update happen as one step,
/// as do fetching the latest game and starting to listen, so no update is missed or out of order.
pub struct Table {
    pub store: Store,
    pub events: Events,
}

pub struct App {
    table: Mutex<Table>,
    limiter: Mutex<AttemptLimiter>,
    assets: Assets,
    public_port: u16,
}

impl App {
    pub fn new(store: Store, assets: Assets, public_port: u16) -> Self {
        App {
            table: Mutex::new(Table { store, events: Events::default() }),
            limiter: Mutex::new(AttemptLimiter::new(10, Duration::from_secs(60))),
            assets,
            public_port,
        }
    }

    /// Never hold this across an `.await`.
    pub fn table(&self) -> MutexGuard<'_, Table> {
        self.table.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn limiter(&self) -> MutexGuard<'_, AttemptLimiter> {
        self.limiter.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub struct HttpError(StatusCode, String);

type Reply = Result<Response, HttpError>;

fn fail<T>(status: StatusCode, message: impl Into<String>) -> Result<T, HttpError> {
    Err(HttpError(status, message.into()))
}

impl From<Box<dyn std::error::Error + Send + Sync>> for HttpError {
    fn from(err: Box<dyn std::error::Error + Send + Sync>) -> Self {
        eprintln!("{err}");
        HttpError(StatusCode::INTERNAL_SERVER_ERROR, "Server error.".into())
    }
}

fn response(status: StatusCode, content_type: &'static str, cache: &'static str, body: Body) -> Response {
    let mut res = Response::new(body);
    *res.status_mut() = status;
    res.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    res
}

fn json_text(status: StatusCode, text: String) -> Response {
    response(status, "application/json", "no-store", Body::from(text))
}

fn ok(body: Value) -> Reply {
    Ok(json_text(StatusCode::OK, body.to_string()))
}

fn created(body: Value) -> Reply {
    Ok(json_text(StatusCode::CREATED, body.to_string()))
}

fn not_found() -> Reply {
    fail(StatusCode::NOT_FOUND, "not found")
}

/// Saved JSON, passed on exactly as it was stored.
fn raw(text: Option<&str>) -> Result<&RawValue, HttpError> {
    serde_json::from_str(text.unwrap_or("null")).map_err(|e| HttpError::from(Box::from(e)))
}

/// `{ version, session, …more }`, where `more` is JSON to add at the end.
fn game_json(version: i64, session: Option<&str>, more: &str) -> Result<String, HttpError> {
    Ok(format!(r#"{{"version":{version},"session":{}{more}}}"#, raw(session)?.get()))
}

async fn read_json(body: Body) -> Result<Value, HttpError> {
    let Ok(bytes) = to_bytes(body, MAX_BODY).await else {
        return fail(StatusCode::PAYLOAD_TOO_LARGE, "too large");
    };
    if bytes.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice(&bytes).or_else(|_| fail(StatusCode::BAD_REQUEST, "invalid JSON"))
}

/// A non-empty string field.
fn text<'a>(body: &'a Value, name: &str) -> Option<&'a str> {
    body.get(name).and_then(Value::as_str).filter(|s| !s.is_empty())
}

/// A session is a JSON object; anything else is no game at all.
fn session_of(body: &Value) -> Option<&Value> {
    body.get("session").filter(|s| s.is_object() || s.is_array())
}

/// Trimmed, and cut to `max` UTF-16 units: the same length the app's input fields allow.
fn clean_name(value: Option<&Value>, max: usize) -> String {
    let units: Vec<u16> = value.and_then(Value::as_str).unwrap_or_default().trim().encode_utf16().take(max).collect();
    String::from_utf16_lossy(&units)
}

fn clean_color(value: Option<&Value>) -> String {
    match value.and_then(Value::as_str) {
        Some(c) if c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit()) => c.into(),
        _ => "#888888".into(),
    }
}

fn member_json(m: &Member) -> Value {
    json!({ "id": m.id, "name": m.name, "color": m.color, "archived": m.archived })
}

/// One request, minus its body.
struct Caller {
    app: Arc<App>,
    address: SocketAddr,
    headers: HeaderMap,
    query: Vec<(String, String)>,
}

impl Caller {
    fn param(&self, name: &str) -> Option<&str> {
        self.query.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }

    /// The game-master password sent with the request. Headers arrive as Latin-1, as browsers send them.
    fn gm_password(&self) -> Option<String> {
        self.headers.get("x-gm-password").map(|v| v.as_bytes().iter().map(|&b| b as char).collect())
    }

    /// Check a password against stored hashes (any of them will do), with brute-force limiting per
    /// address and game.
    async fn check(&self, id: &str, secret: Option<&str>, stored: &[Option<&str>]) -> Result<bool, HttpError> {
        let key = format!("{}:{id}", self.address.ip());
        if self.app.limiter().blocked(&key, Instant::now()) {
            return fail(StatusCode::TOO_MANY_REQUESTS, "Too many wrong passwords. Wait a minute and try again.");
        }
        let mut right = false;
        for hash in stored {
            if verify_secret(secret, *hash).await {
                right = true;
                break;
            }
        }
        let mut limiter = self.app.limiter();
        if right {
            limiter.succeed(&key);
        } else {
            limiter.fail(&key, Instant::now());
        }
        Ok(right)
    }

    fn group(&self, id: &str) -> Result<GroupRow, HttpError> {
        match self.app.table().store.get_group(id)? {
            Some(group) => Ok(group),
            None => fail(StatusCode::NOT_FOUND, "Group not found."),
        }
    }

    /// The group named in the URL, once the request has proved it is the game master of that group.
    async fn group_as_gm(&self, id: &str, password: Option<&str>) -> Result<GroupRow, HttpError> {
        let group = self.group(id)?;
        if !self.check(&format!("group:{id}"), password, &[Some(&group.gm_hash)]).await? {
            return fail(StatusCode::FORBIDDEN, "Wrong game-master password for this group.");
        }
        Ok(group)
    }

    /// Players may look with either password.
    async fn check_viewer(&self, id: &str, game: &GameRow, password: Option<&str>) -> Result<(), HttpError> {
        if !self.check(id, password, &[game.password_hash.as_deref(), game.gm_hash.as_deref()]).await? {
            return fail(StatusCode::UNAUTHORIZED, "Wrong password.");
        }
        Ok(())
    }
}

async fn hash(secret: &str) -> Result<String, HttpError> {
    hash_secret(secret).await.ok_or_else(|| HttpError::from(Box::from("Could not hash a password.")))
}

pub async fn handle(
    State(app): State<Arc<App>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    req: Request,
) -> Response {
    let (parts, body) = req.into_parts();
    let query = form_urlencoded::parse(parts.uri.query().unwrap_or_default().as_bytes()).into_owned().collect();
    let caller = Caller { app, address, headers: parts.headers, query };
    match route(&caller, &parts.method, &parts.uri, body).await {
        Ok(res) => res,
        Err(HttpError(status, message)) => json_text(status, json!({ "error": message }).to_string()),
    }
}

async fn route(caller: &Caller, method: &Method, uri: &Uri, body: Body) -> Reply {
    let path = uri.path();
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    match parts.as_slice() {
        ["api", "health"] => ok(json!({ "ok": true, "lanUrls": net::lan_urls(caller.app.public_port) })),
        ["api", "games"] if method == Method::POST => create_game(caller, body).await,
        ["api", "games", id, rest @ ..] => {
            game_route(caller, method, id, rest.first().copied().unwrap_or_default(), body).await
        }
        ["api", "groups"] if method == Method::POST => create_group(caller, body).await,
        ["api", "groups", id, rest @ ..] => group_route(caller, method, id, rest, body).await,
        ["api", ..] => not_found(),
        _ => serve_file(&caller.app.assets, path).await,
    }
}

// ── Games ──────────────────────────────────────────────────────────────────

async fn create_game(caller: &Caller, body: Body) -> Reply {
    const BAD: StatusCode = StatusCode::BAD_REQUEST;
    let body = read_json(body).await?;
    let Some(session) = session_of(&body) else { return fail(BAD, "Missing game.") };
    let (password, gm_password) = (text(&body, "password"), text(&body, "gmPassword"));

    // A game in a group is run with the group's game-master password. A game in a group that has no
    // password is open too: nobody could be asked for a password the group never had. And a group with
    // a password never gets an open game.
    let group = match text(&body, "groupId") {
        Some(id) => {
            let group = caller.group(id)?;
            if group.gm_hash != OPEN_SECRET {
                caller.group_as_gm(id, gm_password).await?;
            }
            Some(group)
        }
        None => None,
    };
    let open = match &group {
        Some(group) => group.gm_hash == OPEN_SECRET,
        None => body["open"] == true,
    };
    let (password_hash, gm_hash) = if open {
        (OPEN_SECRET.to_owned(), OPEN_SECRET.to_owned())
    } else {
        let Some(password) = password else {
            return fail(BAD, "A join password is needed, or choose no password.");
        };
        let gm_hash = match &group {
            Some(group) => group.gm_hash.clone(),
            None => {
                let Some(gm_password) = gm_password else {
                    return fail(BAD, "Both passwords are needed, or choose no password.");
                };
                if password == gm_password {
                    return fail(BAD, "Use a different game-master password.");
                }
                hash(gm_password).await?
            }
        };
        (hash(password).await?, gm_hash)
    };
    let group_id = group.as_ref().map(|g| g.id.as_str());
    for _ in 0..5 {
        let id = new_id(6);
        if caller.app.table().store.create_game(&id, session, Some(&password_hash), Some(&gm_hash), group_id)? {
            return created(json!({ "id": id, "version": 1 }));
        }
    }
    fail(StatusCode::INTERNAL_SERVER_ERROR, "Could not pick a game code.")
}

async fn game_route(caller: &Caller, method: &Method, id: &str, action: &str, body: Body) -> Reply {
    let game = if is_valid_id(id) { caller.app.table().store.get_game(id)? } else { None };
    let Some(game) = game else { return fail(StatusCode::NOT_FOUND, "Game not found.") };
    let claimed = game.password_hash.is_some() && game.gm_hash.is_some();
    let open = game.password_hash.as_deref() == Some(OPEN_SECRET);
    let (get, post) = (method == Method::GET, method == Method::POST);

    match action {
        "" if get => return ok(json!({ "exists": true, "claimed": claimed, "open": open })),
        "claim" if post => return claim_game(caller, id, claimed, body).await,
        _ if !claimed => return fail(StatusCode::FORBIDDEN, "This game has no game master yet."),
        _ => {}
    }
    match action {
        "join" if post => {
            let body = read_json(body).await?;
            caller.check_viewer(id, &game, text(&body, "password")).await?;
            let more = format!(r#","archived":{}"#, game.archived);
            Ok(json_text(StatusCode::OK, game_json(game.version, game.data.as_deref(), &more)?))
        }
        "gm" if post => {
            let body = read_json(body).await?;
            if !caller.check(id, text(&body, "gmPassword"), &[game.gm_hash.as_deref()]).await? {
                return fail(StatusCode::FORBIDDEN, "Wrong game-master password.");
            }
            ok(json!({ "ok": true }))
        }
        "" if method == Method::PUT => save_game(caller, id, &game, body).await,
        "history" if get => history(caller, id, &game).await,
        "events" if get => watch(caller, id, &game).await,
        _ => not_found(),
    }
}

async fn claim_game(caller: &Caller, id: &str, claimed: bool, body: Body) -> Reply {
    const TAKEN: &str = "This game already has a game master.";
    let body = read_json(body).await?;
    if claimed {
        return fail(StatusCode::CONFLICT, TAKEN);
    }
    let (Some(password), Some(gm_password)) = (text(&body, "password"), text(&body, "gmPassword")) else {
        return fail(StatusCode::BAD_REQUEST, "Both passwords are needed.");
    };
    if password == gm_password {
        return fail(StatusCode::BAD_REQUEST, "Use a different game-master password.");
    }
    let (password_hash, gm_hash) = (hash(password).await?, hash(gm_password).await?);
    if !caller.app.table().store.claim_game(id, &password_hash, &gm_hash)? {
        return fail(StatusCode::CONFLICT, TAKEN);
    }
    ok(json!({ "ok": true }))
}

async fn save_game(caller: &Caller, id: &str, game: &GameRow, body: Body) -> Reply {
    if !caller.check(id, caller.gm_password().as_deref(), &[game.gm_hash.as_deref()]).await? {
        return fail(StatusCode::FORBIDDEN, "Only the game master can change the game.");
    }
    let body = read_json(body).await?;
    let base = body.get("baseVersion").and_then(Value::as_f64);
    let (Some(base), Some(session)) = (base, session_of(&body)) else {
        return fail(StatusCode::BAD_REQUEST, "Expected { baseVersion, session }.");
    };
    let mut table = caller.app.table();
    match table.store.save_game(id, base as i64, session)? {
        Saved::Ok(version) => {
            let origin = body.get("clientId").unwrap_or(&Value::Null);
            table.events.broadcast(
                id,
                &format!(r#"{{"type":"game","version":{version},"session":{session},"origin":{origin}}}"#),
            );
            ok(json!({ "version": version }))
        }
        Saved::Ended => fail(StatusCode::FORBIDDEN, "This game has ended, so it can no longer be changed."),
        Saved::Conflict => {
            let latest = table.store.get_game(id)?;
            let (version, data) = latest.map_or((0, None), |g| (g.version, g.data));
            Ok(json_text(StatusCode::CONFLICT, game_json(version, data.as_deref(), "")?))
        }
    }
}

/// Replay: `history?key=…` lists every saved version; add `&versions=3,4,5` to fetch those boards.
async fn history(caller: &Caller, id: &str, game: &GameRow) -> Reply {
    caller.check_viewer(id, game, caller.param("key")).await?;
    let wanted: Vec<i64> = caller
        .param("versions")
        .unwrap_or_default()
        .split(',')
        .filter_map(|v| v.trim().parse().ok())
        .filter(|v| *v > 0)
        .collect();
    let table = caller.app.table();
    if wanted.is_empty() {
        let versions = table.store.history_versions(id)?;
        let list: Vec<Value> =
            versions.iter().map(|v| json!({ "v": v.version, "last": v.last_entry, "at": v.at })).collect();
        return ok(json!({ "versions": list }));
    }
    let states: Vec<String> = table
        .store
        .history_states(id, &wanted)?
        .iter()
        .map(|(v, state)| Ok(format!(r#"{{"version":{v},"state":{}}}"#, raw(Some(state))?.get())))
        .collect::<Result<_, HttpError>>()?;
    Ok(json_text(StatusCode::OK, format!(r#"{{"states":[{}]}}"#, states.join(","))))
}

/// Takes the viewer off the list when their connection ends.
struct Seat {
    app: Arc<App>,
    game: String,
    id: u64,
}

impl Drop for Seat {
    fn drop(&mut self) {
        self.app.table().events.leave(&self.game, self.id);
    }
}

async fn watch(caller: &Caller, id: &str, game: &GameRow) -> Reply {
    caller.check_viewer(id, game, caller.param("key")).await?;
    let (seat_id, messages) = {
        let mut table = caller.app.table();
        // Read again under the lock: someone may have saved while the password was checked.
        let latest = table.store.get_game(id)?;
        let (version, data) = latest.map_or((0, None), |g| (g.version, g.data));
        let session = raw(data.as_deref())?.get();
        let first = format!(r#"{{"type":"game","version":{version},"session":{session},"origin":null}}"#);
        table.events.join(id, &first)
    };
    let seat = Seat { app: caller.app.clone(), game: id.to_owned(), id: seat_id };
    let stream = stream::unfold((messages, seat), |(mut messages, seat)| async move {
        let text = messages.recv().await?;
        Some((Ok::<_, Infallible>(text), (messages, seat)))
    });
    let mut res = response(StatusCode::OK, "text/event-stream", "no-cache, no-transform", Body::from_stream(stream));
    res.headers_mut().insert("x-accel-buffering", HeaderValue::from_static("no"));
    Ok(res)
}

// ── Groups: permanent players and the history of finished games ────────────

async fn create_group(caller: &Caller, body: Body) -> Reply {
    let body = read_json(body).await?;
    let name = clean_name(body.get("name"), 40);
    if name.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "Give the group a name.");
    }
    // "No password" is a deliberate choice, never what happens when a password is simply missing.
    let gm_hash = if body["open"] == true {
        OPEN_SECRET.to_owned()
    } else {
        match text(&body, "gmPassword").filter(|p| p.encode_utf16().count() >= 4) {
            Some(password) => hash(password).await?,
            None => {
                return fail(
                    StatusCode::BAD_REQUEST,
                    "Choose a game-master password of at least 4 characters, or choose no password.",
                );
            }
        }
    };
    for _ in 0..5 {
        let id = new_id(6);
        if caller.app.table().store.create_group(&id, &name, &gm_hash)? {
            return created(json!({ "id": id }));
        }
    }
    fail(StatusCode::INTERNAL_SERVER_ERROR, "Could not pick a group code.")
}

async fn group_route(caller: &Caller, method: &Method, id: &str, rest: &[&str], body: Body) -> Reply {
    if !is_valid_id(id) {
        return fail(StatusCode::NOT_FOUND, "Group not found.");
    }
    let gm_password = caller.gm_password();
    match rest {
        [] if method == Method::GET => match caller.app.table().store.get_group(id)? {
            Some(g) => ok(json!({ "exists": true, "name": g.name, "open": g.gm_hash == OPEN_SECRET })),
            None => ok(json!({ "exists": false })),
        },
        ["auth", ..] if method == Method::POST => {
            let body = read_json(body).await?;
            let group = caller.group(id)?;
            let key = format!("group:{id}");
            if !caller.check(&key, text(&body, "gmPassword"), &[Some(&group.gm_hash)]).await? {
                return fail(StatusCode::FORBIDDEN, "Wrong game-master password.");
            }
            ok(json!({ "ok": true, "name": group.name, "open": group.gm_hash == OPEN_SECRET }))
        }
        ["overview", ..] if method == Method::GET => {
            let group = caller.group_as_gm(id, gm_password.as_deref()).await?;
            let table = caller.app.table();
            let members: Vec<Value> = table.store.list_members(id)?.iter().map(member_json).collect();
            let games: Vec<Value> = table
                .store
                .list_group_games(id)?
                .into_iter()
                .map(|g| {
                    let summary: Value = g.summary.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
                    json!({
                        "id": g.id, "version": g.version, "createdAt": g.created_at, "updatedAt": g.updated_at,
                        "endedAt": g.ended_at, "archived": g.archived, "summary": summary,
                    })
                })
                .collect();
            ok(json!({ "name": group.name, "members": members, "games": games }))
        }
        ["members", ..] if method == Method::POST => {
            caller.group_as_gm(id, gm_password.as_deref()).await?;
            let body = read_json(body).await?;
            let name = clean_name(body.get("name"), 16);
            if name.is_empty() {
                return fail(StatusCode::BAD_REQUEST, "Give the player a name.");
            }
            let table = caller.app.table();
            let taken = |m: &Member| !m.archived && m.name.to_lowercase() == name.to_lowercase();
            if table.store.list_members(id)?.iter().any(taken) {
                return fail(StatusCode::CONFLICT, format!("There is already a player called {name}."));
            }
            let member = Member { id: new_id(8), name, color: clean_color(body.get("color")), archived: false };
            table.store.add_member(id, &member)?;
            created(json!({ "member": member_json(&member) }))
        }
        ["members", member, ..] if method == Method::PATCH => {
            caller.group_as_gm(id, gm_password.as_deref()).await?;
            let body = read_json(body).await?;
            let patch = MemberPatch {
                name: body.get("name").map(|n| clean_name(Some(n), 16)),
                color: body.get("color").map(|c| clean_color(Some(c))),
                archived: body.get("archived").map(|a| a == true),
            };
            if patch.name.as_deref() == Some("") {
                return fail(StatusCode::BAD_REQUEST, "Give the player a name.");
            }
            match caller.app.table().store.update_member(id, member, patch)? {
                Some(m) => ok(json!({ "member": member_json(&m) })),
                None => fail(StatusCode::NOT_FOUND, "Player not found."),
            }
        }
        _ => not_found(),
    }
}

// ── The app's own files ────────────────────────────────────────────────────

fn mime(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|(_, ext)| ext) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript",
        Some("css") => "text/css",
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

/// The file a URL path names, or None if it could lead anywhere but into the app's folder.
fn safe_path(url_path: &str) -> Option<String> {
    let path = percent_decode_str(url_path).decode_utf8().ok()?;
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    let odd = |p: &&str| *p == ".." || p.contains(['\\', ':', '\0']);
    if parts.is_empty() || parts.iter().any(odd) { None } else { Some(parts.join("/")) }
}

async fn read_asset(assets: &Assets, path: &str) -> Option<Vec<u8>> {
    match assets {
        Assets::None => None,
        Assets::Folder(root) => tokio::fs::read(root.join(path)).await.ok(),
        Assets::Embedded(get) => get(path),
    }
}

async fn serve_file(assets: &Assets, url_path: &str) -> Reply {
    const INDEX: &str = "index.html";
    let mut path = safe_path(url_path).unwrap_or_else(|| INDEX.into());
    let mut content = read_asset(assets, &path).await;
    if content.is_none() && path != INDEX {
        path = INDEX.into(); // the app works out what to show
        content = read_asset(assets, &path).await;
    }
    let Some(content) = content else { return not_found() };
    // The page must always be fresh so a new version is picked up; hashed assets can be cached.
    let cache = if path.ends_with(".html") { "no-cache" } else { "public, max-age=31536000, immutable" };
    Ok(response(StatusCode::OK, mime(&path), cache, Body::from(content)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_paths_inside_the_app_are_served() {
        assert_eq!(safe_path("/assets/a%20b.js").as_deref(), Some("assets/a b.js"));
        assert_eq!(safe_path("//assets/./x.css").as_deref(), Some("assets/x.css"));
        for bad in ["/", "/../x", "/%2e%2e/x", "/a/..%2f..%2fx", "/..%5cx", "/C:%5cx", "/C:/x", "/a%00", "/%ff"] {
            assert_eq!(safe_path(bad), None, "{bad}");
        }
    }

    #[test]
    fn names_are_trimmed_and_cut_like_the_input_fields() {
        assert_eq!(clean_name(Some(&json!("  Ann  ")), 16), "Ann");
        assert_eq!(clean_name(Some(&json!("😀😀😀")), 4), "😀😀");
        assert_eq!(clean_name(Some(&json!(5)), 4), "");
        assert_eq!(clean_name(None, 4), "");
    }
}
