/**
 * The only file that knows about SQLite. Node ships `node:sqlite`, so the server needs no
 * database service and no database package: games live in one file on the host computer.
 *
 * Where: `$GAME_LEDGER_DATA_DIR`, else `~/.game-ledger/`. The file holds password hashes, so the
 * folder is created private to the current user. Earlier versions used `~/.hex-ledger/` and
 * `hex-ledger.db` (and `$HEX_LEDGER_DATA_DIR`); those are still understood and moved into place.
 */
import { chmodSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DB_FILE = 'game-ledger.db';
const OLD_DB_FILE = 'hex-ledger.db';
const FOLDER = '.game-ledger';
const OLD_FOLDER = '.hex-ledger';

/** Most boards one history request may ask for. */
export const HISTORY_BATCH = 60;

export function dataDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const set = (env.GAME_LEDGER_DATA_DIR ?? env.HEX_LEDGER_DATA_DIR)?.trim();
  if (!set) return path.join(home, FOLDER);
  if (set === '~') return home;
  if (set.startsWith('~/')) return path.join(home, set.slice(2));
  return path.resolve(set);
}

/**
 * Bring an install from before the rename along: the default folder `~/.hex-ledger` becomes
 * `~/.game-ledger`, and `hex-ledger.db` (with its -wal and -shm files, kept together) becomes
 * `game-ledger.db`. Nothing is copied or deleted, only renamed, and only when the new name is free.
 */
export function migrateOldData(dir: string, home: string = homedir(), log: (msg: string) => void = console.log) {
  const oldFolder = path.join(home, OLD_FOLDER);
  if (dir === path.join(home, FOLDER) && !existsSync(dir) && existsSync(oldFolder)) {
    renameSync(oldFolder, dir);
    log(`Moved ${oldFolder} to ${dir}`);
  }
  const oldDb = path.join(dir, OLD_DB_FILE);
  const newDb = path.join(dir, DB_FILE);
  if (existsSync(oldDb) && !existsSync(newDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(oldDb + suffix)) renameSync(oldDb + suffix, newDb + suffix);
    }
    log(`Renamed ${OLD_DB_FILE} to ${DB_FILE}`);
  }
}

export interface GameRow {
  version: number;
  data: unknown;
  password_hash: string | null;
  gm_hash: string | null;
}

export interface Store {
  /** Absolute path of the database file. */
  file: string;
  getGame(id: string): GameRow | null;
  /** Insert a new game; false if the id is taken. */
  createGame(id: string, session: unknown, passwordHash: string | null, gmHash: string | null): boolean;
  /** Give an unclaimed game its passwords; false if it already has them. */
  claimGame(id: string, passwordHash: string, gmHash: string): boolean;
  /** Compare-and-set: only writes if nobody saved since `baseVersion`. Returns the new version or null. */
  saveGame(id: string, baseVersion: number, session: unknown): number | null;
  historyVersions(id: string): { v: number; last: string | null; at: number }[];
  historyStates(id: string, versions: number[]): { version: number; state: unknown }[];
  close(): void;
}

/** What the replay needs from a saved session: the board without its ledger, plus the last entry id. */
function historyCopy(session: unknown): { state: string; last: string | null } | null {
  const state = (session as { state?: Record<string, unknown> } | null)?.state;
  if (!state || typeof state !== 'object') return null;
  const { ledger, ...rest } = state as { ledger?: { id?: unknown }[] } & Record<string, unknown>;
  const lastId = Array.isArray(ledger) ? ledger[ledger.length - 1]?.id : undefined;
  return { state: JSON.stringify(rest), last: typeof lastId === 'string' ? lastId : null };
}

export function openDb(dir: string = dataDir(), home: string = homedir()): Store {
  migrateOldData(dir, home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, DB_FILE);
  const fresh = !existsSync(file);
  const db = new DatabaseSync(file);
  if (fresh) chmodSync(file, 0o600);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS games (
      id            TEXT PRIMARY KEY,
      version       INTEGER NOT NULL,
      data          TEXT,
      password_hash TEXT,
      gm_hash       TEXT,
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    );
    -- Every save is kept for replay and rewind: the game state without its ledger (the ledger is
    -- append-only, so any earlier point is a prefix of the current one), plus the id of the last
    -- ledger entry at that moment so a ledger entry can be matched to the board as it was.
    CREATE TABLE IF NOT EXISTS game_history (
      game_id    TEXT NOT NULL,
      version    INTEGER NOT NULL,
      state      TEXT NOT NULL,
      last_entry TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (game_id, version)
    );
  `);

  const q = {
    get: db.prepare('SELECT version, data, password_hash, gm_hash FROM games WHERE id = ?'),
    insert: db.prepare(
      `INSERT OR IGNORE INTO games (id, version, data, password_hash, gm_hash, created_at, updated_at)
       VALUES (?, 1, ?, ?, ?, ?, ?)`,
    ),
    claim: db.prepare(
      `UPDATE games SET password_hash = ?, gm_hash = ?
       WHERE id = ? AND password_hash IS NULL AND gm_hash IS NULL`,
    ),
    save: db.prepare(
      `UPDATE games SET data = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ? RETURNING version`,
    ),
    history: db.prepare(
      `INSERT OR IGNORE INTO game_history (game_id, version, state, last_entry, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ),
    versions: db.prepare('SELECT version, last_entry, created_at FROM game_history WHERE game_id = ? ORDER BY version'),
  };

  /** Keep a copy of this version for replay. Never fails the save it belongs to. */
  function recordHistory(id: string, version: number, session: unknown) {
    try {
      const copy = historyCopy(session);
      if (copy) q.history.run(id, version, copy.state, copy.last, Date.now());
    } catch (err) {
      console.error('Could not keep replay history:', (err as Error).message);
    }
  }

  return {
    file,

    getGame(id) {
      const row = q.get.get(id) as
        | { version: number; data: string | null; password_hash: string | null; gm_hash: string | null }
        | undefined;
      if (!row) return null;
      return { ...row, data: row.data === null ? null : JSON.parse(row.data) };
    },

    createGame(id, session, passwordHash, gmHash) {
      const now = Date.now();
      const { changes } = q.insert.run(id, JSON.stringify(session), passwordHash, gmHash, now, now);
      if (Number(changes) === 0) return false;
      recordHistory(id, 1, session);
      return true;
    },

    claimGame(id, passwordHash, gmHash) {
      return Number(q.claim.run(passwordHash, gmHash, id).changes) > 0;
    },

    saveGame(id, baseVersion, session) {
      const row = q.save.get(JSON.stringify(session), Date.now(), id, baseVersion) as { version: number } | undefined;
      if (!row) return null;
      recordHistory(id, row.version, session);
      return row.version;
    },

    historyVersions(id) {
      return (q.versions.all(id) as { version: number; last_entry: string | null; created_at: number }[]).map((r) => ({
        v: r.version,
        last: r.last_entry,
        at: r.created_at,
      }));
    },

    historyStates(id, versions) {
      const wanted = versions.slice(0, HISTORY_BATCH);
      if (!wanted.length) return [];
      const marks = wanted.map(() => '?').join(',');
      const rows = db
        .prepare(`SELECT version, state FROM game_history WHERE game_id = ? AND version IN (${marks}) ORDER BY version`)
        .all(id, ...wanted) as { version: number; state: string }[];
      return rows.map((r) => ({ version: r.version, state: JSON.parse(r.state) }));
    },

    close() {
      db.close();
    },
  };
}
