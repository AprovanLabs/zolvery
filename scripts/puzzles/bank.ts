// Fills games/<slug>/puzzles.txt with generated puzzles for `puzzleBank`, or
// games/<slug>/maps.txt with maps that bots have tried. `pnpm puzzles <slug>`
// reports what it would write, `--yes` writes it, and `--count N` tries N
// puzzles per level. The same generator writes the same bank.
import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { chance, deriveSeed } from 'zolvery/runtime';
import type {
  Game,
  Random,
  Result,
  Settings,
  StartContext,
  Strength,
} from '../../packages/kit/src/api';
import type { PuzzleMaker } from '../../packages/kit/src/play/explore';
import { turnBoard } from '../../packages/kit/src/play/sheet';
import { play } from '../../packages/kit/src/test';

export interface Maker {
  /** Tries once. Returns a puzzle with exactly one solution, or null. */
  make?(level: Strength, random: Random): string | null;
  /**
   * A seeded generator from `puzzleMaker`, in place of `make`. Puzzles are
   * made side by side in several processes, and the bank comes out the same
   * however many there are.
   */
  maker?: PuzzleMaker;
  /** The same text for every turned or mirrored copy of a puzzle. */
  same?(puzzle: string): string;
  /** Makes a whole group at once, in the order days will take them, in place of `make`. */
  group?(level: Strength, count: number, random: Random): string[] | Promise<string[]>;
  /** How many puzzles each level keeps. */
  counts?: Partial<Record<Strength, number>>;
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

function asked() {
  const at = process.argv.indexOf('--count');
  const trial = at < 0 ? 0 : Number(process.argv[at + 1]);
  if (at >= 0 && !(Number.isInteger(trial) && trial > 0)) throw new Error('--count takes a number');
  return { trial, write: !trial && process.argv.includes('--yes') };
}

function report(file: string, write: boolean, trial: number) {
  console.log(
    write
      ? `Wrote ${file}`
      : trial
        ? 'Trial run. Nothing written.'
        : `Dry run. Add --yes to write ${file}`,
  );
}

const BATCH = '--batch';

/** Makes puzzles `from` up to `to` of a level, each from its own seed. */
function batch(slug: string, make: PuzzleMaker, level: Strength, from: number, to: number) {
  const out: (string | null)[] = [];
  for (let i = from; i < to; i++) out.push(make(`${slug}/${i}`, level));
  return out;
}

/** Collects `count` distinct puzzles in seed order, spread over several processes. */
export async function inParallel(
  slug: string,
  make: PuzzleMaker,
  level: Strength,
  count: number,
  fresh: (puzzle: string) => boolean,
  workers = Math.max(1, Math.min(8, availableParallelism())),
): Promise<string[]> {
  const size = Math.max(1, Math.min(20, Math.ceil(count / workers)));
  const run = async (from: number, to: number): Promise<(string | null)[]> => {
    if (workers === 1) return batch(slug, make, level, from, to);
    const args = [process.argv[1], slug, BATCH, level, `${from}`, `${to}`];
    const { stdout } = await promisify(execFile)(process.execPath, args, {
      maxBuffer: 1 << 26,
    });
    return JSON.parse(stdout.trim().split('\n').pop()!);
  };
  const list: string[] = [];
  for (let next = 0; list.length < count; ) {
    if (next > count * 4 + 100) throw new Error(`Too few ${level} puzzles`);
    const jobs: Promise<(string | null)[]>[] = [];
    const want = Math.ceil((count - list.length) / size);
    for (let w = 0; w < Math.min(workers, want); w++, next += size)
      jobs.push(run(next, next + size));
    for (const made of await Promise.all(jobs))
      for (const p of made) if (p && list.length < count && fresh(p)) list.push(p);
  }
  return list;
}

export async function fill(slug: string, maker: Maker) {
  const child = process.argv.indexOf(BATCH);
  if (maker.maker && child >= 0) {
    const [level, from, to] = process.argv.slice(child + 1);
    console.log(`\n${JSON.stringify(batch(slug, maker.maker, level as Strength, +from, +to))}`);
    return;
  }
  const { trial, write } = asked();
  const seen = new Set<string>();
  const groups: string[] = [];
  const files: [string, string][] = [];
  for (const [level, full] of COUNTS) {
    const count = trial || maker.counts?.[level] || full;
    const random = chance(await deriveSeed('zolvery-puzzles', slug, level));
    const list: string[] = [];
    let tries = 0;
    const began = Date.now();
    if (maker.group) list.push(...(await maker.group(level, count, random)));
    if (maker.maker) {
      const fresh = (p: string) => {
        const key = maker.same ? maker.same(p) : p;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      };
      list.push(...(await inParallel(slug, maker.maker, level, count, fresh)));
    }
    while (list.length < count) {
      if (!maker.make || ++tries > count * 2000) throw new Error(`Too few ${level} puzzles`);
      const p = maker.make(level, random);
      if (!p) continue;
      const key = maker.same ? maker.same(p) : p;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(p);
    }
    console.log(
      `${level}: ${count} puzzles${tries ? ` in ${tries} tries` : ''}, ${Date.now() - began} ms`,
    );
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
  report(file, write, trial);
}

/** Plays one game on a map and scores it from 0 to 1. `seed` differs for every game. */
export type Trial = (map: string, seed: string) => number | Promise<number>;

export interface BotTrial<S> {
  /** The game's starting state on `map`. `usual` is what its own `setup` made. */
  setup(map: string, usual: S, ctx: StartContext): S;
  seats?: number | (Strength | null)[];
  settings?: Settings;
  /** How well the bots play. Defaults to `medium`. */
  strength?: Strength;
  /** Scores a finished game from 0 to 1. By default 1 when seat 0 wins alone or the table wins together, and 0.5 for a draw. */
  score?(result: Result, state: S): number;
  /** Most moves before a game counts as stuck. Defaults to 1000. */
  moves?: number;
}

/** A trial in which the game's own bots play to the end. */
export function botTrial<S>(game: Game<S>, o: BotTrial<S>): Trial {
  const score =
    o.score ??
    ((r: Result) => {
      if (r.coop) return r.coop === 'won' ? 1 : 0;
      if (r.winners.length !== 1) return 0.5;
      return r.winners[0] === 0 ? 1 : 0;
    });
  return async (map, seed) => {
    const on: Game<S> = {
      ...game,
      setup: (ctx: StartContext) => o.setup(map, game.setup(ctx), ctx),
    };
    const m = await play(on, { seed, seats: o.seats, settings: o.settings });
    await m.autoplay(o.strength ?? 'medium', o.moves);
    return score(m.result!, m.state);
  };
}

/**
 * Plays `games` trials on a map and returns their mean score, or null as soon
 * as that mean can no longer land within `keep`.
 */
export async function playtest(
  map: string,
  trial: Trial,
  { games = 40, keep = [0, 1] }: { games?: number; keep?: readonly [number, number] } = {},
): Promise<number | null> {
  let sum = 0;
  for (let k = 0; k < games; k++) {
    sum += await trial(map, `trial-${k}`);
    const left = games - k - 1;
    if ((sum + left) / games < keep[0] - 1e-9 || sum / games > keep[1] + 1e-9) return null;
  }
  return sum / games;
}

export interface Vetting {
  /** Names of the groups to fill, such as one per player count. Defaults to one group. */
  groups?: readonly string[];
  /** Maps kept in each group. Defaults to 20. */
  count?: number;
  /** Makes one candidate as a line of text, or null to skip this try. */
  make(group: string, random: Random): string | null;
  /**
   * A seeded generator from `puzzleMaker`, in place of `make`. Puzzles are
   * made side by side in several processes, and the bank comes out the same
   * however many there are.
   */
  maker?: PuzzleMaker;
  /** The same text for every turned or mirrored copy of a map. */
  same?(map: string): string;
  /** How a map is tried, the same for every group or chosen per group. */
  trial: Trial | { [group: string]: Trial };
  /** Games played on each map. Defaults to 40. */
  games?: number;
  /** Lowest and highest mean score to keep, such as `[0.4, 0.6]` for an even duel. */
  keep: readonly [number, number];
}

/** Collects maps whose mean score over many trials falls within `keep`. */
export async function vetted(slug: string, group: string, v: Vetting, count: number) {
  const trial = typeof v.trial === 'function' ? v.trial : v.trial[group];
  if (!trial) throw new Error(`No trial for ${group}`);
  const random = chance(await deriveSeed('zolvery-maps', slug, group));
  const seen = new Set<string>();
  const kept: { map: string; mean: number }[] = [];
  let tried = 0;
  for (let tries = 0; kept.length < count; tries++) {
    if (tries > count * 2000) throw new Error(`Too few ${group} maps`);
    const map = v.make(group, random);
    if (!map) continue;
    if (map.includes('\n')) throw new Error('A map takes one line');
    const key = v.same ? v.same(map) : map;
    if (seen.has(key)) continue;
    seen.add(key);
    tried++;
    const mean = await playtest(map, trial, v);
    if (mean !== null) kept.push({ map, mean });
  }
  return { kept, tried };
}

/**
 * Fills games/<slug>/maps.txt with maps that play well in bot trials, one per
 * line, with a blank line between groups. One group, or three for easy,
 * medium, and hard, reads with `puzzleBank`.
 */
export async function vet(slug: string, v: Vetting) {
  const { trial, write } = asked();
  const count = trial || (v.count ?? 20);
  const out: string[] = [];
  for (const group of v.groups ?? ['all']) {
    const began = Date.now();
    const { kept, tried } = await vetted(slug, group, v, count);
    const mean = kept.reduce((a, k) => a + k.mean, 0) / count;
    console.log(
      `${group}: kept ${count} of ${tried} maps, mean ${mean.toFixed(2)}, ${Date.now() - began} ms`,
    );
    console.log(`  ${kept[0].map}`);
    out.push(kept.map((k) => k.map).join('\n'));
  }
  const file = resolve('games', slug, 'maps.txt');
  if (write) writeFileSync(file, `${out.join('\n\n')}\n`);
  report(file, write, trial);
}
