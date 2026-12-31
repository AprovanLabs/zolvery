// Finds winnable Spider Solitaire deals of four kinds. A solver that sees
// every card proves each deal can be won and records the way, and a player
// who looks only a little ahead grades it. Each line holds a seed and that
// winning line, in groups split by blank lines.
// `pnpm puzzles spider-solitaire` reports, `--yes` writes, `--count N` tries N.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Random } from 'zolvery';
import { chance, deriveSeed } from 'zolvery/runtime';
import {
  advise,
  apply,
  deal,
  KINDS,
  type Kind,
  lay,
  letterFor,
  type Step,
  seeded,
  start,
  won,
} from '../../games/spider-solitaire/rules';
import { solve } from '../../games/spider-solitaire/search';

const RUNS = 6;
/** Deals per kind, and how many of the casual player's runs must win. */
const GROUPS: [Kind, number, number, number][] = [
  ['short1', 240, 5, 6],
  ['short2', 180, 2, 5],
  ['full1', 120, 4, 6],
  ['full2', 80, 1, 6],
];

/** Plays the solution through the game's own rules and writes it down. */
function replay(d: number[], kind: Kind, path: Step[]): string | null {
  const s = start(d, kind);
  let plan = '';
  for (const m of path) {
    const l = letterFor(s, m);
    if (!l) return null;
    plan += l;
    if (m[2]) apply(s, m);
    else deal(s);
  }
  if (!won(s)) throw new Error('The solution fails');
  return plan;
}

/** Whether a player who takes only the plain moves in sight wins. */
function plain(d: number[], kind: Kind): boolean {
  const s = start(d, kind);
  for (let i = 0; i < 400 && !won(s); i++) {
    const m = advise(s);
    if (m) apply(s, m);
    else if (s.stock.length) deal(s);
    else return false;
  }
  return won(s);
}

function make(kind: Kind, lo: number, hi: number, random: Random): string | null {
  const seed = random.int(1000, 9_999_999).toString(36);
  const d = seeded(seed, kind);
  if (KINDS[kind].suits === 1 && !plain(d, kind)) return null;
  const t = lay(d, kind);
  let wins = 0;
  for (let i = 0; i < RUNS; i++) {
    if (solve(t, 2, 1, () => random.next() * 8)) wins++;
    if (wins > hi || wins + RUNS - i - 1 < lo) return null;
  }
  const path = solve(t, 24);
  if (!path || path.length > 300) return null;
  const plan = replay(d, kind, path);
  return plan && `${seed} ${plan}`;
}

const arg = process.argv.indexOf('--count');
const trial = arg < 0 ? 0 : Number(process.argv[arg + 1]);
if (arg >= 0 && !(Number.isInteger(trial) && trial > 0)) throw new Error('--count takes a number');
const groups: string[] = [];
const seen = new Set<string>();
for (const [kind, full, lo, hi] of GROUPS) {
  const count = trial || full;
  const random = chance(await deriveSeed('zolvery-puzzles', 'spider-solitaire', kind));
  const list: string[] = [];
  let tries = 0;
  const began = Date.now();
  while (list.length < count) {
    if (++tries > count * 500) throw new Error(`Too few ${kind} deals`);
    const p = make(kind, lo, hi, random);
    if (!p || seen.has(p.split(' ')[0])) continue;
    seen.add(p.split(' ')[0]);
    list.push(p);
  }
  console.log(`${kind}: ${count} deals in ${tries} tries, ${Date.now() - began} ms`);
  console.log(`  ${list[0]}`);
  groups.push(list.join('\n'));
}
const file = resolve('games', 'spider-solitaire', 'puzzles.txt');
if (!trial && process.argv.includes('--yes')) {
  writeFileSync(file, `${groups.join('\n\n')}\n`);
  console.log(`Wrote ${file}`);
} else console.log(trial ? 'Trial run. Nothing written.' : `Dry run. Add --yes to write ${file}`);
