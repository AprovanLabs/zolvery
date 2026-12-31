// Generates Fits All Three rounds from the pairings in fits-all-three.txt and
// those of Table for Three. A round's three clues fit its answer and no other
// answer in either list, and no other answer comes close.
// `pnpm puzzles fits-all-three` reports what it would write; `--yes` writes it.
import { readFileSync, writeFileSync } from 'node:fs';
import { chance, deriveSeed } from 'zolvery/runtime';
import {
  type Clue,
  clueOf,
  parseRound,
  phraseOf,
  ROUNDS,
  type Round,
  writeRound,
} from '../../games/fits-all-three/rounds';

interface Entry {
  answer: string;
  clues: Clue[];
}

function read(file: string) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => {
      const [answer, rest] = l.split(':');
      const [after = [], before = [], maybe = []] = rest
        .split('|')
        .map((x) => x.trim().split(/\s+/).filter(Boolean));
      const make = (t: string, first: boolean): Clue => ({
        word: t.replace('~', ''),
        before: first,
        spaced: t.startsWith('~'),
      });
      return {
        answer,
        clues: [...after.map((t) => make(t, false)), ...before.map((t) => make(t, true))],
        maybe,
      };
    });
}

const entries: Entry[] = read('scripts/puzzles/fits-all-three.txt');
const others = read('scripts/puzzles/table-for-three.txt');
const known = new Set([...entries, ...others].map((e) => e.answer));

// Every pairing either list knows, in both directions, ignoring order.
const links = new Map<string, Set<string>>();
const link = (a: string, b: string) => {
  for (const [x, y] of [
    [a, b],
    [b, a],
  ]) {
    if (!links.has(x)) links.set(x, new Set());
    links.get(x)!.add(y);
  }
};
for (const e of [...entries, ...others]) for (const c of e.clues) link(e.answer, c.word);
for (const e of others) for (const w of e.maybe) link(e.answer, w);

// Answers that too easily stand in for one another.
const KIN = [
  'sun moon star light sky',
  'snow rain ice storm wind water cold',
  'coffee tea milk cream soda juice',
  'butter cheese milk egg cream',
  'cake bread pie cookie sweet sugar candy chocolate',
  'chicken fish egg burger',
  'corn potato rice bean pea',
  'dog cat horse cow',
  'rock stone sand ground land',
  'gold silver',
  'tree wood leaf pine palm root',
  'car train boat road bus',
  'air wind sky',
  'sea water fish',
  'book paper page note print word',
  'house home room',
  'hand arm finger',
  'foot leg step walk run',
  'head brain mind',
  'eye sight look watch view',
  'day time week night',
  'black white red blue green',
  'high top up',
  'shop store market',
  'line track path way road',
  'box case bag pack',
  'talk show news word',
  'dream sleep',
  'test check proof',
  'lemon lime orange',
  'apple cherry grape berry fruit',
  'field park yard garden ground',
  'bed sleep rest',
  'work play school class',
  'board table desk',
  'point mark spot dot',
  'sign flag mark',
  'fast quick speed',
  'big grand great',
  'hard heavy strong',
  'ring band round',
  'wheel round roll',
  'master head chief',
  'keeper guard watch',
  'drop fall',
  'break cut crack',
  'cast throw pitch',
  'stand set place',
  'wave tide flow',
  'fly wing bird',
  'net web trap',
  'key lock pin',
  'mate friend pal',
  'wall fence block',
  'drum beat band',
  'suit dress coat',
  'stage show screen',
  'space star sky world',
  'power force energy',
  'draw pull',
  'list chart map',
  'double full',
  'open free',
  'wild free',
].map((k) => k.split(' '));
const kin = (a: string, b: string) => KIN.some((k) => k.includes(a) && k.includes(b));

// Clues that sound right beside almost anything.
const LOOSE = new Set(
  (
    'shop store maker room house home side way work man time day night line box bag case ' +
    'party game show food water light out up down back over door place school class ' +
    'big long short high top hot cold new old black white red green blue sweet soft hard ' +
    'one two first second third double full open deep fresh wild'
  ).split(' '),
);

/** How well the best rival fits these clues. */
function rival(answer: string, clues: string[]): number {
  const tally = new Map<string, number>();
  for (const c of clues)
    for (const r of links.get(c) ?? [])
      if (r !== answer && !clues.includes(r)) tally.set(r, (tally.get(r) ?? 0) + 1);
  let worst = 0;
  for (const [r, n] of tally) {
    const v = n + (kin(answer, r) ? 0.5 : 0);
    // Words that are only ever clues rarely come to mind as answers.
    const w = known.has(r) ? v : v - 0.75;
    if (w > worst) worst = w;
  }
  return worst;
}

function candidates(e: Entry) {
  const out: { round: Round; cost: number }[] = [];
  const cs = e.clues;
  for (const c of cs) {
    const back = clueOf(e.answer, phraseOf(e.answer, c));
    if (!back || back.word !== c.word || back.before !== c.before)
      throw new Error(`Can't write ${phraseOf(e.answer, c)}`);
  }
  for (let i = 0; i < cs.length; i++)
    for (let j = i + 1; j < cs.length; j++)
      for (let k = j + 1; k < cs.length; k++) {
        const clues = [cs[i], cs[j], cs[k]];
        const words = clues.map((c) => c.word);
        if (words.some((w) => w.includes(e.answer) || e.answer.includes(w))) continue;
        if (words.some((w, x) => words.some((v, y) => x !== y && v.includes(w)))) continue;
        const r = rival(e.answer, words);
        if (r >= 2) continue;
        const loose = words.filter((w) => LOOSE.has(w)).length;
        if (loose > 1) continue;
        const mixed = clues.some((c) => c.before) && clues.some((c) => !c.before);
        // Earlier clues in the list tend to be the most familiar.
        const cost = r * 2 + loose * 1.5 + (mixed ? 0 : 0.75) + (i + j + k) * 0.08;
        out.push({ round: { answer: e.answer, clues }, cost });
      }
  return out;
}

const random = chance(await deriveSeed('zolvery-puzzles', 'fits-all-three'));
const pool = entries
  .map((e) => ({ e, options: candidates(e).sort((a, b) => a.cost - b.cost) }))
  .filter((p) => {
    if (!p.options.length) console.log(`No fair round for ${p.e.answer}`);
    return p.options.length > 0;
  });

const used = new Map<string, number>();
const seen = new Set<string>();
const keyOf = (r: Round) => `${r.answer}:${r.clues.map((c) => c.word).sort()}`;

function choose(p: (typeof pool)[number]): Round | null {
  let best: Round | null = null;
  let low = Infinity;
  for (const o of p.options) {
    if (seen.has(keyOf(o.round))) continue;
    const again = o.round.clues.reduce((n, c) => n + (used.get(`${p.e.answer} ${c.word}`) ?? 0), 0);
    const cost = o.cost + again * 1.5 + random.next() * 1.5;
    if (cost < low) {
      low = cost;
      best = o.round;
    }
  }
  if (!best) return null;
  seen.add(keyOf(best));
  for (const c of best.clues) {
    const k = `${p.e.answer} ${c.word}`;
    used.set(k, (used.get(k) ?? 0) + 1);
  }
  return { answer: best.answer, clues: random.shuffle(best.clues) };
}

const wordsOf = (r: Round) => [r.answer, ...r.clues.map((c) => c.word)];
const apart = (a: Round, b: Round) =>
  !kin(a.answer, b.answer) && !wordsOf(a).some((w) => wordsOf(b).includes(w));

const out: Round[] = [];
let carry: Round[] = [];
for (let pass = 0; pass < 2; pass++) {
  // A second pass only for answers with enough clues to feel new.
  const deck = [
    ...carry,
    ...random
      .shuffle(pool.filter((p) => !pass || p.e.clues.length >= 6))
      .map(choose)
      .filter((r): r is Round => !!r),
  ];
  carry = [];
  while (deck.length >= ROUNDS) {
    const set = [deck.shift()!];
    for (let i = 0; i < deck.length && set.length < ROUNDS; i++)
      if (set.every((r) => apart(r, deck[i]))) set.push(...deck.splice(i--, 1));
    if (set.length < ROUNDS) {
      deck.unshift(...set);
      break;
    }
    out.push(...set);
  }
  carry = deck;
}

const text = out.map(writeRound);
for (const t of text) parseRound(t);
console.log(`${entries.length} answers, ${out.length} rounds, ${out.length / ROUNDS} games`);
console.log(text.slice(0, 5).join('\n'));
const file = 'games/fits-all-three/puzzles.txt';
if (process.argv.includes('--yes')) {
  writeFileSync(file, `${text.join('\n')}\n`);
  console.log(`Wrote ${file}`);
} else console.log(`Dry run. Add --yes to write ${file}`);
