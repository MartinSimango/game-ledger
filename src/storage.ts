import type { Session } from './engine/actions';

const KEY = 'settlers-counter/v1';
/** Where games were saved before the app was renamed from Roll Ledger. */
const LEGACY_KEY = 'roll-ledger/v1';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (parsed?.state?.version !== 1 || !Array.isArray(parsed.history)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const BACKUP_KEY = 'settlers-counter/backup';

/** Keep a copy of a game that is about to be replaced by a different one from another device. */
export function saveBackup(session: Session): void {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ savedAt: Date.now(), session }));
  } catch {
    // If storage is full the backup is skipped; the shared game still works.
  }
}

export function loadBackup(): Session | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    return raw ? (JSON.parse(raw).session as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Storage full or unavailable (private mode) — the game still works, it just won't persist.
  }
}
