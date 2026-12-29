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
import { randomBytes } from 'node:crypto';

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
  group_id: string | null;
  /** Finished games are read-only for good. */
  ended_at: number | null;
  /** A finished game moved out of its table when a new one started: never reused. */
  archived: boolean;
}

export interface GroupRow {
  id: string;
  name: string;
  gm_hash: string;
}

export interface MemberRow {
  id: string;
  name: string;
  color: string;
  archived: boolean;
}

export interface GroupGameRow {
  id: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  endedAt: number | null;
  archived: boolean;
  summary: unknown;
}

export type SaveResult = { ok: true; version: number } | { ok: false; reason: 'conflict' | 'ended' };

export interface Store {
  /** Absolute path of the database file. */
  file: string;
  getGame(id: string): GameRow | null;
  /** Insert a new game; false if the id is taken. */
  createGame(id: string, session: unknown, passwordHash: string | null, gmHash: string | null, groupId?: string | null): boolean;
  /** Give an unclaimed game its passwords; false if it already has them. */
  claimGame(id: string, passwordHash: string, gmHash: string): boolean;
  /**
   * Compare-and-set: only writes if nobody saved since `baseVersion`. A finished game refuses every
   * change, except a brand-new game (different game id) replacing it in place, which first moves the
   * finished one, with its replay history, to its own archived record.
   */
  saveGame(id: string, baseVersion: number, session: unknown): SaveResult;
  historyVersions(id: string): { v: number; last: string | null; at: number }[];
  historyStates(id: string, versions: number[]): { version: number; state: unknown }[];

  createGroup(id: string, name: string, gmHash: string): boolean;
  getGroup(id: string): GroupRow | null;
  listMembers(groupId: string): MemberRow[];
  addMember(groupId: string, member: { id: string; name: string; color: string }): void;
  updateMember(groupId: string, id: string, patch: { name?: string; color?: string; archived?: boolean }): boolean;
  /** Every game of the group, newest first (in progress ones too). */
  listGroupGames(groupId: string): GroupGameRow[];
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

/** The `ended` record of a saved session, when its game has finished. */
function endedOf(session: unknown): { at: number; summary?: unknown } | null {
  const ended = (session as { state?: { ended?: { at?: number; summary?: unknown } } } | null)?.state?.ended;
  return ended && typeof ended.at === 'number' ? { at: ended.at, summary: ended.summary } : null;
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
    CREATE TABLE IF NOT EXISTS groups (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      gm_hash    TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    -- The permanent players of a group. Past games refer to them, so they are archived, never deleted.
    CREATE TABLE IF NOT EXISTS group_members (
      group_id   TEXT NOT NULL,
      id         TEXT NOT NULL,
      name       TEXT NOT NULL,
      color      TEXT NOT NULL,
      archived   INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, id)
    );
    CREATE TABLE IF NOT EXISTS game_history (
      game_id    TEXT NOT NULL,
      version    INTEGER NOT NULL,
      state      TEXT NOT NULL,
      last_entry TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (game_id, version)
    );
  `);

  // Columns added after the first release.
  const have = new Set((db.prepare('PRAGMA table_info(games)').all() as { name: string }[]).map((c) => c.name));
  for (const [col, ddl] of [
    ['group_id', 'TEXT'],
    ['summary', 'TEXT'],
    ['ended_at', 'INTEGER'],
    ['archived', 'INTEGER NOT NULL DEFAULT 0'],
  ] as const) {
    if (!have.has(col)) db.exec(`ALTER TABLE games ADD COLUMN ${col} ${ddl}`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS games_group ON games (group_id)');

  const q = {
    get: db.prepare('SELECT version, data, password_hash, gm_hash, group_id, ended_at, archived FROM games WHERE id = ?'),
    meta: db.prepare('SELECT version, group_id, ended_at, archived FROM games WHERE id = ?'),
    storedData: db.prepare('SELECT data FROM games WHERE id = ?'),
    taken: db.prepare('SELECT 1 FROM games WHERE id = ?'),
    archiveRow: db.prepare(
      `INSERT INTO games (id, version, data, password_hash, gm_hash, group_id, summary, ended_at, archived, created_at, updated_at)
       SELECT ?, version, data, password_hash, gm_hash, group_id, summary, ended_at, 1, created_at, updated_at FROM games WHERE id = ?`,
    ),
    archiveHistory: db.prepare(
      `INSERT INTO game_history (game_id, version, state, last_entry, created_at)
       SELECT ?, version, state, last_entry, created_at FROM game_history WHERE game_id = ?`,
    ),
    dropHistory: db.prepare('DELETE FROM game_history WHERE game_id = ?'),
    insertGroup: db.prepare('INSERT OR IGNORE INTO groups (id, name, gm_hash, created_at) VALUES (?, ?, ?, ?)'),
    getGroup: db.prepare('SELECT id, name, gm_hash FROM groups WHERE id = ?'),
    members: db.prepare('SELECT id, name, color, archived FROM group_members WHERE group_id = ? ORDER BY created_at, id'),
    insertMember: db.prepare('INSERT INTO group_members (group_id, id, name, color, archived, created_at) VALUES (?, ?, ?, ?, 0, ?)'),
    updateMember: db.prepare('UPDATE group_members SET name = ?, color = ?, archived = ? WHERE group_id = ? AND id = ?'),
    getMember: db.prepare('SELECT id, name, color, archived FROM group_members WHERE group_id = ? AND id = ?'),
    groupGames: db.prepare(
      `SELECT id, version, created_at, updated_at, ended_at, archived, summary FROM games
       WHERE group_id = ? ORDER BY COALESCE(ended_at, updated_at) DESC`,
    ),
    insert: db.prepare(
      `INSERT OR IGNORE INTO games (id, version, data, password_hash, gm_hash, group_id, created_at, updated_at)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?)`,
    ),
    claim: db.prepare(
      `UPDATE games SET password_hash = ?, gm_hash = ?
       WHERE id = ? AND password_hash IS NULL AND gm_hash IS NULL`,
    ),
    save: db.prepare(
      `UPDATE games SET data = ?, version = version + 1, updated_at = ?, summary = ?, ended_at = ?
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
        | { version: number; data: string | null; password_hash: string | null; gm_hash: string | null; group_id: string | null; ended_at: number | null; archived: number }
        | undefined;
      if (!row) return null;
      return { ...row, archived: !!row.archived, data: row.data === null ? null : JSON.parse(row.data) };
    },

    createGame(id, session, passwordHash, gmHash, groupId = null) {
      const now = Date.now();
      const { changes } = q.insert.run(id, JSON.stringify(session), passwordHash, gmHash, groupId, now, now);
      if (Number(changes) === 0) return false;
      recordHistory(id, 1, session);
      return true;
    },

    claimGame(id, passwordHash, gmHash) {
      return Number(q.claim.run(passwordHash, gmHash, id).changes) > 0;
    },

    saveGame(id, baseVersion, session) {
      const ended = endedOf(session);
      db.exec('BEGIN IMMEDIATE');
      try {
        const meta = q.meta.get(id) as { version: number; group_id: string | null; ended_at: number | null; archived: number } | undefined;
        if (!meta || meta.version !== baseVersion) {
          db.exec('ROLLBACK');
          return { ok: false, reason: 'conflict' };
        }
        if (meta.archived) {
          db.exec('ROLLBACK');
          return { ok: false, reason: 'ended' };
        }
        if (meta.ended_at !== null) {
          // Finished for good. Only a different game (the table starting its next one) may take its place.
          const stored = JSON.parse((q.storedData.get(id) as { data: string }).data) as { state?: { gameId?: string } };
          const incoming = (session as { state?: { gameId?: string } } | null)?.state?.gameId;
          if (!incoming || !stored?.state?.gameId || incoming === stored.state.gameId) {
            db.exec('ROLLBACK');
            return { ok: false, reason: 'ended' };
          }
          let archiveId = randomBytes(4).toString('hex');
          while (q.taken.get(archiveId)) archiveId = randomBytes(4).toString('hex');
          q.archiveRow.run(archiveId, id);
          q.archiveHistory.run(archiveId, id);
          q.dropHistory.run(id);
        }
        const row = q.save.get(
          JSON.stringify(session), Date.now(), ended?.summary ? JSON.stringify(ended.summary) : null, ended?.at ?? null, id, baseVersion,
        ) as { version: number } | undefined;
        db.exec('COMMIT');
        if (!row) return { ok: false, reason: 'conflict' };
        recordHistory(id, row.version, session);
        return { ok: true, version: row.version };
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw err;
      }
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

    createGroup(id, name, gmHash) {
      return Number(q.insertGroup.run(id, name, gmHash, Date.now()).changes) > 0;
    },

    getGroup(id) {
      return (q.getGroup.get(id) as GroupRow | undefined) ?? null;
    },

    listMembers(groupId) {
      return (q.members.all(groupId) as { id: string; name: string; color: string; archived: number }[]).map((m) => ({ ...m, archived: !!m.archived }));
    },

    addMember(groupId, member) {
      q.insertMember.run(groupId, member.id, member.name, member.color, Date.now());
    },

    updateMember(groupId, id, patch) {
      const m = q.getMember.get(groupId, id) as { name: string; color: string; archived: number } | undefined;
      if (!m) return false;
      q.updateMember.run(patch.name ?? m.name, patch.color ?? m.color, (patch.archived ?? !!m.archived) ? 1 : 0, groupId, id);
      return true;
    },

    listGroupGames(groupId) {
      return (q.groupGames.all(groupId) as {
        id: string; version: number; created_at: number; updated_at: number; ended_at: number | null; archived: number; summary: string | null;
      }[]).map((r) => ({
        id: r.id, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at, endedAt: r.ended_at,
        archived: !!r.archived, summary: r.summary ? JSON.parse(r.summary) : null,
      }));
    },

    close() {
      db.close();
    },
  };
}
