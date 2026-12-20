import { Hono } from 'hono';
import { db } from '../db.ts';

/** /api/breads: what can be booked. */
const breads = new Hono();

breads.get('/', (c) => c.json(db.prepare('SELECT * FROM breads ORDER BY id').all()));

export default breads;
