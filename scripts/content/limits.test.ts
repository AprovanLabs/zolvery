import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { isDay } from '../../packages/kit/src/runtime/check';
import { addDays, platformDay } from '../../packages/kit/src/runtime/day';
import { readSample } from './export';
import { ALLOWED, DATASET_BYTES, datasetBytes, datasetProblem, SAMPLE } from './limits';

it('keeps every game within its content limit', () => {
  const problems = readdirSync('games', { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => datasetProblem(e.name, datasetBytes(join('games', e.name))))
    .filter(Boolean);
  expect(problems).toEqual([]);
});

it('counts data files and inline content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'limits-'));
  try {
    mkdirSync(join(dir, 'data/days'), { recursive: true });
    writeFileSync(join(dir, 'data/days/1.json'), '123');
    writeFileSync(join(dir, 'words.txt'), '12345');
    writeFileSync(join(dir, 'listing.json'), '{}');
    writeFileSync(join(dir, 'game.tsx'), 'code');
    expect(datasetBytes(dir)).toBe(8);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  expect(datasetProblem('some-new-game', DATASET_BYTES)).toBeNull();
  expect(datasetProblem('some-new-game', DATASET_BYTES + 1)).toContain('over its limit');
  for (const [slug, most] of Object.entries(ALLOWED)) {
    expect(datasetProblem(slug, most)).toBeNull();
    expect(datasetProblem(slug, most + 1)).toContain('over its limit');
  }
});

it('keeps public samples small and in the past', () => {
  if (!existsSync('datasets')) return;
  const last = addDays(platformDay(), -SAMPLE.wait - 1);
  let total = 0;
  for (const f of readdirSync('datasets').filter((n) => n.endsWith('.jsonl'))) {
    const file = join('datasets', f);
    const bytes = statSync(file).size;
    total += bytes;
    const days = readSample(file).map((d) => d.day);
    expect(bytes, file).toBeLessThanOrEqual(SAMPLE.bytes);
    expect(days.length, file).toBeLessThanOrEqual(SAMPLE.days);
    expect(new Set(days).size, file).toBe(days.length);
    expect(
      days.filter((d) => !isDay(d) || d > last),
      file,
    ).toEqual([]);
  }
  expect(total).toBeLessThanOrEqual(SAMPLE.totalBytes);
});
