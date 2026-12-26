/** Typed calls to the sync server (server/index.ts). All paths are relative so any base URL works. */
import type { Session } from '../engine/actions';
import type { GameState } from '../types';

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

export const createGame = (password: string, gmPassword: string, session: Session) =>
  post<{ id: string; version: number }>('api/games', { password, gmPassword, session });

export const gameInfo = (id: string) => call<{ exists: boolean; claimed: boolean }>(`api/games/${encodeURIComponent(id)}`);

export const joinGame = (id: string, password: string) =>
  post<{ version: number; session: Session | null }>(`api/games/${encodeURIComponent(id)}/join`, { password });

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
