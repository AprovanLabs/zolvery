import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { stopCompiler } from 'zolvery/compile';
import { BUDGET } from '../../../apps/server/src/core/config';
import { main } from './cli';

// Built to dist/cli.mjs, beside the files it reads.
const dist = fileURLToPath(new URL('.', import.meta.url));
const once = <T>(make: () => Promise<T>) => {
  let made: Promise<T> | undefined;
  return () => (made ??= make());
};

function secret(prompt: string): Promise<string> {
  const tty = !!process.stdin.isTTY;
  if (tty) process.stdout.write(prompt);
  const mute = new Writable({ write: (_c, _e, done) => done() });
  const rl = createInterface({ input: process.stdin, output: mute, terminal: tty });
  return new Promise((done) => {
    rl.once('line', (line) => {
      done(line);
      rl.close();
    });
    rl.once('close', () => {
      if (tty) process.stdout.write('\n');
      done('');
    });
  });
}

function open(url: string) {
  const cmd = { darwin: 'open', win32: 'explorer', linux: 'xdg-open' }[process.platform as string];
  if (cmd && process.stdout.isTTY)
    spawn(cmd, [url], { stdio: 'ignore', detached: true })
      .on('error', () => {})
      .unref();
}

try {
  process.exitCode = await main(process.argv.slice(2), {
    // `pnpm zolvery` runs from the repository root.
    cwd: (process.env.npm_lifecycle_event === 'zolvery' && process.env.INIT_CWD) || process.cwd(),
    env: process.env,
    tools: {
      dist,
      kit: once(async () => JSON.parse(await readFile(join(dist, 'kit.json'), 'utf8'))),
      // The same limits the server applies when publishing.
      executor: once(async () =>
        createSandbox({
          wasm: await readFile(join(dist, 'quickjs.wasm')),
          limits: { ticks: BUDGET.rules.ticks, memoryBytes: BUDGET.rules.memoryBytes },
        }),
      ),
    },
    out: (l) => console.log(l),
    err: (l) => console.error(l),
    secret,
    open,
    stopped: () =>
      new Promise((done) => {
        process.once('SIGINT', () => done());
        process.once('SIGTERM', () => done());
      }),
  });
} catch (e) {
  console.error((e as Error).message ?? e);
  process.exitCode = 1;
}
await stopCompiler();
