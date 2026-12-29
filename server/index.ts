/**
 * Sync server for Game Ledger.
 *
 * Holds any number of games in a SQLite file (see server/db.ts). Each game has a join password (players can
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
 *   PUT  /api/games/:id              ← X-GM-Password, { baseVersion, session, clientId } → { version } | 409 | 403 (game over)
 *   POST /api/groups                 ← { name, gmPassword }                → { id }
 *   GET  /api/groups/:id             → { exists, name }
 *   POST /api/groups/:id/auth        ← { gmPassword }                      → { ok }
 *   GET  /api/groups/:id/overview    ← X-GM-Password → { name, members, games }   (history and permanent players)
 *   POST /api/groups/:id/members     ← X-GM-Password, { name, color }      → { member }
 *   PATCH /api/groups/:id/members/:m ← X-GM-Password, { name?, color?, archived? } → { member }
 *   GET  /api/games/:id/events?key=  → SSE: { type: 'game', version, session, origin } | { type: 'clients', clients }
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HISTORY_BATCH, openDb } from './db.ts';
import { AttemptLimiter, hashSecret, isValidGameId, newGameId, OPEN_SECRET, verifySecret } from './auth.ts';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
/** Port other devices use to reach the app (differs from PORT when a dev server proxies to us). */
const PUBLIC_PORT = Number(process.env.PUBLIC_PORT ?? PORT);
const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Set by `npm start` to serve the built app (e.g. "dist"). */
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(PROJECT_ROOT, process.env.STATIC_DIR) : undefined;
const MAX_BODY = 5 * 1024 * 1024;

const store = openDb();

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

/** Like checkSecret, but any of several hashes will do (the join password or the game-master password). */
async function checkAny(req: http.IncomingMessage, id: string, secret: unknown, stored: (string | null)[]) {
  const key = clientKey(req, id);
  if (limiter.blocked(key)) throw new HttpError(429, 'Too many wrong passwords. Wait a minute and try again.');
  let ok = false;
  for (const hash of stored) {
    if (await verifySecret(typeof secret === 'string' ? secret : null, hash)) {
      ok = true;
      break;
    }
  }
  if (ok) limiter.succeed(key);
  else limiter.fail(key);
  return ok;
}

const newMemberId = () => newGameId(8);

/** The group named in the URL, once the request has proved it is the game master of that group. */
async function groupAsGm(req: http.IncomingMessage, groupId: string) {
  const group = store.getGroup(groupId);
  if (!group) throw new HttpError(404, 'Group not found.');
  if (!(await checkSecret(req, `group:${groupId}`, req.headers['x-gm-password'], group.gm_hash))) {
    throw new HttpError(403, 'Wrong game-master password for this group.');
  }
  return group;
}

const cleanName = (v: unknown, max = 24) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cleanColor = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#888888');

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
    const body = await readJson<{ password?: string; gmPassword?: string; session?: unknown; groupId?: string; open?: boolean }>(req);
    if (!body.session || typeof body.session !== 'object') throw new HttpError(400, 'Missing game.');
    // A game in a group is run with the group's game-master password. A game in a group that has no password
    // is open too: nobody could be asked for a password the group never had.
    let groupId: string | null = null;
    let open = body.open === true;
    let gmHash = OPEN_SECRET;
    if (body.groupId) {
      const group = store.getGroup(body.groupId);
      if (!group) throw new HttpError(404, 'Group not found.');
      if (group.gm_hash === OPEN_SECRET) open = true;
      else {
        open = false; // a group with a password never gets an open game
        if (!(await checkSecret(req, `group:${group.id}`, body.gmPassword, group.gm_hash))) {
          throw new HttpError(403, 'Wrong game-master password for this group.');
        }
      }
      groupId = group.id;
      gmHash = group.gm_hash;
    }
    let passwordHash = OPEN_SECRET;
    if (!open) {
      if (!body.password) throw new HttpError(400, 'A join password is needed, or choose no password.');
      if (!body.groupId) {
        if (!body.gmPassword) throw new HttpError(400, 'Both passwords are needed, or choose no password.');
        if (body.password === body.gmPassword) throw new HttpError(400, 'Use a different game-master password.');
        gmHash = await hashSecret(body.gmPassword);
      }
      passwordHash = await hashSecret(body.password);
    } else {
      gmHash = OPEN_SECRET;
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = newGameId();
      if (store.createGame(id, body.session, passwordHash, gmHash, groupId)) return json(res, 201, { id, version: 1 });
    }
    throw new HttpError(500, 'Could not pick a game code.');
  }

  // ── Groups: permanent players and the history of finished games ──
  if (parts[0] === 'api' && parts[1] === 'groups') {
    if (parts.length === 2 && req.method === 'POST') {
      const body = await readJson<{ name?: string; gmPassword?: string; open?: boolean }>(req);
      const name = cleanName(body.name, 40);
      if (!name) throw new HttpError(400, 'Give the group a name.');
      // "No password" is a deliberate choice, never what happens when a password is simply missing.
      if (body.open !== true && (!body.gmPassword || body.gmPassword.length < 4)) {
        throw new HttpError(400, 'Choose a game-master password of at least 4 characters, or choose no password.');
      }
      const gmHash = body.open === true ? OPEN_SECRET : await hashSecret(body.gmPassword!);
      for (let attempt = 0; attempt < 5; attempt++) {
        const id = newGameId();
        if (store.createGroup(id, name, gmHash)) return json(res, 201, { id });
      }
      throw new HttpError(500, 'Could not pick a group code.');
    }
    const gid = parts[2];
    if (!gid || !isValidGameId(gid)) throw new HttpError(404, 'Group not found.');
    const sub = parts[3] ?? '';
    if (sub === '' && req.method === 'GET') {
      const group = store.getGroup(gid);
      return json(res, 200, group ? { exists: true, name: group.name, open: group.gm_hash === OPEN_SECRET } : { exists: false });
    }
    if (sub === 'auth' && req.method === 'POST') {
      const body = await readJson<{ gmPassword?: string }>(req);
      const group = store.getGroup(gid);
      if (!group) throw new HttpError(404, 'Group not found.');
      if (!(await checkSecret(req, `group:${gid}`, body.gmPassword, group.gm_hash))) throw new HttpError(403, 'Wrong game-master password.');
      return json(res, 200, { ok: true, name: group.name, open: group.gm_hash === OPEN_SECRET });
    }
    if (sub === 'overview' && req.method === 'GET') {
      const group = await groupAsGm(req, gid);
      return json(res, 200, { name: group.name, members: store.listMembers(gid), games: store.listGroupGames(gid) });
    }
    if (sub === 'members' && req.method === 'POST') {
      await groupAsGm(req, gid);
      const body = await readJson<{ name?: string; color?: string }>(req);
      const name = cleanName(body.name, 16);
      if (!name) throw new HttpError(400, 'Give the player a name.');
      if (store.listMembers(gid).some((m) => !m.archived && m.name.toLowerCase() === name.toLowerCase())) {
        throw new HttpError(409, `There is already a player called ${name}.`);
      }
      const member = { id: newMemberId(), name, color: cleanColor(body.color) };
      store.addMember(gid, member);
      return json(res, 201, { member: { ...member, archived: false } });
    }
    if (sub === 'members' && parts[4] && req.method === 'PATCH') {
      await groupAsGm(req, gid);
      const body = await readJson<{ name?: string; color?: string; archived?: boolean }>(req);
      const patch: { name?: string; color?: string; archived?: boolean } = {};
      if (body.name !== undefined) {
        patch.name = cleanName(body.name, 16);
        if (!patch.name) throw new HttpError(400, 'Give the player a name.');
      }
      if (body.color !== undefined) patch.color = cleanColor(body.color);
      if (body.archived !== undefined) patch.archived = !!body.archived;
      if (!store.updateMember(gid, parts[4], patch)) throw new HttpError(404, 'Player not found.');
      return json(res, 200, { member: store.listMembers(gid).find((m) => m.id === parts[4]) });
    }
    return json(res, 404, { error: 'not found' });
  }

  if (parts[0] !== 'api' || parts[1] !== 'games' || !parts[2]) {
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (STATIC_DIR) return serveStatic(req, res, STATIC_DIR);
    return json(res, 404, { error: 'not found' });
  }

  const id = parts[2];
  const action = parts[3] ?? '';
  if (!isValidGameId(id)) throw new HttpError(404, 'Game not found.');
  const game = store.getGame(id);
  if (!game) throw new HttpError(404, 'Game not found.');
  const claimed = game.password_hash !== null && game.gm_hash !== null;

  if (action === '' && req.method === 'GET') return json(res, 200, { exists: true, claimed, open: game.password_hash === OPEN_SECRET });

  if (action === 'claim' && req.method === 'POST') {
    const body = await readJson<{ password?: string; gmPassword?: string }>(req);
    if (claimed) throw new HttpError(409, 'This game already has a game master.');
    if (!body.password || !body.gmPassword) throw new HttpError(400, 'Both passwords are needed.');
    if (body.password === body.gmPassword) throw new HttpError(400, 'Use a different game-master password.');
    const [passwordHash, gmHash] = await Promise.all([hashSecret(body.password), hashSecret(body.gmPassword)]);
    if (!store.claimGame(id, passwordHash, gmHash)) throw new HttpError(409, 'This game already has a game master.');
    return json(res, 200, { ok: true });
  }

  if (!claimed) throw new HttpError(403, 'This game has no game master yet.');

  if (action === 'join' && req.method === 'POST') {
    const body = await readJson<{ password?: string }>(req);
    if (!(await checkAny(req, id, body.password, [game.password_hash, game.gm_hash]))) throw new HttpError(401, 'Wrong password.');
    return json(res, 200, { version: game.version, session: game.data, archived: game.archived });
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
    const saved = store.saveGame(id, body.baseVersion, body.session);
    if (!saved.ok && saved.reason === 'ended') {
      throw new HttpError(403, 'This game has ended, so it can no longer be changed.');
    }
    if (!saved.ok) {
      const latest = store.getGame(id);
      return json(res, 409, { version: latest?.version ?? 0, session: latest?.data ?? null });
    }
    json(res, 200, { version: saved.version });
    broadcast(id, { type: 'game', version: saved.version, session: body.session, origin: body.clientId ?? null });
    return;
  }

  // Replay: GET history?key=… lists every saved version; add &versions=3,4,5 to fetch those boards.
  if (action === 'history' && req.method === 'GET') {
    if (!(await checkAny(req, id, url.searchParams.get('key'), [game.password_hash, game.gm_hash]))) {
      throw new HttpError(401, 'Wrong password.');
    }
    const wanted = (url.searchParams.get('versions') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (wanted.length) return json(res, 200, { states: store.historyStates(id, wanted.slice(0, HISTORY_BATCH)) });
    return json(res, 200, { versions: store.historyVersions(id) });
  }

  if (action === 'events' && req.method === 'GET') {
    if (!(await checkAny(req, id, url.searchParams.get('key'), [game.password_hash, game.gm_hash]))) {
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
    const latest = store.getGame(id);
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
  console.log(`Game Ledger sync server on http://${HOST}:${PORT}${STATIC_DIR ? ` (serving ${STATIC_DIR})` : ''}`);
  console.log(`Games are stored in ${store.file}`);
});
