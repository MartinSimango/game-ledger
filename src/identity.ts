import { local } from './store';
/**
 * What this device knows about each online game: the passwords it joined with and
 * who the person holding it is. Kept in localStorage, never sent anywhere else.
 */
export interface GameCreds {
  password: string;
  /** Present when this device is (or was) the game master. Empty for a game with no password. */
  gmPassword?: string;
  /** This device is the game master of a game that has no passwords. */
  isGm?: boolean;
  /** The game has no passwords: anyone with its code can join. */
  open?: boolean;
  /** Which player this person is; null = just watching; undefined = not chosen yet. */
  playerIndex?: number | null;
  /** Short description for the Resume list, e.g. "Scrabble · 4 players". */
  title?: string;
  /** The group the game belongs to, if any. */
  group?: string;
  lastSeen?: number;
}

const KEY = 'games';

function readAll(): Record<string, GameCreds> {
  try {
    return JSON.parse(local.get(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, GameCreds>) {
  try {
    local.set(KEY, JSON.stringify(all));
  } catch {
    // storage full / unavailable: the game still works for this visit
  }
}

export function getCreds(id: string): GameCreds | null {
  return readAll()[id] ?? null;
}

export function saveCreds(id: string, patch: Partial<GameCreds>): GameCreds {
  const all = readAll();
  const next = { ...(all[id] ?? { password: '' }), ...patch, lastSeen: Date.now() } as GameCreds;
  all[id] = next;
  writeAll(all);
  return next;
}

export function forgetGmPassword(id: string) {
  const all = readAll();
  if (all[id]) {
    delete all[id].gmPassword;
    delete all[id].isGm;
    writeAll(all);
  }
}

export function forgetGame(id: string) {
  const all = readAll();
  delete all[id];
  writeAll(all);
}

/** Games this device has joined or created, most recent first. */
export function knownGames(): { id: string; creds: GameCreds }[] {
  return Object.entries(readAll())
    .map(([id, creds]) => ({ id, creds }))
    .sort((a, b) => (b.creds.lastSeen ?? 0) - (a.creds.lastSeen ?? 0));
}

// ── Groups this device is the game master of ────────────────────────────────

export interface GroupCreds {
  name: string;
  /** Empty for a group with no password. */
  gmPassword: string;
  /** The group has no password: anyone with its code can manage it. */
  open?: boolean;
  lastSeen?: number;
}

const GROUPS_KEY = 'groups';

function readGroups(): Record<string, GroupCreds> {
  try {
    return JSON.parse(local.get(GROUPS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function getGroupCreds(id: string): GroupCreds | null {
  return readGroups()[id] ?? null;
}

export function saveGroupCreds(id: string, creds: { name: string; gmPassword: string; open?: boolean }) {
  const all = readGroups();
  all[id] = { ...creds, lastSeen: Date.now() };
  try {
    local.set(GROUPS_KEY, JSON.stringify(all));
  } catch {
    // storage unavailable: the group still works for this visit
  }
}

export function forgetGroup(id: string) {
  const all = readGroups();
  delete all[id];
  try {
    local.set(GROUPS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

/** Groups this device has created or signed in to, most recent first. */
export function knownGroups(): { id: string; creds: GroupCreds }[] {
  return Object.entries(readGroups())
    .map(([id, creds]) => ({ id, creds }))
    .sort((a, b) => (b.creds.lastSeen ?? 0) - (a.creds.lastSeen ?? 0));
}

/** An easy-to-say join password, e.g. "sheep-47". */
export function suggestPassword(): string {
  const words = ['sheep', 'brick', 'wheat', 'ore', 'wood', 'harbor', 'robber', 'road', 'city', 'dice'];
  const word = words[Math.floor(Math.random() * words.length)];
  return `${word}-${10 + Math.floor(Math.random() * 90)}`;
}
