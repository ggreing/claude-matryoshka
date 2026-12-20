import type { DatabaseSync } from 'node:sqlite';

/** Sample rows, put in when the tables are empty, so every screen has something to show. */
export function seed(db: DatabaseSync): void {
  const bread = db.prepare('INSERT INTO breads (name, price) VALUES (?, ?)');
  for (const [name, price] of [
    ['소금빵', 3200],
    ['단팥빵', 2800],
    ['통밀 식빵', 6500],
    ['버터 크루아상', 4200],
    ['무화과 캄파뉴', 7800],
  ] as const) {
    bread.run(name, price);
  }
  db.prepare('INSERT INTO bookings (name, phone, day, items) VALUES (?, ?, ?, ?)').run('김하늘', '010-1234-5678', '목 19', JSON.stringify({ 소금빵: 2 }));
}
