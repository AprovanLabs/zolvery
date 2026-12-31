// Fills games/<slug>/puzzles.txt with generated puzzles for `puzzleBank`.
// `pnpm puzzles <slug>` reports what it would write, `--yes` writes it, and
// `--count N` tries N puzzles per level. The same generator writes the same bank.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chance, deriveSeed } from 'zolvery/runtime';
import type { Random, Strength } from '../../packages/kit/src/api';
import { turnBoard } from '../../packages/kit/src/play/sheet';

export interface Maker {
  /** Tries once. Returns a puzzle with exactly one solution, or null. */
  make(level: Strength, random: Random): string | null;
  /** The same text for every turned or mirrored copy of a puzzle. */
  same(puzzle: string): string;
  /** Writes data files of this many puzzles to `data/<level>/<n>.json`. */
  perFile?: number;
}

/** One text for every turned or mirrored copy of a square board written a character per cell. */
export function sameBoard(board: string): string {
  const cells = [...board];
  const n = Math.round(Math.sqrt(cells.length));
  return [0, 1, 2, 3, 4, 5, 6, 7].map((w) => turnBoard(cells, n, n, w).join('')).sort()[0];
}

const COUNTS: [Strength, number][] = [
  ['easy', 200],
  ['medium', 400],
  ['hard', 200],
];

export async function fill(slug: string, maker: Maker) {
  const at = process.argv.indexOf('--count');
  const trial = at < 0 ? 0 : Number(process.argv[at + 1]);
  if (at >= 0 && !(Number.isInteger(trial) && trial > 0)) throw new Error('--count takes a number');
  const write = !trial && process.argv.includes('--yes');
  const seen = new Set<string>();
  const groups: string[] = [];
  const files: [string, string][] = [];
  for (const [level, full] of COUNTS) {
    const count = trial || full;
    const random = chance(await deriveSeed('zolvery-puzzles', slug, level));
    const list: string[] = [];
    let tries = 0;
    const began = Date.now();
    while (list.length < count) {
      if (++tries > count * 2000) throw new Error(`Too few ${level} puzzles`);
      const p = maker.make(level, random);
      if (!p) continue;
      const key = maker.same(p);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(p);
    }
    console.log(`${level}: ${count} puzzles in ${tries} tries, ${Date.now() - began} ms`);
    console.log(`  ${list[0]}`);
    groups.push(list.join('\n'));
    const per = maker.perFile;
    if (per)
      for (let i = 0; i * per < list.length; i++)
        files.push([
          resolve('games', slug, 'data', level, `${i}.json`),
          `${JSON.stringify(list.slice(i * per, (i + 1) * per), null, 2)}\n`,
        ]);
  }
  const file = resolve('games', slug, maker.perFile ? 'data' : 'puzzles.txt');
  if (write && maker.perFile) {
    for (const [level] of COUNTS) {
      rmSync(resolve(file, level), { recursive: true, force: true });
      mkdirSync(resolve(file, level), { recursive: true });
    }
    for (const [f, text] of files) writeFileSync(f, text);
  } else if (write) writeFileSync(file, `${groups.join('\n\n')}\n`);
  console.log(
    write
      ? `Wrote ${file}`
      : trial
        ? 'Trial run. Nothing written.'
        : `Dry run. Add --yes to write ${file}`,
  );
}
