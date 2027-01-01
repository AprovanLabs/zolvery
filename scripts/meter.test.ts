import { expect, it } from 'vitest';
import { createMetered } from './meter';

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
