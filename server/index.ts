/**
 * Live-sync server for Settlers Counter.
 *
 * Keeps one shared game in Postgres and pushes every change to all connected
 * browsers over Server-Sent Events. In production (`npm start`) it also serves
 * the built app from dist/, so devices only need one address.
 *
 *   GET  /api/game    → { version, session }
 *   PUT  /api/game    ← { baseVersion, session, clientId }  → { version } | 409 { version, session }
 *   GET  /api/events  → SSE stream of { version, session, origin, clients }
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://settlers:settlers@127.0.0.1:5434/settlers';
const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Set by `npm start` to serve the built app (e.g. "dist"). */
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(PROJECT_ROOT, process.env.STATIC_DIR) : undefined;
/** Which game slot to use; tests use their own so they never touch the real game. */
const GAME_ID = process.env.GAME_ID ?? 'default';
const MAX_BODY = 5 * 1024 * 1024;

const pool = new pg.Pool({ connectionString: DATABASE_URL });

await pool.query(`
  CREATE TABLE IF NOT EXISTS games (
    id         text PRIMARY KEY,
    version    integer NOT NULL,
    data       jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);

interface Snapshot {
  version: number;
  session: unknown;
}

async function readGame(): Promise<Snapshot> {
  const { rows } = await pool.query<{ version: number; data: unknown }>(
    'SELECT version, data FROM games WHERE id = $1',
    [GAME_ID],
  );
  return rows[0] ? { version: rows[0].version, session: rows[0].data } : { version: 0, session: null };
}

/** Compare-and-set: only writes if nobody else has saved since `baseVersion`. */
async function writeGame(baseVersion: number, session: unknown): Promise<number | null> {
  const { rows } = await pool.query<{ version: number }>(
    `INSERT INTO games (id, version, data) VALUES ($1, 1, $2)
     ON CONFLICT (id) DO UPDATE
       SET data = EXCLUDED.data, version = games.version + 1, updated_at = now()
       WHERE games.version = $3
     RETURNING version`,
    [GAME_ID, JSON.stringify(session), baseVersion],
  );
  return rows[0]?.version ?? null;
}

// ── Server-Sent Events ─────────────────────────────────────────────────────

const listeners = new Set<http.ServerResponse>();

function send(res: http.ServerResponse, payload: object) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function broadcast(payload: object) {
  for (const res of listeners) send(res, payload);
}

function broadcastClients() {
  broadcast({ type: 'clients', clients: listeners.size });
}

setInterval(() => {
  for (const res of listeners) res.write(': ping\n\n');
}, 25_000).unref();

// ── HTTP ───────────────────────────────────────────────────────────────────

function json(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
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
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  try {
    if (url.pathname === '/api/game' && req.method === 'GET') {
      return json(res, 200, await readGame());
    }

    if (url.pathname === '/api/game' && req.method === 'PUT') {
      const body = JSON.parse(await readBody(req)) as { baseVersion?: number; session?: unknown; clientId?: string };
      if (typeof body.baseVersion !== 'number' || body.session === undefined) {
        return json(res, 400, { error: 'expected { baseVersion, session }' });
      }
      const version = await writeGame(body.baseVersion, body.session);
      if (version === null) return json(res, 409, await readGame());
      json(res, 200, { version });
      broadcast({ type: 'game', version, session: body.session, origin: body.clientId ?? null });
      return;
    }

    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      listeners.add(res);
      send(res, { type: 'game', ...(await readGame()), origin: null });
      broadcastClients();
      req.on('close', () => {
        listeners.delete(res);
        broadcastClients();
      });
      return;
    }

    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (STATIC_DIR) return serveStatic(req, res, STATIC_DIR);
    json(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Settlers Counter sync server on http://${HOST}:${PORT}${STATIC_DIR ? ` (serving ${STATIC_DIR})` : ''}`);
});
