// @vitest-environment node
import { mkdtempSync, rmSync, statSync } from 'node:fs';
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
  it('defaults to ~/.hex-ledger and can be overridden', () => {
    expect(dataDir({})).toBe(path.join(homedir(), '.hex-ledger'));
    expect(dataDir({ HEX_LEDGER_DATA_DIR: '~/games' })).toBe(path.join(homedir(), 'games'));
    expect(dataDir({ HEX_LEDGER_DATA_DIR: '/var/hex' })).toBe('/var/hex');
  });
  it('creates a private folder and file', () => {
    const { dir, s } = open();
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(s.file).mode & 0o777).toBe(0o600);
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
    expect(s.saveGame('abc', 1, session(1))).toBe(2);
    expect(s.saveGame('abc', 1, session(2))).toBeNull(); // stale
    expect(s.getGame('abc')!.data).toEqual(session(1));
    expect(s.saveGame('abc', 2, session(3))).toBe(3);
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
