import { Hono } from 'hono';
import type { NewBooking } from '../../src/api/contract.ts';
import { db } from '../db.ts';

/** /api/bookings: the bookings, newest first. */
const bookings = new Hono();

const row = (r: Record<string, unknown>) => ({ ...r, items: JSON.parse(String(r.items)) });

bookings.get('/', (c) => c.json(db.prepare('SELECT * FROM bookings ORDER BY id DESC').all().map(row)));

bookings.post('/', async (c) => {
  const input = (await c.req.json()) as Partial<NewBooking>;
  const name = String(input.name ?? '').trim();
  const phone = String(input.phone ?? '').trim();
  const items = Object.fromEntries(Object.entries(input.items ?? {}).filter(([, n]) => Number(n) > 0));
  if (!name || !/^01\d-?\d{3,4}-?\d{4}$/.test(phone)) return c.json({ error: '이름과 전화번호를 확인해 주세요.' }, 400);
  if (Object.keys(items).length === 0) return c.json({ error: '빵을 하나 이상 골라 주세요.' }, 400);
  const made = db.prepare('INSERT INTO bookings (name, phone, day, items) VALUES (?, ?, ?, ?)').run(name, phone, String(input.day ?? ''), JSON.stringify(items));
  return c.json(row(db.prepare('SELECT * FROM bookings WHERE id = ?').get(made.lastInsertRowid) as Record<string, unknown>), 201);
});

bookings.delete('/:id', (c) => {
  const gone = db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(c.req.param('id')));
  return gone.changes ? c.json({ ok: true }) : c.json({ error: '없는 예약입니다.' }, 404);
});

export default bookings;
