// @vitest-environment node
/**
 * The sync server's HTTP contract, tested from the outside: a real server process, on a free port,
 * with its own temporary data folder. Never point this at a server holding real games.
 *
 * SERVER_CMD chooses the server (default: the debug build of crates/server).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DEFAULT_CMD = path.join(ROOT, 'target', 'debug', process.platform === 'win32' ? 'game-ledger-server.exe' : 'game-ledger-server');
const CMD = process.env.SERVER_CMD?.split(' ') ?? [DEFAULT_CMD];

interface Server { port: number; base: string; dir: string; stop(): Promise<void> }

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
});

async function startServer(prepare?: (dataDir: string) => void, env: Record<string, string> = {}): Promise<Server> {
  const dir = mkdtempSync(path.join(tmpdir(), 'game-ledger-api-'));
  const data = path.join(dir, 'data');
  const site = path.join(dir, 'site');
  mkdirSync(data);
  mkdirSync(path.join(site, 'assets'), { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>home</title>');
  writeFileSync(path.join(site, 'assets', 'a b.js'), 'export {}');
  writeFileSync(path.join(site, 'assets', 'x.css'), 'a{}');
  writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  prepare?.(data);
  const port = await freePort();
  const child: ChildProcess = spawn(CMD[0], CMD.slice(1), {
    cwd: ROOT,
    env: { ...process.env, GAME_LEDGER_DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: site, ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errors = '';
  child.stderr!.on('data', (c) => { errors += c; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/api/health`);
      break;
    } catch {
      if (i > 100 || child.exitCode !== null) throw new Error(`The server did not start: ${errors}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  return {
    port, base, dir,
    stop: () => new Promise((resolve) => {
      const done = () => { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); resolve(); };
      if (child.exitCode !== null) return done();
      child.on('exit', done);
      child.kill('SIGKILL');
    }),
  };
}

let server: Server;
beforeAll(async () => { server = await startServer(); }, 20_000);
afterAll(async () => { await server?.stop(); });

type Reply = { status: number; body: any; headers: Headers };
async function call(method: string, url: string, body?: unknown, gm?: string, base = server.base): Promise<Reply> {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(gm === undefined ? {} : { 'X-GM-Password': gm }) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  const isJson = res.headers.get('content-type')?.includes('application/json');
  return { status: res.status, body: isJson ? JSON.parse(text) : text, headers: res.headers };
}
/** Exactly this request path, without the tidying a URL parser does. */
const rawGet = (p: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: server.port, path: p }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode!, body }));
  }).on('error', reject);
});

const session = (gameId: string, rolls: number, ended = false) => ({
  state: {
    zeta: 1, gameId, rolls, ledger: [{ id: `${gameId}-${rolls}` }], alpha: { x: 0.1, y: 86.60254037844386, z: 1e21, n: -0.30000000000000004 },
    ...(ended ? { ended: { at: 1_700_000_000_000 + rolls, winner: 0, summary: { game: 'catan', winner: 0 } } } : {}),
  },
  history: [], future: [],
});
const create = async (extra: object = {}, s = session('g1', 0)) => {
  const r = await call('POST', '/api/games', { session: s, password: 'join-me', gmPassword: 'boss-me', ...extra });
  expect(r.status).toBe(201);
  return r.body.id as string;
};
const save = (id: string, baseVersion: number, s: object, gm = 'boss-me', clientId = 'c1') =>
  call('PUT', `/api/games/${id}`, { baseVersion, session: s, clientId }, gm);

/** A live-update listener. */
function listen(id: string, key: string) {
  const messages: any[] = [];
  const waiting: (() => void)[] = [];
  let status = 0;
  let headers: http.IncomingHttpHeaders = {};
  const req = http.get(`${server.base}/api/games/${id}/events?key=${encodeURIComponent(key)}`, (res) => {
    status = res.statusCode!;
    headers = res.headers;
    let buf = '';
    res.on('data', (c) => {
      buf += c;
      let end: number;
      while ((end = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, end);
        buf = buf.slice(end + 2);
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (data) messages.push(JSON.parse(data));
        waiting.splice(0).forEach((w) => w());
      }
    });
    res.on('error', () => {});
    res.on('end', () => waiting.splice(0).forEach((w) => w()));
  });
  req.on('error', () => {});
  return {
    status: () => status,
    headers: () => headers,
    async next(): Promise<any> {
      const until = Date.now() + 3000;
      while (!messages.length) {
        if (Date.now() > until) throw new Error('No live update arrived.');
        await new Promise<void>((r) => { waiting.push(r); setTimeout(r, 200); });
      }
      return messages.shift();
    },
    count: () => messages.length,
    close: () => req.destroy(),
  };
}

describe('basics', () => {
  it('reports health with addresses other devices can use', async () => {
    const r = await call('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body.ok).toBe(true);
    for (const u of r.body.lanUrls) expect(u).toMatch(new RegExp(`^http://\\d+\\.\\d+\\.\\d+\\.\\d+:${server.port}$`));
  });

  it('answers unknown API paths with a JSON 404', async () => {
    for (const p of ['/api/nope', '/api/games', '/api/games/']) {
      expect(await call('GET', p)).toMatchObject({ status: 404, body: { error: 'not found' } });
    }
  });

  it('serves the app, and only the app', async () => {
    const home = await call('GET', '/');
    expect(home).toMatchObject({ status: 200, body: '<!doctype html><title>home</title>' });
    expect(home.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(home.headers.get('cache-control')).toBe('no-cache');
    const js = await call('GET', '/assets/a%20b.js');
    expect(js.body).toBe('export {}');
    expect(js.headers.get('content-type')).toBe('text/javascript');
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await call('GET', '/assets/x.css')).headers.get('content-type')).toBe('text/css');
    expect((await call('GET', '/some/page?game=x')).body).toContain('home'); // unknown paths get the app
  });

  it('never serves files outside the app', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt']) {
      expect((await rawGet(p)).body, p).not.toContain('secret');
    }
  });

  it('refuses broken and oversized bodies', async () => {
    expect(await call('POST', '/api/games', '{nope')).toMatchObject({ status: 400, body: { error: 'invalid JSON' } });
    expect(await call('POST', '/api/games', '')).toMatchObject({ status: 400, body: { error: 'Missing game.' } });
    const id = await create();
    expect((await save(id, 1, { state: { big: 'x'.repeat(4_500_000) } })).status).toBe(200);
    const big = await save(id, 2, { state: { big: 'x'.repeat(5 * 1024 * 1024) } }).catch(() => null);
    if (big) expect(big).toMatchObject({ status: 413, body: { error: 'too large' } });
    expect((await call('POST', `/api/games/${id}/join`, { password: 'join-me' })).body.version).toBe(2);
  });
});

describe('games', () => {
  it('needs two different passwords, or a choice to have none', async () => {
    const s = session('g', 0);
    const refused = async (body: object, error: string) =>
      expect(await call('POST', '/api/games', body)).toMatchObject({ status: 400, body: { error } });
    await refused({ session: 'text' }, 'Missing game.');
    await refused({ session: s }, 'A join password is needed, or choose no password.');
    await refused({ session: s, password: 'a' }, 'Both passwords are needed, or choose no password.');
    await refused({ session: s, password: 'a', gmPassword: 'a' }, 'Use a different game-master password.');
  });

  it('creates, describes and joins a game, giving back exactly what was saved', async () => {
    const r = await call('POST', '/api/games', { session: session('g1', 0), password: 'join-me', gmPassword: 'boss-me' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ id: expect.stringMatching(/^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/), version: 1 });
    const id = r.body.id;
    expect(await call('GET', `/api/games/${id}`)).toMatchObject({ status: 200, body: { exists: true, claimed: true, open: false } });
    const joined = await call('POST', `/api/games/${id}/join`, { password: 'join-me' });
    expect(joined).toMatchObject({ status: 200, body: { version: 1, archived: false } });
    // Key order and every digit survive.
    expect(JSON.stringify(joined.body.session)).toBe(JSON.stringify(session('g1', 0)));
    expect((await call('POST', `/api/games/${id}/join`, { password: 'boss-me' })).status).toBe(200);
    expect(await call('POST', `/api/games/${id}/join`, { password: 'x' })).toMatchObject({ status: 401, body: { error: 'Wrong password.' } });
    expect((await call('POST', `/api/games/${id}/join`, {})).status).toBe(401);
    expect(await call('POST', `/api/games/${id}/gm`, { gmPassword: 'boss-me' })).toMatchObject({ status: 200, body: { ok: true } });
    expect(await call('POST', `/api/games/${id}/gm`, { gmPassword: 'join-me' })).toMatchObject({ status: 403, body: { error: 'Wrong game-master password.' } });
    expect(await call('POST', `/api/games/${id}/claim`, { password: 'a', gmPassword: 'b' })).toMatchObject({ status: 409, body: { error: 'This game already has a game master.' } });
    expect(await call('GET', `/api/games/${id}/nope`)).toMatchObject({ status: 404, body: { error: 'not found' } });
  });

  it('knows which games exist', async () => {
    for (const id of ['nosuch', 'UPPER', 'a%20b', 'x'.repeat(41)]) {
      expect(await call('GET', `/api/games/${id}`), id).toMatchObject({ status: 404, body: { error: 'Game not found.' } });
    }
  });

  it('saves only for the game master, and only on top of the latest version', async () => {
    const id = await create();
    expect(await save(id, 1, session('g1', 1), 'join-me')).toMatchObject({ status: 403, body: { error: 'Only the game master can change the game.' } });
    expect((await call('PUT', `/api/games/${id}`, { baseVersion: 1, session: session('g1', 1) })).status).toBe(403);
    expect(await call('PUT', `/api/games/${id}`, { session: {} }, 'boss-me')).toMatchObject({ status: 400, body: { error: 'Expected { baseVersion, session }.' } });
    expect(await save(id, 1, session('g1', 1))).toMatchObject({ status: 200, body: { version: 2 } });
    const late = await save(id, 1, session('g1', 9));
    expect(late.status).toBe(409);
    expect(late.body).toEqual({ version: 2, session: session('g1', 1) });
  });

  it('an open game needs no password at all', async () => {
    const r = await call('POST', '/api/games', { session: session('g', 0), open: true });
    const id = r.body.id;
    expect((await call('GET', `/api/games/${id}`)).body.open).toBe(true);
    expect((await call('POST', `/api/games/${id}/join`, {})).status).toBe(200);
    expect((await save(id, 1, session('g', 1), '')).body).toEqual({ version: 2 });
  });

  it('keeps every version for replay', async () => {
    const id = await create();
    await save(id, 1, session('g1', 1));
    await save(id, 2, session('g1', 2));
    const h = await call('GET', `/api/games/${id}/history?key=join-me`);
    expect(h.body.versions.map((v: any) => [v.v, v.last])).toEqual([[1, 'g1-0'], [2, 'g1-1'], [3, 'g1-2']]);
    expect(Math.abs(Date.now() - h.body.versions[0].at)).toBeLessThan(60_000);
    const s = await call('GET', `/api/games/${id}/history?key=join-me&versions=3,x,-1,1,99,1.5`);
    expect(s.body.states.map((x: any) => x.version)).toEqual([1, 3]);
    expect(s.body.states[1].state.rolls).toBe(2);
    expect(s.body.states[1].state.ledger).toBeUndefined();
    expect(Object.keys(s.body.states[0].state)).toEqual(['zeta', 'gameId', 'rolls', 'alpha']);
    expect(await call('GET', `/api/games/${id}/history`)).toMatchObject({ status: 401, body: { error: 'Wrong password.' } });
  });

  it('slows down password guessing, per game', async () => {
    const id = await create();
    const other = await create();
    for (let i = 0; i < 10; i++) expect((await call('POST', `/api/games/${id}/gm`, { gmPassword: 'x' })).status).toBe(403);
    expect(await call('POST', `/api/games/${id}/gm`, { gmPassword: 'boss-me' }))
      .toMatchObject({ status: 429, body: { error: 'Too many wrong passwords. Wait a minute and try again.' } });
    expect((await call('POST', `/api/games/${id}/join`, { password: 'join-me' })).status).toBe(429);
    expect((await call('POST', `/api/games/${other}/gm`, { gmPassword: 'boss-me' })).status).toBe(200);
  });
});

describe('live updates', () => {
  it('sends the game at once, then every change with who made it, and counts viewers', async () => {
    const id = await create();
    const a = listen(id, 'join-me');
    expect(await a.next()).toEqual({ type: 'game', version: 1, session: session('g1', 0), origin: null });
    expect(await a.next()).toEqual({ type: 'clients', clients: 1 });
    expect(a.headers()['content-type']).toContain('text/event-stream');
    expect(a.headers()['cache-control']).toBe('no-cache, no-transform');
    const b = listen(id, 'boss-me');
    expect((await b.next()).type).toBe('game');
    expect(await b.next()).toEqual({ type: 'clients', clients: 2 });
    expect(await a.next()).toEqual({ type: 'clients', clients: 2 });
    await save(id, 1, session('g1', 1), 'boss-me', 'device-7');
    for (const l of [a, b]) expect(await l.next()).toEqual({ type: 'game', version: 2, session: session('g1', 1), origin: 'device-7' });
    b.close();
    expect(await a.next()).toEqual({ type: 'clients', clients: 1 });
    a.close();
  });

  it('keeps games apart, and refuses a wrong password', async () => {
    const one = await create();
    const two = await create();
    const a = listen(one, 'join-me');
    await a.next();
    await a.next();
    await save(two, 1, session('g1', 1));
    await new Promise((r) => setTimeout(r, 150));
    expect(a.count()).toBe(0);
    a.close();
    expect(await call('GET', `/api/games/${one}/events?key=nope`)).toMatchObject({ status: 401, body: { error: 'Wrong password.' } });
  });

  it('delivers a burst of saves in order', async () => {
    const r = await call('POST', '/api/games', { session: session('g', 0), open: true });
    const a = listen(r.body.id, '');
    await a.next();
    await a.next();
    for (let v = 1; v <= 25; v++) expect((await save(r.body.id, v, session('g', v), '')).status).toBe(200);
    for (let v = 2; v <= 26; v++) expect((await a.next()).version).toBe(v);
    a.close();
  });

  it('lets exactly one of several simultaneous saves win', async () => {
    const r = await call('POST', '/api/games', { session: session('g', 0), open: true });
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => save(r.body.id, 1, session('g', i + 1), '')));
    expect(results.map((x) => x.status).sort()).toEqual([200, 409, 409, 409, 409, 409, 409, 409]);
  });
});

describe('groups', () => {
  const newGroup = async (body: object = { name: '  Friday night ', gmPassword: 'group-pw' }) => {
    const r = await call('POST', '/api/groups', body);
    expect(r.status).toBe(201);
    return r.body.id as string;
  };

  it('are created with a name and a password, or a choice to have none', async () => {
    expect(await call('POST', '/api/groups', { name: ' ' })).toMatchObject({ status: 400, body: { error: 'Give the group a name.' } });
    for (const gmPassword of [undefined, 'abc']) {
      expect(await call('POST', '/api/groups', { name: 'A', gmPassword }))
        .toMatchObject({ status: 400, body: { error: 'Choose a game-master password of at least 4 characters, or choose no password.' } });
    }
    const id = await newGroup();
    expect((await call('GET', `/api/groups/${id}`)).body).toEqual({ exists: true, name: 'Friday night', open: false });
    expect(await call('GET', '/api/groups/nosuch')).toMatchObject({ status: 200, body: { exists: false } });
    expect(await call('GET', '/api/groups/BAD')).toMatchObject({ status: 404, body: { error: 'Group not found.' } });
    expect(await call('POST', `/api/groups/${id}/auth`, { gmPassword: 'group-pw' })).toMatchObject({ status: 200, body: { ok: true, name: 'Friday night', open: false } });
    expect(await call('POST', `/api/groups/${id}/auth`, { gmPassword: 'x' })).toMatchObject({ status: 403, body: { error: 'Wrong game-master password.' } });
    expect((await call('POST', '/api/groups/nosuch/auth', {})).status).toBe(404);
    expect(await call('GET', `/api/groups/${id}/nope`)).toMatchObject({ status: 404, body: { error: 'not found' } });
    const open = await newGroup({ name: 'x'.repeat(39) + '😀', open: true });
    // Names are cut at 40 UTF-16 units, as before; half an emoji can't be stored.
    expect((await call('GET', `/api/groups/${open}`)).body).toMatchObject({ open: true, name: expect.stringMatching(/^x{39}�?$/) });
  });

  it('keep permanent players', async () => {
    const id = await newGroup();
    const add = (b: object, pw = 'group-pw') => call('POST', `/api/groups/${id}/members`, b, pw);
    expect(await add({ name: 'Ann' }, 'x')).toMatchObject({ status: 403, body: { error: 'Wrong game-master password for this group.' } });
    expect(await add({ name: '' })).toMatchObject({ status: 400, body: { error: 'Give the player a name.' } });
    const ann = await add({ name: ' Ann ', color: '#D33333' });
    expect(ann.status).toBe(201);
    expect(ann.body.member).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: 'Ann', color: '#D33333', archived: false });
    expect(await add({ name: 'ANN' })).toMatchObject({ status: 409, body: { error: 'There is already a player called ANN.' } });
    const bo = (await add({ name: 'Bo', color: 'red' })).body.member;
    expect(bo.color).toBe('#888888');
    const patch = (m: string, b: object) => call('PATCH', `/api/groups/${id}/members/${m}`, b, 'group-pw');
    expect((await patch(bo.id, { archived: true })).body.member).toEqual({ ...bo, archived: true });
    expect((await patch(bo.id, { name: 'Bob' })).body.member).toEqual({ ...bo, name: 'Bob', archived: true });
    expect(await patch(bo.id, { name: ' ' })).toMatchObject({ status: 400, body: { error: 'Give the player a name.' } });
    expect(await patch('nope', { name: 'X' })).toMatchObject({ status: 404, body: { error: 'Player not found.' } });
    expect((await add({ name: 'Bob' })).status).toBe(201); // a retired player's name is free again
    expect((await call('GET', `/api/groups/${id}/overview`, undefined, 'group-pw')).body.members).toHaveLength(3);
  });

  it('own their games and keep finished ones when the next starts', async () => {
    const gid = await newGroup();
    const body = { session: session('g1', 0), password: 'join-me', groupId: gid };
    expect(await call('POST', '/api/games', { ...body, groupId: 'nosuch' })).toMatchObject({ status: 404, body: { error: 'Group not found.' } });
    expect((await call('POST', '/api/games', { ...body, gmPassword: 'x' })).status).toBe(403);
    expect((await call('POST', '/api/games', { ...body, open: true })).status).toBe(403);
    const id = (await call('POST', '/api/games', { ...body, gmPassword: 'group-pw' })).body.id;
    expect((await save(id, 1, session('g1', 5, true), 'group-pw')).body).toEqual({ version: 2 });
    expect(await save(id, 2, session('g1', 6), 'group-pw')).toMatchObject({ status: 403, body: { error: 'This game has ended, so it can no longer be changed.' } });
    expect((await save(id, 2, session('g2', 0), 'group-pw')).body).toEqual({ version: 3 });

    const o = (await call('GET', `/api/groups/${gid}/overview`, undefined, 'group-pw')).body;
    expect(Object.keys(o)).toEqual(['name', 'members', 'games']);
    expect(o.games).toHaveLength(2);
    const live = o.games.find((g: any) => !g.archived);
    const old = o.games.find((g: any) => g.archived);
    expect(live).toMatchObject({ id, version: 3, endedAt: null, summary: null });
    expect(old).toMatchObject({ version: 2, endedAt: 1_700_000_000_005, summary: { game: 'catan', winner: 0 } });
    expect(old.id).toMatch(/^[0-9a-f]{8}$/);
    expect((await call('POST', `/api/games/${old.id}/join`, { password: 'join-me' })).body).toMatchObject({ archived: true, session: session('g1', 5, true) });
    expect((await call('GET', `/api/games/${old.id}/history?key=join-me`)).body.versions.map((v: any) => v.v)).toEqual([1, 2]);
    expect((await call('GET', `/api/games/${id}/history?key=join-me`)).body.versions.map((v: any) => v.v)).toEqual([3]);
    expect((await save(old.id, 2, session('g3', 0), 'group-pw')).status).toBe(403);
  });

  it('a group without a password makes open games', async () => {
    const gid = await newGroup({ name: 'Open', open: true });
    const r = await call('POST', '/api/games', { session: session('g', 0), groupId: gid, password: 'ignored' });
    expect((await call('GET', `/api/games/${r.body.id}`)).body.open).toBe(true);
    expect((await call('GET', `/api/groups/${gid}/overview`)).body.games).toHaveLength(1);
  });
});

describe('a database written by the Node server (v0.11.0)', () => {
  let old: Server;
  beforeAll(async () => {
    old = await startServer((dir) => copyFileSync(path.join(ROOT, 'tests/fixtures/node-server.db'), path.join(dir, 'game-ledger.db')));
  }, 20_000);
  afterAll(async () => { await old?.stop(); });
  const ask = (m: string, url: string, body?: unknown, gm?: string) => call(m, url, body, gm, old.base);

  it('still opens with the same passwords, replay and group', async () => {
    expect((await ask('POST', '/api/games/friday/join', { password: 'pässwörd-1' })).body)
      .toEqual({ version: 3, session: session('g1', 2), archived: false });
    expect((await ask('POST', '/api/games/friday/join', { password: 'wrong' })).status).toBe(401);
    expect((await ask('GET', `/api/games/friday/history?key=${encodeURIComponent('pässwörd-1')}`)).body.versions).toHaveLength(3);
    expect((await ask('PUT', '/api/games/friday', { baseVersion: 3, session: session('g1', 3) }, 'boss-1')).body).toEqual({ version: 4 });
    const o = (await ask('GET', '/api/groups/family/overview', undefined, 'boss-1')).body;
    expect(o).toMatchObject({ name: 'Family', members: [{ id: 'm1', name: 'Ann', color: '#dd3333', archived: false }] });
    expect(o.games).toHaveLength(1);
  });

  it('lets a game from before passwords be claimed, once', async () => {
    expect((await ask('GET', '/api/games/ancient')).body).toEqual({ exists: true, claimed: false, open: false });
    expect(await ask('POST', '/api/games/ancient/join', { password: 'a' })).toMatchObject({ status: 403, body: { error: 'This game has no game master yet.' } });
    expect(await ask('POST', '/api/games/ancient/claim', { password: 'a' })).toMatchObject({ status: 400, body: { error: 'Both passwords are needed.' } });
    expect(await ask('POST', '/api/games/ancient/claim', { password: 'a', gmPassword: 'a' })).toMatchObject({ status: 400, body: { error: 'Use a different game-master password.' } });
    expect((await ask('POST', '/api/games/ancient/claim', { password: 'a', gmPassword: 'b' })).body).toEqual({ ok: true });
    expect((await ask('POST', '/api/games/ancient/claim', { password: 'c', gmPassword: 'd' })).status).toBe(409);
    expect((await ask('POST', '/api/games/ancient/join', { password: 'a' })).status).toBe(200);
  });
});
