import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const API_PORT = Number(process.env.API_PORT) || 8787;

/**
 * When the app has a server (backend/main.ts), `npm run dev` runs it too and sends /api to it.
 * Inside the Matryoshka workspace its own runner does this instead, so this stays out of the way.
 */
function backend(): Plugin {
  const has = fs.existsSync('backend/main.ts') && !process.env.MATRYOSHKA_RUNNER;
  let child: ChildProcess | null = null;
  return {
    name: 'app-backend',
    apply: 'serve',
    config: () => (has ? { server: { proxy: { '/api': `http://127.0.0.1:${API_PORT}` }, watch: { ignored: ['**/.data/**'] } } } : {}),
    configureServer(server) {
      if (!has) return;
      child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--watch-path=backend', 'backend/main.ts'], {
        stdio: 'inherit',
        env: { ...process.env, PORT: String(API_PORT) },
      });
      server.httpServer?.once('close', () => child?.kill());
      process.once('exit', () => child?.kill());
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), backend()],
});
