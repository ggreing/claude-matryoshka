import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/**
 * A stand-in that speaks as ComfyUI does, for tests: it knows the nodes of Matryoshka's own
 * workflows, takes an upload, queues a workflow and "saves" a picture or a shape after a few
 * polls. It draws nothing.
 */
export interface FakeComfy {
  address: string;
  seen: string[];
  queued: Record<string, { class_type: string; inputs: Record<string, unknown> }>[];
  close: () => Promise<void>;
}

/** The smallest .glb there is: a header and an empty scene. */
export function tinyGlb(): Buffer {
  let json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 }));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'latin1'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + json.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16, 'latin1');
  return Buffer.concat([head, json]);
}

export async function fakeComfy(o: { picture: Buffer; flowsDir: string; without?: string[]; models?: Record<string, string[]>; pollsBeforeDone?: number }): Promise<FakeComfy> {
  // What each kind of node takes: every input Matryoshka's workflows give it.
  const kinds: Record<string, Set<string>> = {};
  for (const file of fs.readdirSync(o.flowsDir).filter((f) => f.endsWith('.json'))) {
    const flow = JSON.parse(fs.readFileSync(path.join(o.flowsDir, file), 'utf8')) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    for (const node of Object.values(flow)) for (const key of Object.keys(node.inputs)) (kinds[node.class_type] ??= new Set()).add(key);
  }
  const models: Record<string, string[]> = { CheckpointLoaderSimple: ['toon.safetensors', 'other.safetensors'], ImageOnlyCheckpointLoader: ['svd.safetensors', 'hunyuan3d-dit-v2-mini.safetensors'], ...o.models };
  const seen: string[] = [];
  const queued: FakeComfy['queued'] = [];
  const polls: Record<string, number> = {};
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    seen.push(`${req.method} ${url.pathname}`);
    const json = (v: unknown, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
    const body: Buffer[] = [];
    req.on('data', (c) => body.push(c)).on('end', () => {
      if (url.pathname === '/system_stats') return json({ system: { comfyui_version: '0.0-stand-in' }, devices: [{ name: 'stand-in card', vram_total: 8 * 2 ** 30, vram_free: 6 * 2 ** 30 }] });
      if (url.pathname.startsWith('/object_info/')) {
        const kind = decodeURIComponent(url.pathname.slice(13));
        if (!kinds[kind] || o.without?.includes(kind)) return json({});
        const required: Record<string, unknown[]> = {};
        for (const key of kinds[kind]) required[key] = key === 'ckpt_name' || key === 'control_net_name' ? [models[kind] ?? []] : ['ANY'];
        return json({ [kind]: { input: { required } } });
      }
      if (url.pathname === '/upload/image') return json({ name: 'up.png', subfolder: '', type: 'input' });
      if (url.pathname === '/prompt') {
        const prompt = (JSON.parse(Buffer.concat(body).toString()) as { prompt: FakeComfy['queued'][number] }).prompt;
        const unknown = Object.values(prompt).find((n) => !kinds[n.class_type]);
        if (unknown) return json({ error: { message: `no node ${unknown.class_type}` } }, 400);
        queued.push(prompt);
        return json({ prompt_id: `p${queued.length}` });
      }
      if (url.pathname.startsWith('/history/')) {
        const id = url.pathname.slice(9);
        const flow = queued[Number(id.slice(1)) - 1];
        if (!flow) return json({});
        polls[id] = (polls[id] ?? 0) + 1;
        if (polls[id]! <= (o.pollsBeforeDone ?? 1)) return json({});
        const shape = Object.values(flow).some((n) => n.class_type === 'SaveGLB');
        return json({ [id]: { status: { status_str: 'success' }, outputs: shape ? { '10': { '3d': [{ filename: `${id}.glb`, subfolder: 'mesh', type: 'output' }] } } : { '8': { images: [{ filename: `${id}.png`, subfolder: '', type: 'output' }] } } } });
      }
      if (url.pathname === '/view') {
        const glb = /\.glb$/.test(url.searchParams.get('filename') ?? '');
        res.setHeader('content-type', glb ? 'model/gltf-binary' : 'image/png');
        return res.end(glb ? tinyGlb() : o.picture);
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { address: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, queued, close: () => new Promise((done) => server.close(() => done())) };
}
