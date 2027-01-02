// Generates yards for Odd Haul, each mixing a few tricks its solution needs.
// Batches run side by side, and the bank is ordered so that consecutive days
// share no tricks.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Strength } from 'zolvery';
import { chance, deriveSeed } from 'zolvery/runtime';
import { fill } from './bank';
import { batch, rotate, tricksOf } from './odd-haul/batch';

const BATCHES: Record<Strength, number[]> = {
  easy: [160],
  medium: [210, 210, 60],
  hard: [60, 70],
};
const COUNTS = { easy: 150, medium: 400, hard: 120 };

const seed = (level: string, n: number) =>
  deriveSeed('zolvery-puzzles', 'odd-haul', `${level}-${n}`);

const at = process.argv.indexOf('--batch');
if (at >= 0) {
  const [level, count, n] = process.argv.slice(at + 1);
  console.log(batch(level as Strength, +count, chance(await seed(level, +n))).join('\n'));
} else {
  const one = async (level: Strength, count: number, n: number) => {
    const args = [process.argv[1], 'odd-haul', '--batch', level, String(count), String(n)];
    const { stdout } = await promisify(execFile)(process.execPath, args, { maxBuffer: 1 << 24 });
    return stdout.trim().split('\n');
  };
  const full = !process.argv.includes('--count');
  const started = new Map<Strength, Promise<string[][]>>();
  if (full)
    for (const level of Object.keys(BATCHES) as Strength[])
      started.set(level, Promise.all(BATCHES[level].map((c, i) => one(level, c, i + 1))));

  await fill('odd-haul', {
    counts: COUNTS,
    async group(level, count, random) {
      const made = started.get(level);
      if (!made) return rotate(batch(level, count, random), random);
      const seen = new Set<string>();
      const kept = (await made).flat().filter((line) => {
        const key = level === 'easy' ? line : tricksOf(line).join();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return rotate(kept.slice(0, count), random);
    },
  });
}
