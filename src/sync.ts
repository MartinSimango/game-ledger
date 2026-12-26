/**
 * Live sync with the local sync server (server/index.ts).
 *
 * - On start, fetch the shared game. If the server has none yet, this device's
 *   saved game is uploaded so the current map is kept.
 * - Every local change is pushed with the version it was based on. If another
 *   device saved first, the server answers 409 and we adopt its game.
 * - Changes from other devices arrive over Server-Sent Events.
 *
 * Without a server (e.g. on GitHub Pages) everything stays local to the device.
 */
import type { Session } from './engine/actions';

export type SyncStatus = 'local' | 'connecting' | 'live';

export interface SyncHandlers {
  /** Another device changed the game (or a save of ours lost a race: `conflict`). */
  onRemote(session: Session | null, info: { conflict: boolean }): void;
  onStatus(status: SyncStatus, clients: number): void;
}

const clientId = crypto.randomUUID?.() ?? String(Math.random()).slice(2);
let enabled = false;
let version = 0;
let handlers: SyncHandlers;

// Pushes are serialised: at most one in flight, and only the newest pending
// session is sent next, so quick bursts of taps collapse into one request.
let inFlight = false;
let pending: { session: Session | null } | null = null;

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 2500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Connect to the sync server if there is one. Resolves with the session this
 * device should show: the shared one, or `local` when offline / seeding.
 */
export async function startSync(local: Session | null, h: SyncHandlers): Promise<Session | null> {
  handlers = h;
  let snapshot: { version: number; session: Session | null };
  try {
    const res = await fetchJson('api/game');
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error('no server');
    snapshot = await res.json();
  } catch {
    handlers.onStatus('local', 1);
    return local;
  }

  enabled = true;
  version = snapshot.version;
  openEvents();

  if (snapshot.session === null && local) {
    pushSession(local); // first device in: its saved map becomes the shared game
    return local;
  }
  return snapshot.session;
}

function openEvents() {
  handlers.onStatus('connecting', 0);
  const es = new EventSource('api/events');
  es.onmessage = (e) => {
    const msg = JSON.parse(e.data) as
      | { type: 'game'; version: number; session: Session | null; origin: string | null }
      | { type: 'clients'; clients: number };
    if (msg.type === 'clients') {
      handlers.onStatus('live', msg.clients);
      return;
    }
    // Our own saves are confirmed by the PUT response; ignore their echo.
    if (msg.origin === clientId || msg.version <= version) return;
    version = msg.version;
    handlers.onRemote(msg.session, { conflict: false });
  };
  es.onopen = () => handlers.onStatus('live', 0);
  es.onerror = () => handlers.onStatus('connecting', 0); // EventSource reconnects by itself
}

export function pushSession(session: Session | null) {
  if (!enabled) return;
  pending = { session };
  if (!inFlight) void flush();
}

async function flush() {
  inFlight = true;
  while (pending) {
    const { session } = pending;
    pending = null;
    try {
      const res = await fetchJson(
        'api/game',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseVersion: version, session, clientId }),
        },
        8000,
      );
      const body = await res.json();
      if (res.ok) {
        version = body.version;
      } else if (res.status === 409) {
        // Someone else saved first: their game wins, our unsent change is dropped.
        version = body.version;
        pending = null;
        handlers.onRemote(body.session, { conflict: true });
      }
    } catch {
      handlers.onStatus('connecting', 0);
      pending ??= { session }; // retry with the newest state once we're back
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  inFlight = false;
}
