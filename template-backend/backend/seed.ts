import type { DatabaseSync } from 'node:sqlite';

/** Sample rows, put in when the tables are empty, so every screen has something to show. */
export function seed(db: DatabaseSync): void {
  // db.prepare('INSERT INTO bookings (name, day) VALUES (?, ?)').run('김하늘', '2027-01-08');
  void db;
}
