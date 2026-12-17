import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { check } from '../../hooks/guard-write.mjs';

let dir: string;
const home = '/nonexistent-home';
const write = (file: string, cwd = dir) => check({ cwd, tool_input: { file_path: file } }, {}, home) as string | null;

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-guard-')));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('guard-write hook', () => {
  it('stays out of the way in folders that are not Matryoshka projects', () => {
    expect(write('/etc/hosts')).toBeNull();
    expect(write('../elsewhere.txt')).toBeNull();
  });

  describe('in a Matryoshka project', () => {
    beforeEach(() => {
      fs.mkdirSync(path.join(dir, '.matryoshka'));
      fs.writeFileSync(path.join(dir, '.matryoshka', 'state.json'), '{}');
    });

    it('allows writes inside the project, including new nested files', () => {
      expect(write('src/pages/Home.tsx')).toBeNull();
      expect(write(path.join(dir, 'package.json'))).toBeNull();
    });

    it('denies writes outside the project', () => {
      expect(write('../outside.txt')).toMatch(/outside/);
      expect(write('/etc/hosts')).toMatch(/outside/);
      expect(write(`${dir}-sibling/file.txt`)).toMatch(/outside/);
    });

    it('denies writes that escape through a symlink', () => {
      const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-outside-')));
      fs.symlinkSync(outside, path.join(dir, 'link'));
      expect(write('link/file.txt')).toMatch(/outside/);
      fs.rmSync(outside, { recursive: true, force: true });
    });

    it("denies edits to Matryoshka's own state, whatever the letter case", () => {
      expect(write('.matryoshka/state.json')).toMatch(/\.matryoshka/);
      expect(write('.Matryoshka/state.json')).toMatch(/\.matryoshka/);
      expect(write('.matryoshka-notes.md')).toBeNull();
    });

    it('allows project files whose names merely start with two dots', () => {
      expect(write('..env.local')).toBeNull();
    });

    it('denies writes through a dangling symlink that points outside', () => {
      fs.symlinkSync(path.join(os.tmpdir(), 'mx-not-created-yet', 'x.txt'), path.join(dir, 'dangling'));
      expect(write('dangling')).toMatch(/outside/);
    });

    it("leaves Claude Code's own data folder alone", () => {
      const fakeHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-home-')));
      const allow = (file: string) => check({ cwd: dir, tool_input: { file_path: file } }, {}, fakeHome);
      expect(allow(path.join(fakeHome, '.claude', 'projects', 'memory.md'))).toBeNull();
      expect(allow(path.join(fakeHome, 'Documents', 'taxes.txt'))).toMatch(/outside/);
      fs.rmSync(fakeHome, { recursive: true, force: true });
    });

    it('stops guarding once the project is finished', () => {
      fs.writeFileSync(path.join(dir, '.matryoshka', 'state.json'), JSON.stringify({ stage: 'done', finished: true }));
      expect(write('/etc/hosts')).toBeNull();
    });

    it('works as a command from a folder with spaces and non-ASCII characters', () => {
      const pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx plug in 한글-'));
      const script = path.join(pluginDir, 'guard-write.mjs');
      fs.copyFileSync(path.resolve(import.meta.dirname, '../../hooks/guard-write.mjs'), script);
      const run = (file: string) =>
        spawnSync(process.execPath, [script], {
          input: JSON.stringify({ cwd: dir, tool_name: 'Write', tool_input: { file_path: file } }),
          encoding: 'utf8',
        });
      const denied = run('.matryoshka/state.json');
      expect(denied.status).toBe(0);
      expect(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
      expect(run('src/App.tsx')).toMatchObject({ status: 0, stdout: '' });
      fs.rmSync(pluginDir, { recursive: true, force: true });
    });

    it('ignores tool calls without a file path', () => {
      expect(check({ cwd: dir, tool_input: {} }, {})).toBeNull();
    });
  });
});
