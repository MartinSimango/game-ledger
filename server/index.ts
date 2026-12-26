/**
 * Sync server for Settlers Counter.
 *
 * Holds any number of games in Postgres. Each game has a join password (players can
 * watch) and a game-master password (only the GM can change the game). Every change
 * is pushed to that game's viewers over Server-Sent Events. With STATIC_DIR set
 * (`npm start`) it also serves the built app, so devices only need one address.
 *
 *   GET  /api/health                 → { ok, lanUrls }
 *   GET  /api/games/:id/history?key= → { versions } · &versions=1,2 → { states }  (replay)
 *   POST /api/games                  ← { password, gmPassword, session }   → { id, version }
 *   GET  /api/games/:id              → { exists, claimed }
 *   POST /api/games/:id/join         ← { password }                       → { version, session }
 *   POST /api/games/:id/gm           ← { gmPassword }                     → { ok }
 *   POST /api/games/:id/claim        ← { password, gmPassword }           → { ok }   (games without passwords only)
 *   PUT  /api/games/:id              ← X-GM-Password, { baseVersion, session, clientId } → { version } | 409
 *   GET  /api/games/:id/events?key=  → SSE: { type: 'game', version, session, origin } | { type: 'clients', clients }
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { AttemptLimiter, hashSecret, isValidGameId, newGameId, verifySecret } from './auth.ts';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
/** Port other devices use to reach the app (differs from PORT when a dev server proxies to us). */
const PUBLIC_PORT = Number(process.env.PUBLIC_PORT ?? PORT);
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://settlers:settlers@127.0.0.1:5434/settlers';
const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Set by `npm start` to serve the built app (e.g. "dist"). */
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(PROJECT_ROOT, process.env.STATIC_DIR) : undefined;
const MAX_BODY = 5 * 1024 * 1024;

const pool = new pg.Pool({ connectionString: DATABASE_URL });

await pool.query(`
  CREATE TABLE IF NOT EXISTS games (
    id         text PRIMARY KEY,
    version    integer NOT NULL,
    data       jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
await pool.query(`
  ALTER TABLE games
    ADD COLUMN IF NOT EXISTS password_hash text,
    ADD COLUMN IF NOT EXISTS gm_hash text,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now()`);

// Every save is kept for replay and rewind: the game state without its ledger (the ledger is
// append-only, so any earlier point is a prefix of the current one), plus the id of the last
// ledger entry at that moment so a ledger entry can be matched to the board as it was.
await pool.query(`
  CREATE TABLE IF NOT EXISTS game_history (
    game_id    text NOT NULL,
    version    integer NOT NULL,
    state      jsonb NOT NULL,
    last_entry text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (game_id, version)
  )`);

/** Keep a copy of this version for replay. Never fails the save it belongs to. */
async function recordHistory(id: string, version: number, sessionJson: string) {
  try {
    await pool.query(
      `INSERT INTO game_history (game_id, version, state, last_entry)
       SELECT $1, $2, (s->'state') - 'ledger'::text, (s->'state'->'ledger'->-1)->>'id'
       FROM (SELECT $3::jsonb AS s) x
       WHERE s->'state' IS NOT NULL
       ON CONFLICT DO NOTHING`,
      [id, version, sessionJson],
    );
  } catch (err) {
    console.error('Could not keep replay history:', (err as Error).message);
  }
}

/** Most versions one request may ask for. */
const HISTORY_BATCH = 60;

interface GameRow {
  version: number;
  data: unknown;
  password_hash: string | null;
  gm_hash: string | null;
}

async function getGame(id: string): Promise<GameRow | null> {
  const { rows } = await pool.query<GameRow>(
    'SELECT version, data, password_hash, gm_hash FROM games WHERE id = $1',
    [id],
  );
  return rows[0] ?? null;
}

/** Compare-and-set: only writes if nobody else has saved since `baseVersion`. */
async function saveGame(id: string, baseVersion: number, session: unknown): Promise<number | null> {
  const sessionJson = JSON.stringify(session);
  const { rows } = await pool.query<{ version: number }>(
    `UPDATE games SET data = $2, version = version + 1, updated_at = now()
     WHERE id = $1 AND version = $3 RETURNING version`,
    [id, sessionJson, baseVersion],
  );
  const version = rows[0]?.version ?? null;
  if (version !== null) await recordHistory(id, version, sessionJson);
  return version;
}

// ── Server-Sent Events, per game ───────────────────────────────────────────

const listeners = new Map<string, Set<http.ServerResponse>>();

function send(res: http.ServerResponse, payload: object) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function broadcast(id: string, payload: object) {
  for (const res of listeners.get(id) ?? []) send(res, payload);
}

function broadcastClients(id: string) {
  broadcast(id, { type: 'clients', clients: listeners.get(id)?.size ?? 0 });
}

setInterval(() => {
  for (const set of listeners.values()) for (const res of set) res.write(': ping\n\n');
}, 25_000).unref();

// ── Helpers ────────────────────────────────────────────────────────────────

const limiter = new AttemptLimiter(10, 60_000);

function json(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readJson<T>(req: http.IncomingMessage): Promise<T> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'too large');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as T;
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

function clientKey(req: http.IncomingMessage, id: string) {
  return `${req.socket.remoteAddress ?? '?'}:${id}`;
}

/** Check a password against a stored hash, with brute-force limiting per address and game. */
async function checkSecret(req: http.IncomingMessage, id: string, secret: unknown, stored: string | null) {
  const key = clientKey(req, id);
  if (limiter.blocked(key)) throw new HttpError(429, 'Too many wrong passwords. Wait a minute and try again.');
  const ok = await verifySecret(typeof secret === 'string' ? secret : null, stored);
  if (ok) limiter.succeed(key);
  else limiter.fail(key);
  return ok;
}

/** Addresses other devices on the network can use to reach this server. */
function lanUrls(): string[] {
  const urls: string[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      // Wi-Fi/Ethernet (en*, eth*, wl*) before virtual bridges (Docker, VMs).
      const rank = /^(en|eth|wl)/.test(name) ? 0 : 1;
      urls.push(`${rank}|http://${a.address}:${PUBLIC_PORT}`);
    }
  }
  return urls.sort().map((u) => u.slice(2));
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, root: string) {
  const url = new URL(req.url ?? '/', 'http://x');
  const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = path.join(root, rel);
  if (!file.startsWith(root + path.sep) && file !== root) return json(res, 403, { error: 'forbidden' });
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(root, 'index.html');
  }
  try {
    await stat(file);
  } catch {
    return json(res, 404, { error: 'not found' });
  }
  const isHtml = path.extname(file) === '.html';
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    // The page must always be fresh so a new version is picked up; hashed assets can be cached.
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  createReadStream(file).pipe(res);
}

// ── Routes ─────────────────────────────────────────────────────────────────

async function route(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  const parts = url.pathname.split('/').filter(Boolean); // ['api', 'games', id, action?]

  if (url.pathname === '/api/health') return json(res, 200, { ok: true, lanUrls: lanUrls() });

  if (url.pathname === '/api/games' && req.method === 'POST') {
    const body = await readJson<{ password?: string; gmPassword?: string; session?: unknown }>(req);
    if (!body.password || !body.gmPassword) throw new HttpError(400, 'Both passwords are needed.');
    if (body.password === body.gmPassword) throw new HttpError(400, 'Use a different game-master password.');
    if (!body.session || typeof body.session !== 'object') throw new HttpError(400, 'Missing game.');
    const [passwordHash, gmHash] = await Promise.all([hashSecret(body.password), hashSecret(body.gmPassword)]);
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = newGameId();
      const { rowCount } = await pool.query(
        `INSERT INTO games (id, version, data, password_hash, gm_hash) VALUES ($1, 1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [id, JSON.stringify(body.session), passwordHash, gmHash],
      );
      if (rowCount) {
        await recordHistory(id, 1, JSON.stringify(body.session));
        return json(res, 201, { id, version: 1 });
      }
    }
    throw new HttpError(500, 'Could not pick a game code.');
  }

  if (parts[0] !== 'api' || parts[1] !== 'games' || !parts[2]) {
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (STATIC_DIR) return serveStatic(req, res, STATIC_DIR);
    return json(res, 404, { error: 'not found' });
  }

  const id = parts[2];
  const action = parts[3] ?? '';
  if (!isValidGameId(id)) throw new HttpError(404, 'Game not found.');
  const game = await getGame(id);
  if (!game) throw new HttpError(404, 'Game not found.');
  const claimed = game.password_hash !== null && game.gm_hash !== null;

  if (action === '' && req.method === 'GET') return json(res, 200, { exists: true, claimed });

  if (action === 'claim' && req.method === 'POST') {
    const body = await readJson<{ password?: string; gmPassword?: string }>(req);
    if (claimed) throw new HttpError(409, 'This game already has a game master.');
    if (!body.password || !body.gmPassword) throw new HttpError(400, 'Both passwords are needed.');
    if (body.password === body.gmPassword) throw new HttpError(400, 'Use a different game-master password.');
    const [passwordHash, gmHash] = await Promise.all([hashSecret(body.password), hashSecret(body.gmPassword)]);
    const { rowCount } = await pool.query(
      `UPDATE games SET password_hash = $2, gm_hash = $3
       WHERE id = $1 AND password_hash IS NULL AND gm_hash IS NULL`,
      [id, passwordHash, gmHash],
    );
    if (!rowCount) throw new HttpError(409, 'This game already has a game master.');
    return json(res, 200, { ok: true });
  }

  if (!claimed) throw new HttpError(403, 'This game has no game master yet.');

  if (action === 'join' && req.method === 'POST') {
    const body = await readJson<{ password?: string }>(req);
    if (!(await checkSecret(req, id, body.password, game.password_hash))) throw new HttpError(401, 'Wrong password.');
    return json(res, 200, { version: game.version, session: game.data });
  }

  if (action === 'gm' && req.method === 'POST') {
    const body = await readJson<{ gmPassword?: string }>(req);
    if (!(await checkSecret(req, id, body.gmPassword, game.gm_hash))) throw new HttpError(403, 'Wrong game-master password.');
    return json(res, 200, { ok: true });
  }

  if (action === '' && req.method === 'PUT') {
    const gmPassword = req.headers['x-gm-password'];
    if (!(await checkSecret(req, id, gmPassword, game.gm_hash))) {
      throw new HttpError(403, 'Only the game master can change the game.');
    }
    const body = await readJson<{ baseVersion?: number; session?: unknown; clientId?: string }>(req);
    if (typeof body.baseVersion !== 'number' || !body.session || typeof body.session !== 'object') {
      throw new HttpError(400, 'Expected { baseVersion, session }.');
    }
    const version = await saveGame(id, body.baseVersion, body.session);
    if (version === null) {
      const latest = await getGame(id);
      return json(res, 409, { version: latest?.version ?? 0, session: latest?.data ?? null });
    }
    json(res, 200, { version });
    broadcast(id, { type: 'game', version, session: body.session, origin: body.clientId ?? null });
    return;
  }

  // Replay: GET history?key=… lists every saved version; add &versions=3,4,5 to fetch those boards.
  if (action === 'history' && req.method === 'GET') {
    if (!(await checkSecret(req, id, url.searchParams.get('key'), game.password_hash))) {
      throw new HttpError(401, 'Wrong password.');
    }
    const wanted = (url.searchParams.get('versions') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (wanted.length) {
      const { rows } = await pool.query<{ version: number; state: unknown }>(
        'SELECT version, state FROM game_history WHERE game_id = $1 AND version = ANY($2::int[])',
        [id, wanted.slice(0, HISTORY_BATCH)],
      );
      return json(res, 200, { states: rows });
    }
    const { rows } = await pool.query<{ version: number; last_entry: string | null; at: Date }>(
      'SELECT version, last_entry, created_at AS at FROM game_history WHERE game_id = $1 ORDER BY version',
      [id],
    );
    return json(res, 200, { versions: rows.map((r) => ({ v: r.version, last: r.last_entry, at: r.at.getTime() })) });
  }

  if (action === 'events' && req.method === 'GET') {
    if (!(await checkSecret(req, id, url.searchParams.get('key'), game.password_hash))) {
      throw new HttpError(401, 'Wrong password.');
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    let set = listeners.get(id);
    if (!set) listeners.set(id, (set = new Set()));
    const viewers = set;
    viewers.add(res);
    const latest = await getGame(id);
    send(res, { type: 'game', version: latest?.version ?? 0, session: latest?.data ?? null, origin: null });
    broadcastClients(id);
    req.on('close', () => {
      viewers.delete(res);
      if (viewers.size === 0) listeners.delete(id);
      else broadcastClients(id);
    });
    return;
  }

  json(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (err instanceof HttpError) {
      if (!res.headersSent) json(res, err.status, { error: err.message });
      return;
    }
    // A client hanging up mid-request isn't worth logging.
    const e = err as NodeJS.ErrnoException;
    if (e?.code === 'ECONNRESET' || e?.message === 'aborted') return;
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: 'Server error.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Settlers Counter sync server on http://${HOST}:${PORT}${STATIC_DIR ? ` (serving ${STATIC_DIR})` : ''}`);
});
