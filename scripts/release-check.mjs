#!/usr/bin/env node
/**
 * What has to hold before a version goes to npm.
 *
 * `npm publish` runs this first (prepublishOnly), on the computer of whoever publishes, where the
 * packages the tests need may not be installed: it uses Node alone. The tests run the same
 * function (server/test/release.test.ts), so a mistake shows before the day of the release.
 *
 *   node scripts/release-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Files the plugin opens when it runs, besides those its manifests and its server name. */
const ALWAYS = [
  '.claude-plugin/plugin.json',
  '.mcp.json',
  'hooks/hooks.json',
  'agents/builder.md',
  'agents/proxy.md',
  'skills/start/SKILL.md',
  'skills/planning/SKILL.md',
  'skills/build/SKILL.md',
  'server/ui/index.html',
  'template/package.json',
  'template-backend/backend/main.ts',
  'template-3d/package.json',
  'template-story/src/story/index.ts',
  'template-game/package.json',
  'template-game/src/play/index.ts',
  'template-game3d/package.json',
  'template-game3d/src/play3d/index.ts',
  'skills/build/design-game3d.md',
  'comfy/sketch.json',
  'comfy/illustrate.json',
  'comfy/texture.json',
  'comfy/shape.json',
];

/** Whether a package's list of files takes this one in. */
export function covers(files, file) {
  return files.some((entry) => {
    const base = entry.replace(/\/$/, '');
    return file === base || file.startsWith(`${base}/`);
  });
}

const numbers = (version) => version.split('.').map(Number);
const ahead = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/** Every file below a file or a folder of the package, as paths with forward slashes. */
function below(root, entry) {
  const start = path.join(root, entry);
  if (!fs.existsSync(start)) return [];
  if (!fs.statSync(start).isDirectory()) return [entry.replace(/\/$/, '')];
  const out = [];
  const walk = (dir, rel) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const next = `${rel}/${item.name}`;
      if (item.isDirectory()) walk(path.join(dir, item.name), next);
      else out.push(next);
    }
  };
  walk(start, entry.replace(/\/$/, ''));
  return out;
}

/** Every problem with the package at `root`, in words for the person who publishes. None: []. */
export function problems(root) {
  const found = [];
  const has = (file) => fs.existsSync(path.join(root, file));
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const json = (file) => {
    try {
      return JSON.parse(read(file));
    } catch (err) {
      found.push(`${file} cannot be read: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  };

  const pkg = json('package.json');
  if (!pkg) return found;
  const version = String(pkg.version);
  const files = Array.isArray(pkg.files) ? pkg.files : [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) found.push(`package.json has the version "${version}", which is not three numbers`);

  // One version, in the four places it is written.
  const plugin = json('.claude-plugin/plugin.json');
  if (plugin && plugin.version !== version) found.push(`.claude-plugin/plugin.json says ${plugin.version}, package.json says ${version}`);
  const lock = json('package-lock.json');
  if (lock) {
    const top = lock.packages?.[''] ?? {};
    for (const [where, name, v] of [
      ['package-lock.json', lock.name, lock.version],
      ['package-lock.json (packages[""])', top.name, top.version],
    ]) {
      if (name !== pkg.name || v !== version) found.push(`${where} says ${name}@${v}, package.json says ${pkg.name}@${version}: run npm install --package-lock-only`);
    }
  }
  // The server says its version when a client connects. The bundle is what the plugin runs.
  const said = (text) => /new McpServer\(\{\s*name:\s*['"]matryoshka['"],\s*version:\s*['"]([^'"]+)['"]/.exec(text)?.[1];
  const source = has('server/src/index.ts') ? read('server/src/index.ts') : null;
  if (source !== null && said(source) !== version) found.push(`server/src/index.ts says ${said(source)}, package.json says ${version}`);
  if (has('server/dist/index.mjs')) {
    const built = said(read('server/dist/index.mjs'));
    if (built !== version) found.push(`server/dist/index.mjs was built as ${built}, package.json says ${version}: run npm run build`);
  }

  // The marketplace entry names a version on npm. It moves to a version once that version is
  // published, so it may be behind the package, but never ahead of it.
  const entry = json('.claude-plugin/marketplace.json')?.plugins?.[0];
  if (entry) {
    if (plugin && entry.name !== plugin.name) found.push(`the marketplace lists "${entry.name}", the plugin is "${plugin.name}"`);
    if (entry.source?.source !== 'npm' || entry.source?.package !== pkg.name) found.push(`the marketplace entry does not point at ${pkg.name} on npm`);
    if (entry.version !== entry.source?.version) found.push(`the marketplace entry says ${entry.version} but installs ${entry.source?.version}`);
    else if (/^\d+\.\d+\.\d+$/.test(String(entry.version)) && ahead(entry.version, version)) {
      found.push(`the marketplace entry is at ${entry.version}, ahead of the package (${version})`);
    }
  }

  // Every file the plugin reads when it runs is there, and in the package.
  const needed = new Set(ALWAYS);
  const named = /\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g;
  for (const file of ['.mcp.json', 'hooks/hooks.json']) {
    if (has(file)) for (const m of read(file).matchAll(named)) needed.add(m[1]);
  }
  // What the bundle looks for beside itself: the workspace, the templates, the runner, the guides.
  if (source !== null) {
    for (const m of source.matchAll(/path\.resolve\(here, '([^']+)'\)/g)) needed.add(path.posix.normalize(`server/dist/${m[1]}`));
  }
  for (const file of needed) {
    if (!has(file)) found.push(`${file} is missing, and the plugin reads it when it runs`);
    else if (!covers(files, file)) found.push(`${file} is not in the "files" of package.json, and the plugin reads it when it runs`);
  }
  for (const item of files) if (!has(item)) found.push(`package.json lists ${item} in "files", and it is not there`);

  // What changed is written down.
  const heading = new RegExp(`^## ${version.replaceAll('.', '\\.')} \\(\\d{4}-\\d{2}-\\d{2}\\)\\r?$`, 'm');
  if (!has('CHANGELOG.md') || !heading.test(read('CHANGELOG.md'))) found.push(`CHANGELOG.md has no "## ${version} (date)" heading`);
  else if (!covers(files, 'CHANGELOG.md')) found.push('CHANGELOG.md is not in the "files" of package.json');

  // The package is the repository, byte for byte: no Windows line endings from a checkout.
  const top = fs.readdirSync(root).filter((name) => /^(README|LICEN[CS]E)/i.test(name));
  const packed = [...new Set(['package.json', ...top, ...files.flatMap((item) => below(root, item))])];
  const crlf = packed.filter((file) => {
    if (!has(file)) return false;
    const bytes = fs.readFileSync(path.join(root, file));
    if (bytes.subarray(0, 8000).includes(0)) return false; // a font, a picture
    return bytes.includes('\r\n');
  });
  if (crlf.length > 0) {
    const some = crlf.slice(0, 3).join(', ') + (crlf.length > 3 ? ', ...' : '');
    found.push(
      `${crlf.length} file${crlf.length === 1 ? ' has' : 's have'} Windows line endings (${some}), so the package would not be the same as the repository: publish from a fresh clone`,
    );
  }
  return found;
}

const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const self = fileURLToPath(import.meta.url);
let called = false;
try {
  called = Boolean(process.argv[1]) && same(fs.realpathSync(process.argv[1]), fs.realpathSync(self));
} catch {
  called = false;
}
if (called) {
  const root = path.resolve(path.dirname(self), '..');
  const found = problems(root);
  if (found.length > 0) {
    console.error(`release check: not ready to publish\n${found.map((line) => `  - ${line}`).join('\n')}`);
    process.exit(1);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  console.log(`release check: ${pkg.name}@${pkg.version} is ready to publish`);
}
