import { beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '../src/engine/actions';
import { endGame } from '../src/engine/actions';
import { withSummary } from '../src/groups/summary';
import { game } from './helpers';

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

let mod: typeof import('../src/groups/local');

beforeEach(async () => {
  (globalThis as unknown as { localStorage: Storage }).localStorage = fakeStorage();
  (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = fakeStorage();
  mod = await import('../src/groups/local');
});

const finished = (groupId: string | undefined, winner: number | null = 0): Session => {
  const state = withSummary(endGame({ ...game('base', 3), ...(groupId ? { groupId } : {}), started: true }, winner));
  return { state, history: [state], future: [state] };
};

describe('groups saved in this browser', () => {
  it('creates named groups and refuses empty or duplicate names', () => {
    expect(mod.localGroups()).toEqual([]);
    const fam = mod.createLocalGroup('  The Smiths ') as { id: string; name: string };
    expect(fam.name).toBe('The Smiths');
    expect(mod.createLocalGroup('the smiths')).toMatch(/already/);
    expect(mod.createLocalGroup('  ')).toMatch(/name/);
    mod.createLocalGroup('Friday night');
    expect(mod.localGroups().map((g) => g.name)).toEqual(['The Smiths', 'Friday night']);
    expect(mod.getLocalGroup(fam.id)?.name).toBe('The Smiths');
    expect(mod.getLocalGroup('nope')).toBeNull();
  });

  it('keeps each group’s players apart', () => {
    const a = (mod.createLocalGroup('A') as { id: string }).id;
    const b = (mod.createLocalGroup('B') as { id: string }).id;
    mod.addLocalMember(a, 'Ann', '#d33');
    mod.addLocalMember(b, 'Bo', '#36c');
    expect(mod.localMembers(a).map((m) => m.name)).toEqual(['Ann']);
    expect(mod.localMembers(b).map((m) => m.name)).toEqual(['Bo']);
  });

  it('the single group of earlier versions carries over as “My group”, with its players and games', () => {
    localStorage.setItem('game-ledger/local-members', JSON.stringify([{ id: 'm1', name: 'Ann', color: '#d33' }]));
    expect(mod.localGroups()).toEqual([{ id: mod.LEGACY_GROUP, name: 'My group' }]);
    expect(mod.localMembers(mod.LEGACY_GROUP)[0].name).toBe('Ann');
    mod.createLocalGroup('New one');
    expect(mod.localGroups().map((g) => g.name)).toEqual(['My group', 'New one']);
  });
});

describe('permanent players', () => {
  let gid: string;
  beforeEach(() => { gid = (mod.createLocalGroup('G') as { id: string }).id; });

  it('adds, renames and retires players', () => {
    const ann = mod.addLocalMember(gid, '  Ann ', '#d33') as { id: string };
    expect(ann).toMatchObject({ name: 'Ann', color: '#d33' });
    expect(mod.updateLocalMember(gid, ann.id, { name: 'Anna' })).toMatchObject({ name: 'Anna' });
    expect(mod.updateLocalMember(gid, ann.id, { archived: true })).toMatchObject({ archived: true });
    expect(mod.localMembers(gid)[0]).toMatchObject({ name: 'Anna', archived: true });
  });

  it('refuses empty and duplicate names, and unknown players', () => {
    expect(mod.addLocalMember(gid, '   ', '#000')).toMatch(/name/);
    mod.addLocalMember(gid, 'Bo', '#36c');
    expect(mod.addLocalMember(gid, 'bo', '#000')).toMatch(/already/);
    expect(mod.updateLocalMember(gid, 'nope', { name: 'X' })).toMatch(/not found/);
    expect(mod.updateLocalMember(gid, mod.localMembers(gid)[0].id, { name: ' ' })).toMatch(/name/);
  });

  it('a retired player’s name can be used again', () => {
    const bo = mod.addLocalMember(gid, 'Bo', '#36c') as { id: string };
    mod.updateLocalMember(gid, bo.id, { archived: true });
    expect(mod.addLocalMember(gid, 'Bo', '#000')).toMatchObject({ name: 'Bo' });
  });
});

describe('finished games', () => {
  let gid: string;
  beforeEach(() => { gid = (mod.createLocalGroup('G') as { id: string }).id; });

  it('keeps a finished game once, in its own group, without undo history, newest first', () => {
    const a = finished(gid);
    expect(mod.archiveLocalGame(a)).toBe(true);
    expect(mod.archiveLocalGame(a)).toBe(true);
    const b = finished(gid, 1);
    mod.archiveLocalGame(b);
    const games = mod.localGames(gid);
    expect(games).toHaveLength(2);
    expect(games[0].id).toBe(b.state.gameId);
    expect(games[0].session.history).toEqual([]);
    expect(mod.findLocalGame(a.state.gameId!)).toMatchObject({ group: gid });
    expect(mod.findLocalGame('nope')).toBeNull();
  });

  it('ignores unfinished games and games with no group', () => {
    expect(mod.archiveLocalGame({ state: game('base', 2), history: [], future: [] })).toBe(false);
    expect(mod.archiveLocalGame(finished(undefined))).toBe(false);
    expect(mod.localGames(gid)).toEqual([]);
  });

  it('keeps only the most recent games', () => {
    for (let i = 0; i < mod.MAX_LOCAL_GAMES + 3; i++) mod.archiveLocalGame(finished(gid));
    expect(mod.localGames(gid)).toHaveLength(mod.MAX_LOCAL_GAMES);
  });
});
