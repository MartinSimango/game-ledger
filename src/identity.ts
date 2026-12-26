/**
 * What this device knows about each online game: the passwords it joined with and
 * who the person holding it is. Kept in localStorage, never sent anywhere else.
 */
export interface GameCreds {
  password: string;
  /** Present when this device is (or was) the game master. */
  gmPassword?: string;
  /** Which player this person is; null = just watching; undefined = not chosen yet. */
  playerIndex?: number | null;
  /** Short description for the Resume list, e.g. "5 players · 30 hexes". */
  title?: string;
  lastSeen?: number;
}

const KEY = 'settlers-counter/games';

function readAll(): Record<string, GameCreds> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, GameCreds>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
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

/** An easy-to-say join password, e.g. "sheep-47". */
export function suggestPassword(): string {
  const words = ['sheep', 'brick', 'wheat', 'ore', 'wood', 'harbor', 'robber', 'road', 'city', 'dice'];
  const word = words[Math.floor(Math.random() * words.length)];
  return `${word}-${10 + Math.floor(Math.random() * 90)}`;
}
