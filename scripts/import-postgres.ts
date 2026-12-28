/**
 * One-off: copy games (and their replay history) from the old Postgres database into the SQLite file.
 *
 *   npm run import:postgres -- postgres://settlers:settlers@127.0.0.1:5434/settlers
 *
 * Only reads from Postgres. Refuses to write into a database that already has games, so it can't
 * clobber anything. Writes to $GAME_LEDGER_DATA_DIR (default ~/.game-ledger). Stop the server first.
 */
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { openDb } from '../server/db.ts';

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Usage: npm run import:postgres -- <postgres url>');
  process.exit(1);
}

const store = openDb();
const db = new DatabaseSync(store.file);
const existing = (db.prepare('SELECT count(*) AS n FROM games').get() as { n: number }).n;
if (existing > 0) {
  console.error(`${store.file} already has ${existing} game(s). Pick an empty folder with GAME_LEDGER_DATA_DIR.`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query('SET default_transaction_read_only = on');
try {
  const games = (await client.query(
    'SELECT id, version, data, password_hash, gm_hash, created_at, updated_at FROM games',
  )).rows;
  const hasHistory = (await client.query(`SELECT to_regclass('game_history') AS t`)).rows[0].t !== null;
  const history = hasHistory
    ? (await client.query('SELECT game_id, version, state, last_entry, created_at FROM game_history')).rows
    : [];

  const putGame = db.prepare(
    `INSERT INTO games (id, version, data, password_hash, gm_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const putHistory = db.prepare(
    'INSERT INTO game_history (game_id, version, state, last_entry, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  for (const g of games) {
    putGame.run(
      g.id, g.version, g.data === null ? null : JSON.stringify(g.data), g.password_hash, g.gm_hash,
      g.created_at.getTime(), g.updated_at.getTime(),
    );
  }
  for (const h of history) {
    putHistory.run(h.game_id, h.version, JSON.stringify(h.state), h.last_entry, h.created_at.getTime());
  }
  db.exec('COMMIT');
  console.log(`Imported ${games.length} game(s) and ${history.length} saved version(s) into ${store.file}`);
} finally {
  await client.end();
  db.close();
  store.close();
}
