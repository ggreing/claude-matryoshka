import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findAppBrowser } from './open.js';

type Env = Record<string, string | undefined>;

/** Takes a picture of a web page into `file`. Resolves true when there is one. */
export type Capture = (url: string, file: string) => Promise<boolean>;

/**
 * The browser that takes pictures of the sites a memo gives as references: the one named in
 * MATRYOSHKA_CAPTURE_BROWSER, else Chrome, Edge or Chromium where the workspace looks for them.
 * MATRYOSHKA_CAPTURE=off takes none.
 */
export function captureBrowser(env: Env = process.env, platform: NodeJS.Platform = process.platform): string | null {
  if (env.MATRYOSHKA_CAPTURE === 'off') return null;
  return env.MATRYOSHKA_CAPTURE_BROWSER || findAppBrowser(platform, env);
}

/** The switches for one picture: a fresh profile, no window, the page given time to draw. */
export function captureArgs(url: string, file: string, profile: string, asRoot: boolean): string[] {
  return [
    ...(asRoot ? ['--no-sandbox'] : []),
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profile}`,
    '--window-size=1280,1600',
    '--virtual-time-budget=8000',
    `--screenshot=${file}`,
    url,
  ];
}

/** A Capture that runs `browser` headless, at most `timeoutMs` for one page. */
export function browserCapture(browser: string, timeoutMs = 30_000): Capture {
  return (url, file) =>
    new Promise((resolve) => {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return resolve(false);
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return resolve(false);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.rmSync(file, { force: true });
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-capture-'));
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          fs.rmSync(profile, { recursive: true, force: true });
        } catch {
          /* the browser may still be letting go of it */
        }
        let ok = false;
        try {
          ok = fs.statSync(file).size > 0;
        } catch {
          ok = false;
        }
        resolve(ok);
      };
      const child = spawn(browser, captureArgs(parsed.href, file, profile, process.getuid?.() === 0), { stdio: 'ignore' });
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      child.once('error', finish);
      child.once('exit', finish);
    });
}
