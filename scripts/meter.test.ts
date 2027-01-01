import { createBytecodeCache } from '@aprovan/rules-sandbox';
import { expect, it } from 'vitest';
import { createMetered, type MeteredSandbox } from './meter';

it('counts the same fuel for the same work', async () => {
  const box = await createMetered();
  const cost = async (n: number) => {
    const before = box.slices();
    await box.run('(n) => { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }', [n]);
    return box.slices() - before;
  };
  const small = await cost(10);
  const large = await cost(400_000);
  expect(small).toBe(1);
  expect(large).toBeGreaterThan(small + 1);
  expect(await cost(400_000)).toBe(large);
});

it('counts the same fuel whether or not a program was cached', async () => {
  // Parsing this takes more than one slice.
  const heavy = `() => { var a = 0; ${'a = a + 1; '.repeat(12_000)} return a; }`;
  const cost = async (box: MeteredSandbox) => {
    const before = box.slices();
    await box.run(heavy, []);
    return box.slices() - before;
  };
  const plain = await cost(await createMetered());
  expect(plain).toBeGreaterThan(1);
  const bytecodeCache = createBytecodeCache({ maxBytes: 8 * 1024 * 1024 });
  const box = await createMetered({ bytecodeCache });
  expect(await cost(box)).toBe(plain);
  expect(await cost(box)).toBe(plain);
  expect(bytecodeCache.stats().hits).toBe(1);
  bytecodeCache.clear();
  expect(await cost(box)).toBe(plain);
});
