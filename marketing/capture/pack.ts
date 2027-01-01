// Compiles the games from recorded AI runs with the repo's own compiler into WORK/games,
// in the layout of dist/games, so the capture harness can open them.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { connectWorker } from '@aprovan/rules-sandbox/host';
import { packGame, stopCompiler } from 'zolvery/compile';
import { BUDGET } from 'repo/apps/server/src/core/config';
import { createRulesQueue } from 'repo/apps/server/src/core/queue';

import { REPO, WORK, json } from '../kit/env.mjs';
import { runs } from '../kit/runs.mjs';

const wasm = createRequire(createRequire(REPO + '/package.json').resolve('@aprovan/rules-sandbox/package.json')).resolve('quickjs-wasi/quickjs.wasm');
const { ticks, memoryBytes } = BUDGET.rules;
const rules = createRulesQueue(() => connectWorker(new Worker(pathToFileURL(REPO + '/dist/worker.mjs'), { workerData: { wasm, ticks, memoryBytes } })), { queue: 8, waitMs: 60_000, timeoutMs: 60_000, idleMs: 60_000 });
const kit = json(REPO + '/dist/kit.json');
const out = WORK + '/games';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const index: any[] = [];
for (const r of Object.values<any>(runs())) {
  try {
    const g: any = await packGame(r.files, kit, rules as any, { data: {} } as any);
    const d = `${out}/${g.version}`;
    mkdirSync(d, { recursive: true });
    writeFileSync(`${d}/rules.js`, g.rules);
    writeFileSync(`${d}/frame.html`, g.frame.html);
    if (r.files['icon.svg']) writeFileSync(`${d}/icon`, r.files['icon.svg']);
    index.push({ slug: r.id, version: g.version, manifest: g.manifest, frame: `/f/${g.version}`, frameHeaders: g.frame.headers, rules: `/g/${g.version}/rules.js` });
    console.log(r.id, g.manifest.name);
  } catch (e: any) { console.error(r.id, 'FAILED', String(e.message).slice(0, 200)); process.exitCode = 1; }
}
writeFileSync(out + '/index.json', JSON.stringify(index));
rules.close();
await stopCompiler();
process.exit();
