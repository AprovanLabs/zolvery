// Checks the built server and its rules worker.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { createRulesQueue } from '../apps/server/src/core/queue';
import { spawnWorker } from '../apps/server/src/core/worker';

test('the built rules worker runs a built game', async () => {
  const [game] = JSON.parse(readFileSync('dist/games/index.json', 'utf8'));
  const queue = createRulesQueue(() =>
    spawnWorker(pathToFileURL(resolve('dist/worker.mjs')), resolve('dist/quickjs.wasm')),
  );
  const rules = queue.rules(readFileSync(`dist/games/${game.version}/rules.js`, 'utf8'));
  expect(await rules.call('describe', {})).toEqual(game.manifest);
  await expect(queue.run('() => { for (;;); }', [])).rejects.toMatchObject({ kind: 'budget' });
  queue.close();
});

test('reports health', async ({ request }) => {
  expect(await (await request.get('/health')).json()).toEqual({ ok: true });
});
