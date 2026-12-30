/** Typed calls to the sync server (crates/server/src/routes.rs). All paths are relative so any base URL works. */
import type { Session } from '../engine/actions';
import type { GameState, GameSummary, Member } from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = 6000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
      signal: ctrl.signal,
    });
    const isJson = res.headers.get('content-type')?.includes('application/json');
    const body = isJson ? await res.json() : null;
    if (!res.ok) throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`);
    if (!isJson) throw new ApiError(res.status, 'No sync server here.');
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** Resolves when a sync server is reachable; rejects on GitHub Pages or plain `vite`. */
export const health = () => call<{ ok: true; lanUrls: string[] }>('api/health', undefined, 2500);

export interface NewGame {
  session: Session;
  groupId?: string | null;
  /** Both passwords are left out: anyone who knows the game code can join and look. */
  open?: boolean;
  password?: string;
  gmPassword?: string;
}

export const createGame = ({ session, groupId, open, password, gmPassword }: NewGame) =>
  post<{ id: string; version: number }>('api/games', {
    session,
    ...(groupId ? { groupId } : {}),
    ...(open ? { open: true } : { password, gmPassword }),
  });

export const gameInfo = (id: string) => call<{ exists: boolean; claimed: boolean; open?: boolean }>(`api/games/${encodeURIComponent(id)}`);

export const joinGame = (id: string, password: string) =>
  post<{ version: number; session: Session | null; archived?: boolean }>(`api/games/${encodeURIComponent(id)}/join`, { password });

export const checkGm = (id: string, gmPassword: string) =>
  post<{ ok: true }>(`api/games/${encodeURIComponent(id)}/gm`, { gmPassword });

export const claimGame = (id: string, password: string, gmPassword: string) =>
  post<{ ok: true }>(`api/games/${encodeURIComponent(id)}/claim`, { password, gmPassword });

export function saveGame(id: string, gmPassword: string, body: { baseVersion: number; session: Session; clientId: string }) {
  return call<{ version: number }>(`api/games/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'X-GM-Password': gmPassword },
    body: JSON.stringify(body),
  }, 8000);
}

export function eventsUrl(id: string, password: string) {
  return `api/games/${encodeURIComponent(id)}/events?key=${encodeURIComponent(password)}`;
}

/** Replay: every saved version of the game (needs the join password). */
export const gameHistory = (id: string, password: string) =>
  call<{ versions: { v: number; last: string | null; at: number }[] }>(
    `api/games/${encodeURIComponent(id)}/history?key=${encodeURIComponent(password)}`,
  );

/** Replay: the boards saved at these versions (the server returns at most 60 per call). */
export const historyStates = (id: string, password: string, versions: number[]) =>
  call<{ states: { version: number; state: GameState }[] }>(
    `api/games/${encodeURIComponent(id)}/history?key=${encodeURIComponent(password)}&versions=${versions.join(',')}`,
    undefined,
    10000,
  );

// ── Groups: permanent players and the history of finished games ─────────────

export interface GroupGameInfo {
  id: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  /** When the game ended; null while it is still being played. */
  endedAt: number | null;
  /** A finished game moved out of the table's current slot when the next one started. */
  archived: boolean;
  summary: GameSummary | null;
}

export interface GroupOverview {
  name: string;
  members: Member[];
  games: GroupGameInfo[];
}

const asGm = (gmPassword: string) => ({ 'X-GM-Password': gmPassword });
const groupPath = (id: string) => `api/groups/${encodeURIComponent(id)}`;

/** `gmPassword` null = a group with no password: anyone who knows its code can manage it. */
export const createGroup = (name: string, gmPassword: string | null) =>
  post<{ id: string }>('api/groups', gmPassword === null ? { name, open: true } : { name, gmPassword });

export const groupInfo = (id: string) => call<{ exists: boolean; name?: string; open?: boolean }>(groupPath(id));

export const groupAuth = (id: string, gmPassword: string) => post<{ ok: true; name: string; open?: boolean }>(`${groupPath(id)}/auth`, { gmPassword });

export const groupOverview = (id: string, gmPassword: string) =>
  call<GroupOverview>(`${groupPath(id)}/overview`, { headers: asGm(gmPassword) });

export const addMember = (id: string, gmPassword: string, member: { name: string; color: string }) =>
  call<{ member: Member }>(`${groupPath(id)}/members`, { method: 'POST', headers: asGm(gmPassword), body: JSON.stringify(member) });

export const updateMember = (id: string, gmPassword: string, memberId: string, patch: { name?: string; color?: string; archived?: boolean }) =>
  call<{ member: Member }>(`${groupPath(id)}/members/${encodeURIComponent(memberId)}`, {
    method: 'PATCH', headers: asGm(gmPassword), body: JSON.stringify(patch),
  });
