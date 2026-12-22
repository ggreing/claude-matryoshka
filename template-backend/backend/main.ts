// The app's server. It answers everything under /api.
//
// Each file in backend/routes answers one part of the API: backend/routes/bookings.ts answers
// /api/bookings and everything under it. It exports a Hono app as its default:
//
//   const bookings = new Hono();
//   bookings.get('/', (c) => c.json(db.prepare('SELECT * FROM bookings').all()));
//   export default bookings;
//
// A route file that cannot be read does not stop the others: its part of the API answers 500
// and says why, until the file is fixed.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import './db.ts';

const app = new Hono();
const routes = path.join(import.meta.dirname, 'routes');

/** One line on stderr that whoever runs the server can read: what failed, and where. */
function tell(word: Record<string, unknown>): void {
  process.stderr.write(`${JSON.stringify(word)}\n`);
}

app.onError((err, c) => {
  tell({ mxApiError: { id: c.req.header('x-mx-request') ?? null, method: c.req.method, path: c.req.path, message: err.message, stack: err.stack ?? '' } });
  return c.json({ error: 'Server error.' }, 500);
});
// The header tells the workspace this address is answered by nothing (a route file's own 404 is not marked).
app.notFound((c) => c.json({ error: `${c.req.method} ${c.req.path}: no such API yet.` }, 404, { 'x-mx-missing': '1' }));

for (const name of fs.readdirSync(routes).filter((n) => n.endsWith('.ts')).sort()) {
  const base = `/api/${name.slice(0, -3)}`;
  try {
    const mod = await import(pathToFileURL(path.join(routes, name)).href);
    app.route(base, mod.default);
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    tell({ mxApiLoad: { file: `backend/routes/${name}`, message: e.message, stack: e.stack ?? '' } });
    // Each request to it fails with the same error, so it is seen next to the request too.
    const fail = () => {
      throw e;
    };
    app.all(base, fail);
    app.all(`${base}/*`, fail);
  }
}

serve({ fetch: app.fetch, hostname: '127.0.0.1', port: Number(process.env.PORT) || 8787 }, (info) => {
  console.log(JSON.stringify({ mxApiReady: info.port }));
});
