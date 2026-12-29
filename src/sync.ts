/**
 * Live sync for one online game.
 *
 * - `connectGame` joins with the password and opens the live update stream.
 * - Only the game master saves (`pushSession`), with the version each save was based
 *   on. If another GM device saved first, the server answers 409 and we adopt its game.
 * - Players are read-only: they just receive updates.
 */
import type { Session } from './engine/actions';
import { ApiError, eventsUrl, joinGame, saveGame } from './net/api';

export type SyncStatus = 'local' | 'connecting' | 'live';

export interface SyncHandlers {
  /** The game changed on another device (or a save of ours lost a race: `conflict`). */
  onRemote(session: Session | null, info: { conflict: boolean }): void;
  onStatus(status: SyncStatus, clients: number): void;
  /** A save was refused because the GM password no longer works. */
  onNotGm(message: string): void;
}

interface Conn {
  gameId: string;
  password: string;
  gmPassword?: string;
}

const clientId = crypto.randomUUID?.() ?? String(Math.random()).slice(2);
let conn: Conn | null = null;
let version = 0;
let handlers: SyncHandlers;
let events: EventSource | null = null;

let inFlight = false;
let pending: Session | null = null;

/** Join the game and start receiving updates. Throws ApiError (401 wrong password, 404 no game…). */
export async function connectGame(c: Conn, h: SyncHandlers): Promise<{ session: Session | null; archived: boolean }> {
  handlers = h;
  const snapshot = await joinGame(c.gameId, c.password);
  conn = c;
  version = snapshot.version;
  openEvents();
  return { session: snapshot.session, archived: !!snapshot.archived };
}

export function setGmPassword(gmPassword: string | undefined) {
  if (conn) conn.gmPassword = gmPassword;
}

function openEvents() {
  if (!conn) return;
  events?.close();
  handlers.onStatus('connecting', 0);
  const es = new EventSource(eventsUrl(conn.gameId, conn.password));
  events = es;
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

/** Save the game (game master only). Bursts of changes collapse into one request. */
export function pushSession(session: Session | null) {
  if (conn?.gmPassword === undefined || !session) return;
  pending = session;
  if (!inFlight) void flush();
}

async function flush() {
  inFlight = true;
  while (pending && conn?.gmPassword !== undefined) {
    const session = pending;
    pending = null;
    try {
      const res = await saveGame(conn.gameId, conn.gmPassword, { baseVersion: version, session, clientId });
      version = res.version;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Another GM device saved first: its game wins, our unsent change is dropped.
        try {
          const latest = await joinGame(conn.gameId, conn.password);
          version = latest.version;
          pending = null;
          handlers.onRemote(latest.session, { conflict: true });
        } catch {
          // fall through to retry
        }
      } else if (err instanceof ApiError && err.status === 403) {
        pending = null;
        handlers.onNotGm(err.message);
      } else {
        handlers.onStatus('connecting', 0);
        pending ??= session; // retry with the newest state once we're back
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  inFlight = false;
}
