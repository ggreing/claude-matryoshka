#!/usr/bin/env node
// Checks Matryoshka's ComfyUI workflows against the ComfyUI on this computer.
//
//   node scripts/comfy-check.mjs                 does every node, input and model exist? Nothing is drawn.
//   node scripts/comfy-check.mjs --run           also runs each workflow once, times it and keeps what it made
//   node scripts/comfy-check.mjs --run shape     only the named ones (sketch, illustrate, lines, texture, shape)
//   node scripts/comfy-check.mjs --run shape lines --sketch comfy/examples/golem.png --prompt "a stone golem with a lantern for a head"
//                                                with a sketch and words of your own in place of the built-in test sketch
//
// ComfyUI is asked at http://127.0.0.1:8188, or at MATRYOSHKA_COMFY_URL. Nothing is sent anywhere else.
// What a run made is written to comfy-check-out/ in the folder this is started from.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const flowsDir = path.resolve(here, '../comfy');
const args = process.argv.slice(2);
const run = args.includes('--run');
const PURPOSES = ['sketch', 'illustrate', 'lines', 'texture', 'shape'];
const after = (flag) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null; };
const ownSketch = after('--sketch');
const ownWords = after('--prompt');
if (ownSketch && !fs.existsSync(ownSketch)) { console.error(`There is no file ${ownSketch}.`); process.exit(2); }
const only = args.filter((a) => PURPOSES.includes(a));
const purposes = only.length ? only : PURPOSES;
const waitMinutes = Number(process.env.MATRYOSHKA_COMFY_WAIT ?? 15);

let base;
try {
  const url = new URL(process.env.MATRYOSHKA_COMFY_URL?.trim() || 'http://127.0.0.1:8188');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('not http');
  base = url.origin;
} catch {
  console.error('MATRYOSHKA_COMFY_URL is not an http address.');
  process.exit(2);
}

const ask = async (p, init, ms = 15000) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try { return await fetch(base + p, { ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
};
const gb = (bytes) => (typeof bytes === 'number' ? `${(bytes / 2 ** 30).toFixed(1)} GB` : '?');
const lines = [];
const say = (line = '') => { lines.push(line); console.log(line); };

/** A test picture made here: a round figure with two legs in dark line on white, as a sketch would be. */
function testSketch(size = 512) {
  const raw = Buffer.alloc((size * 4 + 1) * size, 255);
  const ink = (x, y) => { const i = y * (size * 4 + 1) + 1 + x * 4; raw[i] = raw[i + 1] = raw[i + 2] = 30; };
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const body = Math.hypot(x - size / 2, y - size * 0.42) / (size * 0.27);
      const leg = (Math.abs(x - size * 0.42) < size * 0.035 || Math.abs(x - size * 0.58) < size * 0.035) && y > size * 0.66 && y < size * 0.86;
      const eye = Math.hypot(x - size * 0.43, y - size * 0.38) < size * 0.025 || Math.hypot(x - size * 0.57, y - size * 0.38) < size * 0.025;
      if ((body > 0.95 && body < 1.05) || leg || eye) ink(x, y);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const MODEL = /^\{model(?::([^}]+))?\}$/;
const infoOf = new Map();
async function info(kind) {
  if (!infoOf.has(kind)) {
    let found = null;
    try { const r = await ask(`/object_info/${encodeURIComponent(kind)}`); if (r.ok) found = (await r.json())[kind] ?? null; } catch { /* not there */ }
    infoOf.set(kind, found);
  }
  return infoOf.get(kind);
}
const offered = (spec, input) => {
  const entry = spec?.input?.required?.[input] ?? spec?.input?.optional?.[input];
  const names = Array.isArray(entry?.[0]) ? entry[0] : entry?.[1]?.options;
  return Array.isArray(names) ? names.filter((n) => typeof n === 'string') : [];
};

/** Does this ComfyUI have every node, input and model the workflow names? Returns the problems and the workflow with its models chosen. */
async function fits(flow) {
  const problems = [];
  const chosen = [];
  const filled = JSON.parse(JSON.stringify(flow));
  for (const [id, node] of Object.entries(filled)) {
    const spec = await info(node.class_type);
    if (!spec) { problems.push(`node ${id}: this ComfyUI has no node "${node.class_type}" (${/^TripoSG|^TrimeshToMESH$/.test(node.class_type) ? 'install the ComfyUI-TripoSG node pack: comfy/README.md says how' : 'it may be older than the workflow: update ComfyUI'})`); continue; }
    const known = new Set([...Object.keys(spec.input?.required ?? {}), ...Object.keys(spec.input?.optional ?? {})]);
    for (const [key, value] of Object.entries(node.inputs ?? {})) {
      if (!known.has(key)) { problems.push(`node ${id} (${node.class_type}): it has no input "${key}" here (its inputs: ${[...known].join(', ')})`); continue; }
      const m = typeof value === 'string' ? MODEL.exec(value) : null;
      if (!m) continue;
      const names = offered(spec, key);
      const words = m[1]?.toLowerCase().split('|');
      const fit = words ? names.filter((n) => words.some((w) => n.toLowerCase().includes(w))) : names;
      const wanted = process.env.MATRYOSHKA_COMFY_MODEL?.trim();
      const model = wanted && fit.includes(wanted) ? wanted : fit[0];
      if (!model) problems.push(words ? `node ${id} (${node.class_type}): no model file whose name contains "${words.join('" or "')}" (there ${names.length ? `are: ${names.slice(0, 8).join(', ')}` : 'are none'})` : `node ${id} (${node.class_type}): no model file at all for "${key}"`);
      else { node.inputs[key] = model; chosen.push(model); }
    }
    for (const key of Object.keys(spec.input?.required ?? {})) if (!(key in (node.inputs ?? {}))) problems.push(`node ${id} (${node.class_type}): the workflow gives nothing for its input "${key}"`);
  }
  return { problems, filled, chosen };
}

async function memory() {
  try { const s = await (await ask('/system_stats')).json(); const d = s.devices?.[0]; return d ? { name: d.name, total: d.vram_total, free: d.vram_free } : null; } catch { return null; }
}

async function runOne(purpose, filled) {
  const started = Date.now();
  let image;
  if (Object.values(filled).some((n) => n.class_type === 'LoadImage')) {
    const form = new FormData();
    form.append('image', new Blob([ownSketch ? fs.readFileSync(ownSketch) : testSketch()], { type: 'image/png' }), ownSketch ? `matryoshka-check-${path.basename(ownSketch)}` : 'matryoshka-check.png');
    form.append('overwrite', 'true');
    const up = await ask('/upload/image', { method: 'POST', body: form }, 60000);
    if (!up.ok) throw new Error(`ComfyUI did not take the test picture (${up.status})`);
    const u = await up.json();
    image = u.subfolder ? `${u.subfolder}/${u.name}` : u.name;
  }
  for (const node of Object.values(filled)) {
    if (node.class_type === 'LoadImage') node.inputs.image = image;
    for (const [key, value] of Object.entries(node.inputs ?? {})) {
      if (typeof value === 'string') node.inputs[key] = value.replaceAll('{prompt}', ownWords ? ownWords : purpose === 'texture' ? 'mossy grey stone wall' : purpose === 'lines' ? 'a round friendly robot with two short legs, orange and teal, flat colours, cartoon illustration' : 'a round friendly robot with two short legs').replaceAll('{negative}', 'photo, text, watermark, blurry');
      else if ((key === 'seed' || key === 'noise_seed') && typeof value === 'number') node.inputs[key] = 12345;
    }
  }
  const queued = await ask('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: filled, client_id: 'matryoshka-check' }) }, 60000);
  if (!queued.ok) throw new Error(`ComfyUI refused the workflow (${queued.status}): ${(await queued.text()).slice(0, 900)}`);
  const { prompt_id: id } = await queued.json();
  const want = purpose === 'shape' ? /\.glb$/i : /\.(png|jpe?g|webp)$/i;
  let least = Infinity;
  let silent = 0;
  let silentSince = 0;
  for (;;) {
    const mem = await memory();
    if (mem && typeof mem.free === 'number') least = Math.min(least, mem.free);
    // While ComfyUI loads a large model or builds a shape it may not answer for a while: that is not a failure.
    let entry;
    try { entry = (await (await ask(`/history/${id}`)).json())[id]; silent = 0; } catch {
      if (silent === 0) silentSince = Date.now();
      silent++;
      if (Date.now() - started > waitMinutes * 60000) throw new Error(`ComfyUI has not answered for ${Math.round((Date.now() - silentSince) / 1000)} s and the ${waitMinutes} minutes are over. If its window closed or shows an error, that is the reason.`);
      await new Promise((done) => setTimeout(done, 3000));
      continue;
    }
    if (entry?.status?.status_str === 'error') {
      const why = (entry.status.messages ?? []).filter((m) => m[0] === 'execution_error').map((m) => `${m[1]?.node_type}: ${m[1]?.exception_message}`).join(' | ');
      throw new Error(`ComfyUI could not run it${why ? `: ${why.slice(0, 900)}` : '. Its own window says why.'}`);
    }
    if (entry?.outputs) {
      const files = Object.values(entry.outputs).flatMap((n) => Object.values(n)).flatMap((l) => (Array.isArray(l) ? l : [])).filter((f) => typeof f?.filename === 'string');
      const found = files.find((f) => want.test(f.filename));
      if (!found) throw new Error(`it ran and saved no ${purpose === 'shape' ? '.glb file' : 'picture'} (it saved: ${files.map((f) => f.filename).join(', ') || 'nothing'})`);
      const view = await ask(`/view?${new URLSearchParams({ filename: found.filename, subfolder: found.subfolder ?? '', type: found.type ?? 'output' })}`, undefined, 120000);
      if (!view.ok) throw new Error(`ComfyUI did not hand over ${found.filename} (${view.status})`);
      const file = Buffer.from(await view.arrayBuffer());
      if (purpose === 'shape' && file.subarray(0, 4).toString('latin1') !== 'glTF') throw new Error('what it saved is not a .glb file');
      const out = path.resolve('comfy-check-out');
      fs.mkdirSync(out, { recursive: true });
      const name = `${purpose}${ownSketch && Object.values(filled).some((n) => n.class_type === 'LoadImage') ? `-${path.basename(ownSketch).replace(/\.[^.]+$/, '')}` : ''}${path.extname(found.filename).toLowerCase()}`;
      fs.writeFileSync(path.join(out, name), file);
      const mem2 = await memory();
      return { seconds: (Date.now() - started) / 1000, file: path.join('comfy-check-out', name), bytes: file.length, used: mem2 && Number.isFinite(least) ? mem2.total - least : null };
    }
    if (Date.now() - started > waitMinutes * 60000) throw new Error(`not done after ${waitMinutes} minutes (set MATRYOSHKA_COMFY_WAIT to wait longer)`);
    await new Promise((done) => setTimeout(done, 1500));
  }
}

say(`Matryoshka ComfyUI check · ${base}`);
let stats;
try {
  const r = await ask('/system_stats', undefined, 4000);
  if (!r.ok) throw new Error(String(r.status));
  stats = await r.json();
} catch {
  say(`ComfyUI did not answer at ${base}. Start it (or set MATRYOSHKA_COMFY_URL) and run this again.`);
  process.exit(1);
}
const device = stats.devices?.[0];
say(`ComfyUI ${stats.system?.comfyui_version ?? '(version not given)'} · ${device ? `${device.name} · graphics memory ${gb(device.vram_total)}, free ${gb(device.vram_free)}` : 'no graphics device reported'}`);
say();

let bad = 0;
for (const purpose of purposes) {
  const file = path.join(flowsDir, `${purpose}.json`);
  let flow;
  try { flow = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { say(`[${purpose}] MISSING  ${file} could not be read`); bad++; continue; }
  const { problems, filled, chosen } = await fits(flow);
  if (problems.length && purpose === 'lines') {
    // Illustrations are drawn over the sketch without it: it is the better way, not a needed one.
    say(`[lines] NOT THERE (optional: illustrations are drawn with illustrate.json until it is)`);
    for (const p of problems) say(`    - ${p}`);
    continue;
  }
  if (problems.length) {
    bad++;
    say(`[${purpose}] NOT READY`);
    for (const p of problems) say(`    - ${p}`);
    continue;
  }
  const models = chosen;
  if (!run) { say(`[${purpose}] ready  · every node and input is there · model: ${models.join(', ') || 'none needed'}`); continue; }
  try {
    const made = await runOne(purpose, filled);
    say(`[${purpose}] RAN  · ${made.seconds.toFixed(1)} s · ${made.file} (${(made.bytes / 1024).toFixed(0)} KB) · model: ${models.join(', ')}${made.used ? ` · graphics memory in use at most about ${gb(made.used)}` : ''}`);
  } catch (err) {
    bad++;
    say(`[${purpose}] FAILED  · ${err instanceof Error ? err.message : String(err)}`);
  }
}
say();
say(bad === 0 ? (run ? 'All of them ran. Look at the files in comfy-check-out/.' : 'All of them are ready. Run again with --run to draw with each once.') : `${bad} of ${purposes.length} need attention. comfy/README.md says which models each needs.`);
fs.mkdirSync(path.resolve('comfy-check-out'), { recursive: true });
fs.writeFileSync(path.resolve('comfy-check-out', 'report.txt'), `${lines.join('\n')}\n`);
console.log('The report is in comfy-check-out/report.txt.');
process.exit(bad === 0 ? 0 : 1);
