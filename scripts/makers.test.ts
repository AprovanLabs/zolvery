import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import {
  Crowded,
  openWorker,
  Refused,
  type WorkerLimits,
} from '../apps/server/src/generate/makers';
import { bundleMaker, optsIn } from './makers';

const cache = resolve('node_modules/.cache');
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(join(cache, 'makers-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const at = (f: string) => JSON.stringify(resolve('scripts/puzzles', f));
const ask = (day = '2027-01-04') => ({ day, seed: 'ab'.repeat(32), recent: [], builtIn: null });

async function bundle(source: string) {
  const file = join(dir, `${++n}.ts`);
  writeFileSync(file, source);
  return bundleMaker('none', file);
}
async function open(source: string, limits: Partial<WorkerLimits> = {}) {
  const file = join(dir, `${++n}.mjs`);
  writeFileSync(file, await bundle(source));
  return openWorker(file, { rest: 0, stopBytes: Infinity, ...limits });
}

it('finds scripts that opt in', () => {
  expect(optsIn("import x from 'y';\nexport const supply = {};")).toBe(true);
  expect(optsIn('// export const supply = {}')).toBe(false);
});

it('runs what a script gives fill in a worker', async () => {
  const m = await open(`
    import { fill } from ${at('bank')};
    import { chance } from 'zolvery/runtime';
    export const supply = { span: 'week' };
    let i = 0;
    await fill('none', { make: (level) => level + (i++ ? chance('ab'.repeat(32)).int(5, 9) : chance('cd'.repeat(32)).int(1, 4)) });
  `);
  try {
    expect(m.info).toEqual({ span: 'week', proof: 'win' });
    await m.know([`medium${chance('cd'.repeat(32)).int(1, 4)}`]);
    expect((await m.make(ask())).content).toMatch(/^medium[5-9]$/);
    await expect(m.make(ask())).rejects.toBeInstanceOf(Refused);
  } finally {
    await m.close();
  }
});

it('keeps secrets and the file system from generators', async () => {
  process.env.MAKER_SECRET = 'hidden';
  const m = await open(`export const supply = { make: () => process.env.MAKER_SECRET ?? 'none' };`);
  delete process.env.MAKER_SECRET;
  expect((await m.make(ask())).content).toBe('none');
  await m.close();
  await expect(
    bundle(
      `import { readFileSync } from 'node:fs'; export const supply = { make: () => readFileSync('x') };`,
    ),
  ).rejects.toThrow(/offline/);
});

it('stops a generator that runs too long or crowds the server', async () => {
  const spin = `export const supply = { make: () => { for (;;) {} } };`;
  const slow = await open(spin, { cpuMs: 200 });
  await expect(slow.make(ask())).rejects.toThrow(/longer than/);
  await slow.close();
  await expect(
    open(`for (;;) {} export const supply = { make: () => 'x' };`, { stopBytes: 1 }),
  ).rejects.toBeInstanceOf(Crowded);
});
