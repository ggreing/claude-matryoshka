// The app's data: one SQLite file in .data/app.db, made from backend/schema.sql.
//
//   import { db } from '../db.ts';
//   db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
//   db.prepare('INSERT INTO bookings (name, day) VALUES (?, ?)').run(name, day);
//
// When schema.sql changes the data starts again from backend/seed.ts: while the app is being
// built the tables change often, and old rows would not fit the new ones.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seed } from './seed.ts';

const dir = path.join(import.meta.dirname, '..', '.data');
const file = path.join(dir, 'app.db');
const schema = fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8');
const version = createHash('sha256').update(schema).digest('hex').slice(0, 16);
const marker = path.join(dir, 'schema.txt');

fs.mkdirSync(dir, { recursive: true });
const had = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : null;
if (had !== version) for (const end of ['', '-wal', '-shm']) fs.rmSync(file + end, { force: true });

export const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
try {
  db.exec(schema);
} catch (err) {
  // The line that failed is in schema.sql, not here: say so.
  throw new Error(`backend/schema.sql: ${err instanceof Error ? err.message : String(err)}`);
}
fs.writeFileSync(marker, version);

// Empty tables get the sample rows of seed.ts.
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
const empty = tables.every((t) => (db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get() as { n: number }).n === 0);
if (tables.length > 0 && empty) {
  db.exec('BEGIN');
  try {
    seed(db);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
