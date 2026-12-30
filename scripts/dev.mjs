// Builds games and the server, then serves the web app with hot reload.
// Restart after changing games or server code.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { run } from './run.mjs';

const { buildAll } = await run('scripts/build.ts');
await buildAll({ web: false });

const port = process.env.PORT ?? '3700';
process.env.API = `http://127.0.0.1:${port}`;
const api = spawn(process.execPath, ['dist/server.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, ZOLVERY_DEV: '1', PORT: port },
});
process.on('exit', () => api.kill());
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit());

const web = await createServer({ root: resolve('apps/web') });
await web.listen();
web.printUrls();
