import type { Session } from './engine/actions';
import { local } from './store';

const KEY = 'v1';

export function loadSession(): Session | null {
  try {
    const raw = local.get(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (parsed?.state?.version !== 1 || !Array.isArray(parsed.history)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const BACKUP_KEY = 'backup';

/** Keep a copy of a game that is about to be replaced by a different one from another device. */
export function saveBackup(session: Session): void {
  try {
    local.set(BACKUP_KEY, JSON.stringify({ savedAt: Date.now(), session }));
  } catch {
    // If storage is full the backup is skipped; the shared game still works.
  }
}

export function loadBackup(): Session | null {
  try {
    const raw = local.get(BACKUP_KEY);
    return raw ? (JSON.parse(raw).session as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (session) local.set(KEY, JSON.stringify(session));
    else local.remove(KEY);
  } catch {
    // Storage full or unavailable (private mode) — the game still works, it just won't persist.
  }
}
