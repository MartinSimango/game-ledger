// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dataDir, openDb, type Store } from '../server/db';

const dirs: string[] = [];
const stores: Store[] = [];
function open() {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'hexledger-')), 'data');
  dirs.push(dir);
  const s = openDb(dir);
  stores.push(s);
  return { dir, s };
}
afterEach(() => {
  while (stores.length) stores.pop()!.close();
  while (dirs.length) rmSync(path.dirname(dirs.pop()!), { recursive: true, force: true });
});

const session = (rolls: number, ledger: { id: string }[] = []) => ({ state: { rolls, ledger, hexes: [] }, history: [] });

describe('data folder', () => {
  it('defaults to ~/.game-ledger and can be overridden', () => {
    expect(dataDir({})).toBe(path.join(homedir(), '.game-ledger'));
    expect(dataDir({ GAME_LEDGER_DATA_DIR: '~/games' })).toBe(path.join(homedir(), 'games'));
    expect(dataDir({ GAME_LEDGER_DATA_DIR: '/var/hex' })).toBe('/var/hex');
  });
  it('still understands the old HEX_LEDGER_DATA_DIR, and the new name wins', () => {
    expect(dataDir({ HEX_LEDGER_DATA_DIR: '/old' })).toBe('/old');
    expect(dataDir({ HEX_LEDGER_DATA_DIR: '/old', GAME_LEDGER_DATA_DIR: '/new' })).toBe('/new');
  });
  it('creates a private folder and file', () => {
    const { dir, s } = open();
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(s.file).mode & 0o777).toBe(0o600);
    expect(path.basename(s.file)).toBe('game-ledger.db');
  });
});

describe('moving an install from before the rename', () => {
  /** A home folder with an old ~/.hex-ledger holding one saved game, as the old server left it. */
  function oldInstall() {
    const home = mkdtempSync(path.join(tmpdir(), 'hexledger-home-'));
    dirs.push(path.join(home, 'x')); // cleaned up through its parent
    const old = path.join(home, '.hex-ledger');
    const s = openDb(old, home);
    s.createGame('abc', session(3), 'p', 'g');
    s.saveGame('abc', 1, session(4));
    s.close();
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(path.join(old, `game-ledger.db${suffix}`))) renameSync(path.join(old, `game-ledger.db${suffix}`), path.join(old, `hex-ledger.db${suffix}`));
    }
    return { home, old };
  }

  it('renames the default folder and the database file, keeping every game and its history', () => {
    const { home, old } = oldInstall();
    const dir = path.join(home, '.game-ledger');
    const s = openDb(dir, home);
    stores.push(s);
    expect(existsSync(old)).toBe(false);
    expect(path.basename(s.file)).toBe('game-ledger.db');
    expect(s.getGame('abc')).toMatchObject({ version: 2, data: session(4) });
    expect(s.historyVersions('abc').map((v) => v.v)).toEqual([1, 2]);
  });

  it('renames the database file inside a folder chosen by the environment, but not the folder', () => {
    const { home, old } = oldInstall();
    const s = openDb(old, home);
    stores.push(s);
    expect(existsSync(old)).toBe(true);
    expect(path.basename(s.file)).toBe('game-ledger.db');
    expect(s.getGame('abc')).toMatchObject({ version: 2 });
  });

  it('leaves an old folder alone when the new one already exists', () => {
    const { home, old } = oldInstall();
    const dir = path.join(home, '.game-ledger');
    mkdirSync(dir);
    stores.push(openDb(dir, home));
    expect(existsSync(old)).toBe(true);
    expect(existsSync(path.join(old, 'hex-ledger.db'))).toBe(true);
  });
});

describe('games', () => {
  it('round-trips a game and refuses a taken id', () => {
    const { s } = open();
    expect(s.createGame('abc', session(0), 'p', 'g')).toBe(true);
    expect(s.createGame('abc', session(9), 'p', 'g')).toBe(false);
    const row = s.getGame('abc')!;
    expect(row).toMatchObject({ version: 1, password_hash: 'p', gm_hash: 'g' });
    expect(row.data).toEqual(session(0));
    expect(s.getGame('nope')).toBeNull();
  });

  it('saves compare-and-set', () => {
    const { s } = open();
    s.createGame('abc', session(0), 'p', 'g');
    expect(s.saveGame('abc', 1, session(1))).toEqual({ ok: true, version: 2 });
    expect(s.saveGame('abc', 1, session(2))).toEqual({ ok: false, reason: 'conflict' }); // stale
    expect(s.getGame('abc')!.data).toEqual(session(1));
    expect(s.saveGame('abc', 2, session(3))).toEqual({ ok: true, version: 3 });
  });

  it('claims an unprotected game once', () => {
    const { s } = open();
    s.createGame('old', session(0), null, null); // a game made before passwords existed
    s.createGame('abc', session(0), 'p', 'g');
    expect(s.claimGame('abc', 'x', 'y')).toBe(false);
    expect(s.claimGame('old', 'x', 'y')).toBe(true);
    expect(s.claimGame('old', 'z', 'z')).toBe(false);
    expect(s.getGame('old')).toMatchObject({ password_hash: 'x', gm_hash: 'y' });
  });

  it('keeps games across a restart', () => {
    const { s, dir } = open();
    s.createGame('abc', session(0), 'p', 'g');
    s.saveGame('abc', 1, session(5));
    s.close();
    stores.pop();
    const again = openDb(dir);
    stores.push(again);
    expect(again.getGame('abc')).toMatchObject({ version: 2, data: session(5) });
  });
});

describe('replay history', () => {
  it('keeps every version without its ledger, with the last entry id', () => {
    const { s } = open();
    s.createGame('abc', session(0, []), 'p', 'g');
    s.saveGame('abc', 1, session(1, [{ id: 'e1' }]));
    s.saveGame('abc', 2, session(2, [{ id: 'e1' }, { id: 'e2' }]));
    const list = s.historyVersions('abc');
    expect(list.map((v) => [v.v, v.last])).toEqual([[1, null], [2, 'e1'], [3, 'e2']]);
    expect(list[0].at).toBeGreaterThan(1_600_000_000_000);
    const states = s.historyStates('abc', [3, 1, 99]);
    expect(states.map((x) => x.version)).toEqual([1, 3]);
    expect((states[1].state as { ledger?: unknown }).ledger).toBeUndefined();
    expect((states[1].state as { rolls: number }).rolls).toBe(2);
    expect(s.historyStates('abc', [])).toEqual([]);
    expect(s.historyVersions('other')).toEqual([]);
  });

  it('caps one request at 60 versions', () => {
    const { s } = open();
    s.createGame('abc', session(0), 'p', 'g');
    for (let v = 1; v < 70; v++) s.saveGame('abc', v, session(v));
    expect(s.historyStates('abc', Array.from({ length: 70 }, (_, i) => i + 1))).toHaveLength(60);
  });
});

/** A session whose game has (or hasn't) ended, with a summary like the app writes. */
const gameSession = (gameId: string, rolls: number, ended = false) => ({
  state: {
    gameId, rolls, ledger: [{ id: `${gameId}-${rolls}` }],
    ...(ended ? { ended: { at: 1_700_000_000_000 + rolls, winner: 0, summary: { game: 'catan', endedAt: 1_700_000_000_000 + rolls, winner: 0, players: [] } } } : {}),
  },
  history: [],
});

describe('finished games', () => {
  it('can no longer be changed', () => {
    const { s } = open();
    s.createGame('abc', gameSession('g1', 0), 'p', 'g');
    expect(s.saveGame('abc', 1, gameSession('g1', 5, true))).toEqual({ ok: true, version: 2 });
    expect(s.getGame('abc')).toMatchObject({ archived: false });
    expect(s.getGame('abc')!.ended_at).toBe(1_700_000_000_005);
    // Same game again (an undo, a stale device): refused.
    expect(s.saveGame('abc', 2, gameSession('g1', 4))).toEqual({ ok: false, reason: 'ended' });
    expect(s.saveGame('abc', 2, gameSession('g1', 5, true))).toEqual({ ok: false, reason: 'ended' });
    expect(s.getGame('abc')!.version).toBe(2);
  });

  it('a new game replaces it in place, and the finished one is kept with its replay history', () => {
    const { s } = open();
    s.createGame('abc', gameSession('g1', 0), 'p', 'g', 'grp');
    s.saveGame('abc', 1, gameSession('g1', 3));
    s.saveGame('abc', 2, gameSession('g1', 5, true));
    expect(s.historyVersions('abc').map((v) => v.v)).toEqual([1, 2, 3]);

    expect(s.saveGame('abc', 3, gameSession('g2', 0))).toEqual({ ok: true, version: 4 });
    const live = s.getGame('abc')!;
    expect(live).toMatchObject({ version: 4, archived: false, ended_at: null, group_id: 'grp' });
    expect((live.data as { state: { gameId: string } }).state.gameId).toBe('g2');
    expect(s.historyVersions('abc').map((v) => v.v)).toEqual([4]); // the live record starts afresh

    const games = s.listGroupGames('grp');
    expect(games).toHaveLength(2);
    const old = games.find((g) => g.archived)!;
    expect(old).toMatchObject({ archived: true, endedAt: 1_700_000_000_005 });
    expect((old.summary as { game: string }).game).toBe('catan');
    expect(old.id).not.toBe('abc');
    // The archived record is the finished game, intact, with every saved version for replay.
    const archived = s.getGame(old.id)!;
    expect((archived.data as { state: { gameId: string; ended?: unknown } }).state).toMatchObject({ gameId: 'g1' });
    expect(archived.password_hash).toBe('p');
    expect(archived.gm_hash).toBe('g');
    expect(s.historyVersions(old.id).map((v) => v.v)).toEqual([1, 2, 3]);
    expect(s.historyStates(old.id, [3])).toHaveLength(1);
    // And it can never be written to.
    expect(s.saveGame(old.id, archived.version, gameSession('g3', 0))).toEqual({ ok: false, reason: 'ended' });
  });

  it('an unfinished game is replaced in place without archiving anything', () => {
    const { s } = open();
    s.createGame('abc', gameSession('g1', 0), 'p', 'g', 'grp');
    expect(s.saveGame('abc', 1, gameSession('g2', 0))).toEqual({ ok: true, version: 2 });
    expect(s.listGroupGames('grp')).toHaveLength(1);
  });

  it('a stale save cannot archive anything', () => {
    const { s } = open();
    s.createGame('abc', gameSession('g1', 0), 'p', 'g', 'grp');
    s.saveGame('abc', 1, gameSession('g1', 5, true));
    expect(s.saveGame('abc', 1, gameSession('g2', 0))).toEqual({ ok: false, reason: 'conflict' });
    expect(s.listGroupGames('grp')).toHaveLength(1);
  });
});

describe('groups', () => {
  it('creates a group with permanent players, kept even when archived', () => {
    const { s } = open();
    expect(s.createGroup('grp', 'Friday night', 'hash')).toBe(true);
    expect(s.createGroup('grp', 'Other', 'hash')).toBe(false);
    expect(s.getGroup('grp')).toMatchObject({ name: 'Friday night', gm_hash: 'hash' });
    s.addMember('grp', { id: 'm1', name: 'Ann', color: '#d33' });
    s.addMember('grp', { id: 'm2', name: 'Bo', color: '#36c' });
    expect(s.updateMember('grp', 'm2', { name: 'Bob', archived: true })).toBe(true);
    expect(s.updateMember('grp', 'nope', { name: 'X' })).toBe(false);
    expect(s.listMembers('grp')).toEqual([
      { id: 'm1', name: 'Ann', color: '#d33', archived: false },
      { id: 'm2', name: 'Bob', color: '#36c', archived: true },
    ]);
    expect(s.listMembers('other')).toEqual([]);
    expect(s.getGroup('nope')).toBeNull();
  });

  it('lists a group\'s games, finished ones by when they ended', () => {
    const { s } = open();
    s.createGame('one', gameSession('a', 0), 'p', 'g', 'grp');
    s.createGame('two', gameSession('b', 0), 'p', 'g', 'grp');
    s.createGame('solo', gameSession('c', 0), 'p', 'g');
    s.saveGame('one', 1, gameSession('a', 9, true));
    const games = s.listGroupGames('grp');
    expect(games.map((x) => x.id).sort()).toEqual(['one', 'two']);
    expect(games.find((x) => x.id === 'one')!.endedAt).not.toBeNull();
    expect(games.find((x) => x.id === 'two')!.endedAt).toBeNull();
  });

  it('games made without a group have none', () => {
    const { s } = open();
    s.createGame('abc', gameSession('a', 0), 'p', 'g');
    expect(s.getGame('abc')).toMatchObject({ group_id: null, ended_at: null, archived: false });
  });
});

describe('upgrading an existing database', () => {
  it('adds the group and finished-game columns without touching saved games', () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'hexledger-old-')), 'data');
    dirs.push(dir);
    mkdirSync(dir, { recursive: true });
    // The tables exactly as the previous release created them, with a game already in it.
    const old = new DatabaseSync(path.join(dir, 'game-ledger.db'));
    old.exec(`
      CREATE TABLE games (id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT, password_hash TEXT, gm_hash TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE game_history (game_id TEXT NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL, last_entry TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (game_id, version));
    `);
    old.prepare('INSERT INTO games VALUES (?, ?, ?, ?, ?, ?, ?)').run('keep', 7, JSON.stringify(session(3)), 'p', 'g', 1, 2);
    old.close();

    const s = openDb(dir);
    stores.push(s);
    expect(s.getGame('keep')).toMatchObject({ version: 7, data: session(3), group_id: null, ended_at: null, archived: false });
    expect(s.saveGame('keep', 7, session(4))).toEqual({ ok: true, version: 8 });
  });
});
