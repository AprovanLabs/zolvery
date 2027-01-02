// Runs one code generator: makes an instance, drops repeats, and checks it.
// Bundled with each generator into a worker, so it imports little.
import { createHash } from 'node:crypto';
import type { CodeGenerator, CodeProof } from 'zolvery/platform';
import {
  chance,
  type Json,
  type Move,
  type Random,
  type Seed,
  type Strength,
} from 'zolvery/runtime';

/** What a script passes to `fill` in `scripts/puzzles/bank.ts`. */
export interface LineMaker {
  make?(level: Strength, random: Random): string | null;
  /** A seeded generator, in place of `make`. */
  maker?(seed: string, level: Strength): string | null;
  same?(puzzle: string): string;
  group?: unknown;
}

/** A generator with everything it needs to run. */
export interface MakerSource {
  slug: string;
  supply: CodeGenerator;
  lines?: LineMaker | null;
  /** Lines of the bank the game ships. */
  shipped?: readonly string[];
}

/** What the server knows of a generator without loading it. */
export interface MakerInfo {
  span: 'day' | 'week';
  proof: CodeProof;
}

export interface MakerLimits {
  draws: number;
  attempts: number;
  chars: number;
}

export interface MakerAsk {
  day: string;
  seed: Seed;
  recent: Json[];
  builtIn: Json;
}

export interface Made {
  content: Json;
  /** Moves for seat 0 that solve it, when the generator gives them. */
  moves?: Move[];
}

/** One running generator. */
export interface Maker {
  /** Remembers instances that exist, so none repeats. */
  know(list: readonly Json[]): Promise<void>;
  make(ask: MakerAsk): Promise<Made>;
  /** CPU milliseconds used so far. */
  spent(): Promise<number>;
  close(): Promise<void>;
}

const LEVELS: readonly Strength[] = ['easy', 'medium', 'hard'];
const FIELDS = ['level', 'make', 'same', 'check', 'solve', 'proof', 'span', 'bank'];
const isLevel = (l: unknown) => LEVELS.includes(l as Strength);
const draws = (l?: LineMaker | null) =>
  typeof l?.make === 'function' || typeof l?.maker === 'function';

/** Why a generator can't run, or null. */
export function makerProblem({ supply: g, lines }: Omit<MakerSource, 'slug'>): string | null {
  if (!g || typeof g !== 'object') return 'supply must be an object';
  const odd = Object.keys(g).find((k) => !FIELDS.includes(k));
  if (odd) return `supply has no field ${odd}`;
  for (const k of ['make', 'same', 'check', 'solve'] as const)
    if (g[k] !== undefined && typeof g[k] !== 'function') return `${k} must be a function`;
  if (!g.make && !draws(lines))
    return lines?.group
      ? 'group alone makes no single puzzle. Give fill a make or maker, or supply a make'
      : 'Give fill a make or maker, or supply a make';
  const l = g.level;
  if (l !== undefined && !isLevel(l) && !(Array.isArray(l) && l.length === 7 && l.every(isLevel)))
    return 'level is easy, medium, or hard, or seven of them from Monday';
  if (g.proof !== undefined && !['win', 'finish', 'start'].includes(g.proof))
    return 'proof is win, finish, or start';
  if (g.proof === 'start' && !g.check) return "proof 'start' needs a check";
  if (g.span !== undefined && !['day', 'week'].includes(g.span)) return 'span is day or week';
  if (g.bank !== undefined && !Array.isArray(g.bank)) return 'bank is a list';
  return null;
}

export const infoOf = (g: CodeGenerator): MakerInfo => ({
  span: g.span ?? 'day',
  proof: g.proof ?? 'win',
});

/** 0 on Monday to 6 on Sunday. */
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

export const REPEAT = 'It repeats content that already exists';

const digest = (text: string) => createHash('sha256').update(text).digest('base64').slice(0, 16);

/** Runs a generator in this thread. `pace` is called between tries. */
export function createMaker(
  source: MakerSource,
  limits: MakerLimits,
  pace: () => void = () => {},
): Maker {
  const bad = makerProblem(source);
  if (bad) throw new Error(bad);
  const { slug, supply: g, lines } = source;
  const began = process.cpuUsage();
  const known = new Set<string>();
  const lineKey = (p: string) => `l${digest(String(lines?.same ? lines.same(p) : p))}`;
  /** Lines inside an instance made of several. */
  const parts = (c: unknown): string[] =>
    draws(lines) && Array.isArray(c) && c.every((p) => typeof p === 'string') ? c : [];
  const keyOf = (c: unknown): string => {
    if (g.same) return `i${digest(String(g.same(c)))}`;
    return typeof c === 'string' && draws(lines) ? lineKey(c) : `i${digest(JSON.stringify(c))}`;
  };
  const keysOf = (c: unknown) => [keyOf(c), ...parts(c).map(lineKey)];
  const remember = (c: unknown) => {
    try {
      for (const k of keysOf(c)) known.add(k);
    } catch {
      // Content of another shape, such as an old upload, can't be compared.
      known.add(`i${digest(JSON.stringify(c))}`);
    }
  };
  for (const p of source.shipped ?? []) {
    try {
      known.add(lineKey(p));
    } catch {}
  }
  for (const c of g.bank ?? []) remember(c);

  const levelOn = (day: string): Strength =>
    typeof g.level === 'string' ? g.level : (g.level?.[weekday(day)] ?? 'medium');

  return {
    async know(list) {
      for (const c of list) remember(c);
    },
    async make({ day, seed, recent, builtIn }) {
      const random = chance(seed);
      const level = levelOn(day);
      let drawn = 0;
      let taken = new Set<string>();
      const draw = (at: Strength = level): string => {
        if (!lines || !draws(lines)) throw new Error('draw needs a make or maker given to fill');
        if (!isLevel(at)) throw new Error(`No level ${at}`);
        // A seeded maker tries many times on each call.
        const most = lines.maker ? Math.min(limits.draws, 100) : limits.draws;
        for (let i = 0; i < most; i++) {
          pace();
          const p = lines.maker
            ? lines.maker(`${slug}/${seed}/${drawn++}`, at)
            : lines.make!(at, random);
          if (!p) continue;
          const k = lineKey(p);
          if (known.has(k) || taken.has(k)) continue;
          taken.add(k);
          return p;
        }
        throw new Error(`No new ${at} puzzle turned up`);
      };
      let why = 'The generator made nothing';
      for (let i = 0, again = 0; i < limits.draws && again < limits.attempts; i++) {
        pace();
        taken = new Set();
        const made = g.make
          ? await g.make({
              day,
              level,
              seed: i ? `${seed}/${i}` : seed,
              random,
              recent,
              builtIn,
              draw,
            })
          : draw();
        if (made === null || made === undefined) continue;
        const json = JSON.stringify(made);
        if (json.length > limits.chars) throw new Error('The content is too large');
        const content = JSON.parse(json);
        const keys = keysOf(content);
        if (keys.some((k) => known.has(k)) || new Set(keys).size < keys.length) {
          why = REPEAT;
          again++;
          continue;
        }
        await g.check?.(content, recent);
        const moves = g.solve ? await g.solve(content, day) : undefined;
        if (moves !== undefined && !Array.isArray(moves))
          throw new Error('solve must return a list of moves');
        for (const k of keys) known.add(k);
        return { content, ...(moves ? { moves } : {}) };
      }
      throw new Error(why);
    },
    async spent() {
      const u = process.cpuUsage(began);
      return (u.user + u.system) / 1000;
    },
    async close() {},
  };
}
