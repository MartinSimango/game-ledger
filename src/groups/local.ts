/**
 * Groups for the one-device version (no sync server): their permanent players and finished games,
 * kept in this browser. With a sync server, groups live on the server instead (see crates/server/src/db.rs).
 */
import type { Session } from '../engine/actions';
import { local } from '../store';
import type { GameSummary, Member } from '../types';

/** The id the single built-in group had before groups could be named; kept so its data carries over. */
export const LEGACY_GROUP = 'local';

const GROUPS = 'local-groups';
/** Finished games kept per group, newest first. */
export const MAX_LOCAL_GAMES = 15;

export interface LocalGroup {
  id: string;
  name: string;
}

export interface LocalGame {
  /** The game's own id (state.gameId). */
  id: string;
  summary: GameSummary;
  /** The finished game, without undo history. */
  session: Session;
}

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(local.get(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    local.set(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or unavailable
  }
}

// The built-in group of earlier versions stored its data under these keys.
const membersKey = (gid: string) => (gid === LEGACY_GROUP ? 'local-members' : `local-members/${gid}`);
const gamesKey = (gid: string) => (gid === LEGACY_GROUP ? 'local-games' : `local-games/${gid}`);

const newId = () => `g${(crypto.randomUUID?.() ?? String(Math.random())).replace(/[^a-z0-9]/gi, '').slice(0, 7)}`;

/** Groups saved in this browser. An older device's single group shows up as "My group". */
export function localGroups(): LocalGroup[] {
  const groups = read<LocalGroup[]>(GROUPS, []);
  const legacyUsed = local.get('local-members') !== null || local.get('local-games') !== null;
  if (legacyUsed && !groups.some((g) => g.id === LEGACY_GROUP)) groups.unshift({ id: LEGACY_GROUP, name: 'My group' });
  return groups;
}

export const getLocalGroup = (id: string): LocalGroup | null => localGroups().find((g) => g.id === id) ?? null;

export function createLocalGroup(name: string): LocalGroup | string {
  const clean = name.trim().slice(0, 40);
  if (!clean) return 'Give the group a name.';
  const all = localGroups();
  if (all.some((g) => g.name.toLowerCase() === clean.toLowerCase())) return `There is already a group called ${clean}.`;
  const group = { id: newId(), name: clean };
  write(GROUPS, [...all, group]);
  return group;
}

export const localMembers = (gid: string): Member[] => read<Member[]>(membersKey(gid), []);

export function addLocalMember(gid: string, name: string, color: string): Member | string {
  const clean = name.trim().slice(0, 16);
  if (!clean) return 'Give the player a name.';
  const all = localMembers(gid);
  if (all.some((m) => !m.archived && m.name.toLowerCase() === clean.toLowerCase())) return `There is already a player called ${clean}.`;
  const member: Member = { id: newId(), name: clean, color };
  write(membersKey(gid), [...all, member]);
  return member;
}

export function updateLocalMember(gid: string, id: string, patch: Partial<Pick<Member, 'name' | 'color' | 'archived'>>): Member | string {
  const all = localMembers(gid);
  const i = all.findIndex((m) => m.id === id);
  if (i < 0) return 'Player not found.';
  const name = patch.name === undefined ? all[i].name : patch.name.trim().slice(0, 16);
  if (!name) return 'Give the player a name.';
  all[i] = { ...all[i], ...patch, name };
  write(membersKey(gid), all);
  return all[i];
}

export const localGames = (gid: string): LocalGame[] => read<LocalGame[]>(gamesKey(gid), []);

/** A finished game from any group on this device. */
export function findLocalGame(id: string): { group: string; game: LocalGame } | null {
  for (const g of localGroups()) {
    const game = localGames(g.id).find((x) => x.id === id);
    if (game) return { group: g.id, game };
  }
  return null;
}

/** Keep a finished game (once) in its group's history. */
export function archiveLocalGame(session: Session): boolean {
  const state = session.state;
  const summary = state.ended?.summary;
  const gid = state.groupId;
  if (!state.gameId || !summary || !gid) return false;
  const all = localGames(gid).filter((g) => g.id !== state.gameId);
  const entry: LocalGame = { id: state.gameId, summary, session: { state, history: [], future: [] } };
  // Newest first; drop the oldest if the browser is running out of room.
  let kept = [entry, ...all].slice(0, MAX_LOCAL_GAMES);
  while (!write(gamesKey(gid), kept) && kept.length > 1) kept = kept.slice(0, -1);
  return true;
}
