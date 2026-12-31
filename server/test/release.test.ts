/**
 * What a release has to agree on. The version is written in four places, the plugin runs the
 * committed bundle and not the source, and the package is a list of folders: a file the plugin
 * reads when it runs but the list leaves out is only missed on someone else's computer.
 *
 * The check itself is scripts/release-check.mjs, which `npm publish` runs. Here it is run on
 * this repository, and on a copy with one thing wrong at a time, to see that it would say so.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/release-check.mjs');
const { problems, covers } = (await import(pathToFileURL(script).href)) as {
  problems: (root: string) => string[];
  covers: (files: string[], file: string) => boolean;
};
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
  files: string[];
  engines: { node: string };
  scripts: Record<string, string>;
};

/** A copy of what the check reads: the package's files, its manifests and the server's source. */
let copy = '';
const beside = ['package.json', 'package-lock.json', 'README.md', 'LICENSE', 'server/src/index.ts', 'scripts/release-check.mjs'];
beforeAll(() => {
  copy = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-release-')));
  for (const entry of [...pkg.files, ...beside]) {
    fs.mkdirSync(path.dirname(path.join(copy, entry)), { recursive: true });
    fs.cpSync(path.join(root, entry), path.join(copy, entry), { recursive: true });
  }
});
afterAll(() => {
  if (copy) fs.rmSync(copy, { recursive: true, force: true });
});

/** Change one file of the copy, look, and put it back. */
function withChange(file: string, change: (text: string) => string | null): string[] {
  const full = path.join(copy, file);
  const before = fs.readFileSync(full);
  const after = change(before.toString('utf8'));
  if (after === null) fs.rmSync(full);
  else fs.writeFileSync(full, after);
  try {
    return problems(copy);
  } finally {
    fs.writeFileSync(full, before);
  }
}
const swap = (from: string | RegExp, to: string) => (text: string) => {
  const next = text.replace(from, to);
  expect(next, `nothing to change: ${from}`).not.toBe(text);
  return next;
};

describe('a release', () => {
  it('is ready: one version everywhere, every file the plugin reads in the package, LF endings', () => {
    expect(problems(root)).toEqual([]);
    expect(problems(copy)).toEqual([]);
  });

  it('keeps tests, the benchmark and the documents out of the package', () => {
    for (const file of ['server/src/index.ts', 'server/test/release.test.ts', 'scripts/release-check.mjs', 'bench/run.mjs', 'docs/PLANNING.md', 'node_modules', 'package-lock.json']) {
      expect(covers(pkg.files, file), file).toBe(false);
    }
    expect(covers(pkg.files, 'server/dist/index.mjs')).toBe(true);
    expect(covers(pkg.files, 'template-3d/src/three/Stage.tsx')).toBe(true);
    expect(covers(pkg.files, 'template-story/src/story/Story.tsx')).toBe(true);
    expect(covers(pkg.files, 'template-story/src/story/fonts/ShantellSans.woff2')).toBe(true);
    expect(covers(pkg.files, 'template-game/src/play/feel.ts')).toBe(true);
    expect(covers(pkg.files, 'templates/x')).toBe(false);
  });

  const said = `name: "matryoshka", version: "${pkg.version}"`;
  const cases: [string, string, (text: string) => string | null, RegExp][] = [
    ['the plugin manifest is a version behind', '.claude-plugin/plugin.json', swap(`"version": "${pkg.version}"`, '"version": "0.0.1"'), /plugin\.json says 0\.0\.1/],
    ['the bundle was not built again', 'server/dist/index.mjs', swap(said, 'name: "matryoshka", version: "0.0.1"'), /index\.mjs was built as 0\.0\.1.*npm run build/],
    ['the source says another version', 'server/src/index.ts', swap(`version: '${pkg.version}'`, "version: '0.0.1'"), /server\/src\/index\.ts says 0\.0\.1/],
    ['the lockfile has an old name', 'package-lock.json', swap(`"name": "${pkg.name}"`, '"name": "matryoshka"'), /package-lock\.json says matryoshka@/],
    ['the marketplace is ahead of the package', '.claude-plugin/marketplace.json', (t) => t.replace(/"version": "[^"]+"/g, '"version": "99.0.0"'), /marketplace entry is at 99\.0\.0, ahead/],
    ['the marketplace says one version and installs another', '.claude-plugin/marketplace.json', swap(/"version": "[^"]+"/, '"version": "0.0.1"'), /says 0\.0\.1 but installs/],
    ['a folder the server copies from is left out of the package', 'package.json', swap('    "template-3d/",\n', ''), /template-3d\/package\.json is not in the "files"/],
    ['the changelog is left out of the package', 'package.json', swap('    "CHANGELOG.md",\n', ''), /CHANGELOG\.md is not in the "files"/],
    ['a guide the server reads is gone', 'skills/build/design-3d.md', () => null, /skills\/build\/design-3d\.md is missing/],
    ['the story kit is left out of the package', 'package.json', swap('    "template-story/",\n', ''), /template-story\/src\/story\/index\.ts is not in the "files"/],
    ['the game kit is left out of the package', 'package.json', swap('    "template-game/",\n', ''), /template-game\/package\.json is not in the "files"/],
    ['the game guide is gone', 'skills/build/design-game.md', () => null, /skills\/build\/design-game\.md is missing/],
    ['the story guide is gone', 'skills/build/design-story.md', () => null, /skills\/build\/design-story\.md is missing/],
    ['a script a hook runs is gone', 'hooks/mx-wake.mjs', () => null, /hooks\/mx-wake\.mjs is missing/],
    ['the changelog does not have this version', 'CHANGELOG.md', swap(`## ${pkg.version} (`, '## 0.0.1 ('), /CHANGELOG\.md has no "## /],
    ['a file was checked out with Windows line endings', 'hooks/mx-hook.mjs', (t) => t.replace(/\n/g, '\r\n'), /1 file has Windows line endings \(hooks\/mx-hook\.mjs\).*fresh clone/],
  ];
  it.each(cases)('says so when %s', (_name, file, change, expected) => {
    const found = withChange(file, change);
    expect(found.join('\n')).toMatch(expected);
    // And the copy is as it was.
    expect(problems(copy)).toEqual([]);
  });

  it('a marketplace entry behind the package is no problem: it moves after the version is on npm', () => {
    expect(withChange('.claude-plugin/marketplace.json', (t) => t.replace(/"version": "[^"]+"/g, '"version": "0.0.1"'))).toEqual([]);
  });

  it('stops npm publish with the reasons, and lets it through when there are none', () => {
    expect(pkg).toHaveProperty('scripts.prepublishOnly', 'node scripts/release-check.mjs');
    const run = (cwd: string) => {
      try {
        return { code: 0, out: execFileSync(process.execPath, [path.join(cwd, 'scripts/release-check.mjs')], { cwd, encoding: 'utf8', stdio: 'pipe' }) };
      } catch (err) {
        const failed = err as { status: number; stderr: string };
        return { code: failed.status, out: failed.stderr };
      }
    };
    expect(run(copy)).toEqual({ code: 0, out: `release check: ${pkg.name}@${pkg.version} is ready to publish\n` });
    const plugin = path.join(copy, '.claude-plugin/plugin.json');
    const before = fs.readFileSync(plugin);
    fs.writeFileSync(plugin, before.toString('utf8').replace(`"version": "${pkg.version}"`, '"version": "0.0.1"'));
    try {
      const stopped = run(copy);
      expect(stopped.code).toBe(1);
      expect(stopped.out).toContain('release check: not ready to publish\n  - .claude-plugin/plugin.json says 0.0.1');
    } finally {
      fs.writeFileSync(plugin, before);
    }
  });
});

/**
 * The tests cannot run on the oldest Node the package allows: the test runner needs a newer one.
 * So the check on GitHub has a job that starts the plugin there (scripts/smoke.mjs). If the
 * package moves to another Node and the job does not, the job says nothing about the package.
 */
describe('the oldest Node the package allows', () => {
  it('is the one the check on GitHub starts the plugin on', () => {
    const oldest = /^>=(\d+\.\d+)$/.exec(pkg.engines.node)?.[1];
    expect(oldest, `"engines.node" is ${pkg.engines.node}: expected a lower bound like >=20.19`).toBeTruthy();
    expect(pkg.scripts.smoke).toBe('node scripts/smoke.mjs');

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/check.yml'), 'utf8').replace(/\r\n/g, '\n');
    // Each job begins with its name at two spaces, under "jobs:".
    const jobs = workflow.slice(workflow.indexOf('\njobs:\n') + 1).split(/\n(?=  [\w-]+:\n)/);
    const starting = jobs.filter((job) => /^ +run: npm run smoke$/m.test(job));
    expect(starting, 'one job of check.yml runs "npm run smoke"').toHaveLength(1);
    const asked = /^ +node-version: (.+)$/m.exec(starting[0] ?? '')?.[1];
    // The first release of that line, exactly: "20.19" alone would be its newest.
    expect(asked).toBe(`${oldest}.0`);
  });
});
