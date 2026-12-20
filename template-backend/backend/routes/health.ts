import { Hono } from 'hono';

/** GET /api/health: the server is up. */
const health = new Hono();
health.get('/', (c) => c.json({ ok: true }));
export default health;
