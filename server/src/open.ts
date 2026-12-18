import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

type Env = Record<string, string | undefined>;

/**
 * Where a browser that can open a page as its own window (no tabs, no address bar) may be
 * found: Chrome, then Edge, then Chromium. Both come with an "--app" switch for this.
 */
export function appBrowserCandidates(platform: NodeJS.Platform, env: Env): string[] {
  if (platform === 'darwin') {
    const apps = ['/Applications', ...(env.HOME ? [path.posix.join(env.HOME, 'Applications')] : [])];
    return ['Google Chrome', 'Microsoft Edge', 'Chromium'].flatMap((name) => apps.map((dir) => `${dir}/${name}.app/Contents/MacOS/${name}`));
  }
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter((dir): dir is string => Boolean(dir));
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap((tail) => roots.map((dir) => path.win32.join(dir, tail)));
  }
  const dirs = (env.PATH ?? '').split(':').filter(Boolean);
  return ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'chromium', 'chromium-browser'].flatMap((name) => dirs.map((dir) => path.posix.join(dir, name)));
}

export function findAppBrowser(platform: NodeJS.Platform, env: Env, exists: (file: string) => boolean = fs.existsSync): string | null {
  return appBrowserCandidates(platform, env).find((file) => exists(file)) ?? null;
}

/** How to open an address in the default browser, as a tab. */
export function tabCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
  if (platform === 'darwin') return ['open', [url]];
  if (platform === 'win32') return ['cmd', ['/c', 'start', '', url]];
  return ['xdg-open', [url]];
}

/** "app": its own window when Chrome or Edge is there, otherwise a tab. "tab": always a tab. "none": the user opens it. */
export function openMode(env: Env): 'app' | 'tab' | 'none' {
  if (env.MATRYOSHKA_NO_OPEN === '1' || env.MATRYOSHKA_OPEN === 'none') return 'none';
  return env.MATRYOSHKA_OPEN === 'tab' ? 'tab' : 'app';
}

/** Open the workspace for the user. Best effort: when nothing works, the address is printed for them to open. */
export function openWorkspace(url: string, env: Env = process.env, platform: NodeJS.Platform = process.platform): void {
  const mode = openMode(env);
  if (mode === 'none') return;
  const giveUp = (): void => console.error(`[matryoshka] Could not open a browser. Open this address yourself: ${url}`);
  const launch = (command: string, args: string[], failed: () => void): void => {
    try {
      const child = spawn(command, args, { stdio: 'ignore', detached: true });
      child.once('error', failed);
      child.unref();
    } catch {
      failed();
    }
  };
  const asTab = (): void => {
    const [command, args] = tabCommand(platform, url);
    launch(command, args, giveUp);
  };
  const browser = mode === 'app' ? findAppBrowser(platform, env) : null;
  if (browser) launch(browser, [`--app=${url}`, '--window-size=1440,900'], asTab);
  else asTab();
}
