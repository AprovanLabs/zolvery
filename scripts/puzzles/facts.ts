// Tends the shared fact bank and drafts batches of puzzles from it.
// See scripts/puzzles/facts/README.md.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Random } from '../../packages/kit/src/api';
import { batchProblem, type SupplyBatch } from '../../packages/kit/src/platform/supply';
import { chance } from '../../packages/kit/src/runtime/chance';
import { deriveSeed, newSeed } from '../../packages/kit/src/runtime/seed';
import {
  batchText,
  contentFolder,
  delivered,
  keepSeed,
  readSeed,
  takenIds,
} from '../content/folder';
import { adapted, readBank } from './facts/adapters';
import {
  collections,
  type Fact,
  readCollection,
  today,
  usable,
  withDecisions,
  writeCollection,
} from './facts/bank';
import { itemOf } from './facts/check-events';
import type { Draft } from './facts/draft';
import { estimates } from './facts/estimates';
import { placeDrafts } from './facts/places';
import { wordDrafts } from './facts/words';
import { repeats, yearDrafts } from './facts/years';
import { seeded, WRITE } from './trivia/wiki';

interface Game {
  per: number;
  from: string[];
  draft: (facts: Fact[], random: Random, most: number) => Draft[];
}
const GAMES: Record<string, Game> = {
  'name-the-year': { per: 5, from: ['events'], draft: yearDrafts },
  'rough-guess': { per: 5, from: ['measures', 'countries'], draft: estimates },
  'mark-the-map': { per: 5, from: ['places'], draft: placeDrafts },
  'close-in-meaning': { per: 1, from: ['words'], draft: wordDrafts },
};

const GATHER: Record<string, (day: string) => Promise<Fact[]>> = {
  events: async (day) => {
    const { gatherEvents } = await import('./facts/gather-events');
    const old = readCollection('events-builtin');
    const taken = new Set(old.map(itemOf).filter((q): q is string => !!q));
    return (await gatherEvents(taken, day)).filter((f) => !repeats(f, old));
  },
  measures: async (day) => (await import('./facts/gather-measures')).gatherMeasures(day),
  countries: async (day) => (await import('./facts/gather-measures')).gatherCountries(day),
  places: async (day) =>
    (await import('./facts/gather-places')).gatherPlaces(readCollection('places-builtin'), day),
  words: async (day) => (await import('./facts/gather-words')).gatherWords(day),
};

const CHECK: Record<string, (day: string) => Promise<Fact[]>> = {
  'events-builtin': async (day) =>
    (await import('./facts/check-events')).checkEvents(readCollection('events-builtin'), day),
  figures: async (day) => (await import('./facts/figures')).checkFigures(day),
};

const args = process.argv.slice(3);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : (args[i + 1] ?? fallback);
};
const [command, ...rest] = args.filter(
  (a, i) => !a.startsWith('--') && !/^--(days|title|out)$/.test(args[i - 1] ?? ''),
);
const folder = contentFolder(opt('out', ''));
const out = folder.batches;

const free = (game: string, except = '') => {
  const gone = takenIds(folder, game, except);
  return withDecisions(GAMES[game].from.flatMap(readCollection)).filter(
    (f) => usable(f) && !gone.has(f.id),
  );
};

function tally(facts: Fact[]) {
  const n: Record<string, number> = {};
  for (const f of facts) n[f.review] = (n[f.review] ?? 0) + 1;
  return Object.entries(n)
    .map(([k, v]) => `${v} ${k}`)
    .join(', ');
}

function dry(what: string) {
  if (!WRITE) console.log(`Dry run. Add --yes to write ${what}.`);
  return !WRITE;
}

if (!command || command === 'status') {
  readBank();
  for (const c of collections()) console.log(`${c}: ${tally(withDecisions(readCollection(c)))}`);
  const more = withDecisions(adapted());
  for (const g of new Set(more.map((f) => f.used)))
    console.log(`${g} (in place): ${tally(more.filter((f) => f.used === g))}`);
  for (const [g, { per, draft }] of Object.entries(GAMES)) {
    const n = draft(free(g), await seeded('facts', g), Infinity).length;
    console.log(`${g}: ${n} unused items, ${Math.floor(n / per)} days`);
  }
} else if (command === 'gather' || command === 'check') {
  const table = command === 'gather' ? GATHER : CHECK;
  for (const c of rest.length ? rest : Object.keys(table)) {
    if (!table[c]) throw new Error(`Choose from ${Object.keys(table).join(', ')}`);
    const fresh = await table[c](today());
    // Facts already gathered stay, so a thin harvest loses nothing.
    const had = readCollection(c);
    const ids = new Set(fresh.map((f) => f.id));
    const all = command === 'gather' ? [...fresh, ...had.filter((f) => !ids.has(f.id))] : fresh;
    const before = new Set(had.map((f) => f.id));
    console.log(`${c}: ${all.length} facts, ${all.filter((f) => !before.has(f.id)).length} new`);
    if (!dry(`bank/${c}.jsonl`)) writeCollection(c, all);
  }
} else if (command === 'batch') {
  const [name, ...only] = rest;
  if (!name || !/^[a-z0-9-]+$/.test(name))
    throw new Error('Usage: pnpm puzzles facts batch 2027-q2 [game...] [--days 92] [--yes]');
  const days = Number(opt('days', '92'));
  if (!(Number.isInteger(days) && days > 0)) throw new Error('--days takes a whole number');
  const title = opt('title', name);
  if (!existsSync(folder.exported))
    console.warn(
      `No export in ${folder.root}, so only local and shipped batches count as used. Run pnpm export-content first.`,
    );
  const known = readSeed(folder);
  const secret = WRITE ? keepSeed(folder) : (known ?? newSeed());
  if (!known && !WRITE)
    console.log('No private seed yet. --yes makes one, and the batch it writes will differ.');
  for (const game of only.length ? only : Object.keys(GAMES)) {
    const g = GAMES[game];
    if (!g) throw new Error(`Choose from ${Object.keys(GAMES).join(', ')}`);
    const id = `${name}-${game}`;
    if (delivered(folder, id)) throw new Error(`${id} has already gone out. Choose a new name.`);
    // A tenth more than needed leaves room for rejections.
    const most = Math.ceil(days * 1.1) * g.per;
    const items = g
      .draft(free(game, id), chance(await deriveSeed(secret, 'facts', id)), most)
      .slice(0, most);
    if (items.length < g.per) {
      console.log(`${game}: nothing left to draft`);
      continue;
    }
    const b: SupplyBatch = { id, game, title, per: g.per, items };
    const bad = batchProblem(b);
    if (bad) throw new Error(`${id}: ${bad}`);
    console.log(`${id}: ${items.length} items, ${Math.floor(items.length / g.per)} days`);
    if (items.length < days * g.per) console.log(`  Short of ${days} days. Gather more facts.`);
    if (args.includes('--list'))
      for (const d of items) console.log(`  [${d.level}] ${d.ask} => ${d.answer} | ${d.detail}`);
    if (WRITE) {
      mkdirSync(out, { recursive: true, mode: 0o700 });
      writeFileSync(resolve(out, `${id}.json`), batchText(b));
    }
  }
  if (!dry(out)) console.log(`Wrote to ${out}. Upload the files at /moderation/puzzles.`);
} else throw new Error('Commands: status, gather, check, batch');
