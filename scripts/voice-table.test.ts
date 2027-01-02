// Voice control on crowded tables and maps: commands are read on the device.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardName } from 'zolvery';
import { coordMemory, coordsOf, locate, mayHaveCoords, pairUp, tableTargets } from 'zolvery/locate';
import {
  answerMini,
  describeMini,
  directRules,
  type Match,
  type MiniAnswered,
  type Move,
  miniFrame,
  miniGaps,
  showMini,
} from 'zolvery/runtime';
import { areaFollow, areaReading, openGuesses } from '../apps/web/src/voice/answers';
import { likeness, readCommand, verbOf } from '../apps/web/src/voice/areas/table-words';
import type { AreaReading, AreaStep } from '../apps/web/src/voice/areas/types';
import {
  type Choice,
  choicesOf,
  exactChoice,
  type Moment,
  seatNames,
} from '../apps/web/src/voice/choices';
import { localChoice } from '../apps/web/src/voice/local';
import type { Sighting, Spot } from '../packages/kit/src/locate/wire';
import type { MiniTableCue } from '../packages/kit/src/mini/areas/table';
import type { Draft } from '../packages/kit/src/runtime/drafts';
import { checkTable } from '../packages/kit/src/runtime/mini/areas/table';

const games = join(import.meta.dirname, '../games');
const SLUGS = [
  'mahjong-solitaire',
  'rummy-500',
  'spider-solitaire',
  'gate-and-gorge',
  'gullmarch',
  'least-pleased',
  'muddlebeast',
  'sealed-routes',
];

async function open(
  slug: string,
  o: { seats?: number; settings?: any; daily?: boolean; seed?: string } = {},
) {
  const load = async (f: string) =>
    existsSync(join(games, slug, f)) ? import(join(games, slug, f)) : {};
  const { game } = await load('game.tsx');
  const summary = (await load('summary.ts')).default;
  const mini = (await load('mini.ts')).default;
  const rules = directRules(game, summary, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  let match: Match = await rules.call('start', {
    seed: (o.seed ?? '5a').repeat(32),
    day: '2027-01-01',
    daily: !!o.daily,
    seats: Array.from(
      { length: o.seats ?? Math.max(m.seats.min, Math.min(2, m.seats.max)) },
      (_, i) => ({
        name: `Player ${i + 1}`,
        bot: null,
      }),
    ),
    ...(o.settings ? { settings: o.settings } : {}),
  });
  const drafts = new Map<number, Draft>();

  /** The view as voice control reads it. */
  async function look(me = match.turn[0] ?? 0) {
    const seen = await rules.call('view', { match, seat: me });
    const draft = drafts.get(me);
    const shown = await showMini(rules, m, match, me, { voice: true, draft });
    const frame = miniFrame(m, match, me, shown, {});
    const d = describeMini(frame, { names: seatNames(match.seats.length) });
    const cue = d.cues?.table;
    const moment: Moment = { frame, seen: d, told: d };
    const list = choicesOf(moment);
    const resolve = async (value: any): Promise<MiniAnswered[]> => {
      const r = await answerMini(rules, match, seen, me, 'table', value, draft);
      if (!r.ok) throw new Error(r.reason);
      return r.results;
    };
    const hear = (heard: string): AreaReading | null => {
      const exact = exactChoice(list, heard);
      if (exact) return { go: exact };
      const r = areaReading('read', moment, list, heard);
      if (r) return r;
      const local = localChoice(moment, list, heard);
      if (local) return local as AreaReading;
      const [g] = openGuesses(moment, heard);
      return g ? { answer: g.a, value: g.values[0] } : null;
    };
    const follow = (step: AreaStep, heard: string) => areaFollow(step, moment, heard);
    return {
      me,
      seen: seen as any,
      shown,
      frame,
      d,
      cue: cue as MiniTableCue,
      list,
      hear,
      follow,
      resolve,
    };
  }

  async function play(me: number, move: Move) {
    if (move[0] === '~draft') {
      const { shown } = await look(me);
      drafts.set(me, { ...shown.draft!, value: move[1] });
      return;
    }
    const r = await rules.call('move', { match, seat: me, move });
    if (!r.ok) throw new Error(`${slug} refused ${JSON.stringify(move)}: ${r.reason}`);
    match = r.match;
  }
  /** Says `heard` and plays what it means. Returns the label. */
  async function say(heard: string): Promise<string> {
    const now = await look();
    const r = now.hear(heard);
    if (!r)
      throw new Error(
        `Not understood: "${heard}" among ${now.list
          .slice(0, 12)
          .map((c) => c.label)
          .join(' | ')}`,
      );
    if ('answer' in r) {
      const [x] = await now.resolve(r.value);
      await play(now.me, x.move);
      return x.label;
    }
    if (!('go' in r) || !r.go.move)
      throw new Error(
        `"${heard}" gave ${JSON.stringify(Object.keys(r))} ${'ask' in r ? r.ask.map((c) => c.label) : ''}`,
      );
    await play(now.me, r.go.move);
    return r.go.afterward ? `${r.go.label}; ${await say(r.go.afterward)}` : r.go.label;
  }
  async function bot() {
    const seat = match.turn[0];
    const move = await rules.call('bot', { match, seat, strength: 'medium' });
    if (move) await play(seat, move);
    return !!move;
  }
  return { look, play, say, bot, match: () => match, set: (x: Match) => (match = x) };
}

const go = (r: AreaReading | null): Choice => {
  if (!r || !('go' in r))
    throw new Error(`Expected a move, got ${JSON.stringify(r && Object.keys(r))}`);
  return r.go;
};
const stepOf = (r: AreaReading | null) => (go(r).next as { area: AreaStep }).area;

const RUNS: [string, Parameters<typeof open>[1]][] = [
  ...SLUGS.map((s): [string, object] => [s, {}]),
  ['mahjong-solitaire', { settings: { level: 'hard' } }],
  ['mahjong-solitaire', { daily: true }],
  ['spider-solitaire', { settings: { size: 'full', suits: '2' } }],
  ['spider-solitaire', { daily: true }],
  ['rummy-500', { seats: 4, settings: { target: '0' } }],
  ['gullmarch', { seats: 6 }],
  ['gullmarch', { settings: { both: true } }],
  ['gullmarch', { settings: { both: true, symmetric: false } }],
  ['sealed-routes', { seats: 4 }],
  ['least-pleased', { settings: { level: 'hard' } }],
  ['muddlebeast', { daily: true }],
];

describe.each(RUNS)('%s %o', (slug, o) => {
  it('offers legal, distinct moves through a match', async () => {
    const g = await open(slug, o);
    for (let i = 0; i < 120 && !g.match().result; i++) {
      const now = await g.look();
      expect(now.d.actions.length).toBeGreaterThan(0);
      expect(miniGaps(now.frame)).toEqual([]);
      if (now.cue) {
        expect(JSON.stringify(now.cue).length).toBeLessThan(12_000);
        const known = new Set(now.d.groups.flatMap((x) => x.things.map((t) => t.target)));
        for (const t of tableTargets(now.shown, now.cue)) expect(known.has(t)).toBe(true);
      }
      expect(now.list.length).toBeGreaterThan(0);
      for (const a of now.shown.answers ?? [])
        if (a.sample !== undefined) {
          const got = await now.resolve(a.sample);
          expect(got.length).toBeGreaterThan(0);
          for (const x of got) await check(x.move);
        }
      for (const c of now.list.filter((_, k) => k % 9 === i % 9).slice(0, 5)) {
        if (!c.move) continue;
        await check(c.move);
        // Saying the things a move touches leads back to it.
        const by = new Map(now.cue ? tableTargets(now.shown, now.cue).map((t, k) => [t, k]) : []);
        const on = (c.touch?.targets ?? []).map((t) => by.get(t));
        if (!on.length || on.some((k) => k === undefined)) continue;
        const words = (k: number): string => {
          const x = now.cue.things[k];
          if (x.ends) return `${words(x.ends[0])} to ${words(x.ends[1])}`;
          if (x.card) return `${cardName(x.card)}${x.in === undefined ? '' : ` in ${words(x.in)}`}`;
          return x.n !== undefined ? `number ${x.n}` : x.name!;
        };
        if (on.some((k) => !words(k!))) continue;
        const verb = verbOf(now.cue, c.label) ?? '';
        const heard = `${verb} ${on.map((k) => words(k!)).join(' to ')}`;
        const r = now.hear(heard);
        const got = !r
          ? []
          : 'go' in r
            ? [r.go.move]
            : 'ask' in r
              ? r.ask.map((x) => x.move)
              : 'answer' in r
                ? (await now.resolve(r.value)).map((x) => x.move)
                : [];
        expect(got, heard).toContainEqual(c.move);
      }
      async function check(move: Move) {
        const before = g.match();
        if (move[0] === '~draft') return;
        await g.play(now.me, move);
        g.set(before);
      }
      if (!(await g.bot())) break;
    }
    expect(miniGaps((await g.look(0)).frame)).toEqual([]);
  }, 60_000);
});

it('reads near misses of invented names', () => {
  expect(likeness('ashford', 'ashfurd')).toBeGreaterThan(0.72);
  expect(likeness('kelwick', 'kelwick')).toBe(1);
  expect(likeness('banana', 'kelwick')).toBeLessThan(0.72);
  const cue: MiniTableCue = { fuzzy: true, things: [{ name: 'Kelwick' }, { name: 'Ashford' }] };
  expect(readCommand(cue, 'kel wick to ash ford')?.said.map((s) => s.of)).toEqual([[0], [1]]);
  expect(readCommand(cue, 'what time is dinner')).toBeNull();
});

it('refuses malformed cues', () => {
  expect(() => checkTable({ things: [{ ends: [0, 5] }] })).toThrow();
  expect(() => checkTable({ things: [{ card: 'ZZ' }] })).toThrow();
});

it('pairs alike things in order and numbers them', async () => {
  const g = await open('mahjong-solitaire');
  const now = await g.look();
  const spot = (label: string, i: number): Spot => ({
    kind: 'card',
    id: '',
    label,
    text: '',
    group: 0,
    within: -1,
    is: 3,
    x: 20 + (i % 8) * 50,
    y: 20 + Math.floor(i / 8) * 60,
    w: 44,
    h: 56,
  });
  const inOrder = [...now.cue.things].sort((a, b) => a.skip! - b.skip!);
  const seen: Sighting = {
    w: 500,
    h: 700,
    groups: [{ kind: 'cards', label: '', cols: 0 }],
    spots: [spot('Red dragon, blocked', 0), ...inOrder.map((t, i) => spot(t.find!, i + 1))],
  };
  const P = pairUp(now.frame, now.d, seen);
  const spots = tableTargets(now.shown, now.cue).map((t) => P.spot(t));
  expect(spots).not.toContain(undefined);
  expect(spots).not.toContain(0);
  expect(new Set(spots).size).toBe(spots.length);
  const a = now.d.actions[0];
  expect(locate(now.frame, now.d, seen)(a, a.targets)?.at).toHaveLength(2);
  expect(mayHaveCoords(now.d)).toBe(true);
  expect(coordsOf(now.frame, now.d, seen, coordMemory()).labels).toHaveLength(
    now.cue.things.length,
  );
});

it('matches mahjong pairs by name, number, and in two steps', async () => {
  const g = await open('mahjong-solitaire', { settings: { level: 'hard' } });
  let now = await g.look();
  const ends = (c: Choice) => c.touch!.targets.map((t) => now.cue.things[t]);
  const first = now.list.find((c) => c.touch?.targets.length === 2)!;
  const [a, b] = ends(first);
  expect(go(now.hear(`${a.n} and ${b.n}`)).move).toEqual(first.move);
  expect(go(now.hear(`tile ${b.n} with tile ${a.n}`)).move).toEqual(first.move);
  const twins = now.list.filter((c) => c.touch?.targets.length === 2 && ends(c)[0].name === a.name);
  if (twins.length === 1) {
    expect(go(now.hear(`match the ${a.name}`)).move).toEqual(first.move);
    const step = stepOf(now.hear(`${a.n}`));
    expect(go(now.follow(step, `${b.n}`)).move).toEqual(first.move);
  }
  await g.say('hint');
  now = await g.look();
  expect(now.shown.news?.[0].says).toMatch(/^Try the/);
  expect(now.cue.things.filter((t) => t.find!.endsWith(', hint'))).toHaveLength(2);
  await g.say('take the hint');
  expect((await g.look()).seen.taken).toHaveLength(1);
  await g.say('undo the last pair');
});

it('moves spider cards by rank and by column', async () => {
  const g = await open('spider-solitaire', { settings: { size: 'full', suits: '1' } });
  const now = await g.look();
  const c = now.list.find((x) => x.move?.[0] === 'play')!;
  const [from, to] = c.move![1];
  expect(go(now.hear(`column ${from + 1} to column ${to + 1}`)).move).toEqual(c.move);
  expect(go(now.hear(`column ${from + 1} to ${to + 1}`)).move).toEqual(c.move);
  const step = stepOf(now.hear(`column ${from + 1}`));
  expect(go(now.follow(step, `column ${to + 1}`)).move).toEqual(c.move);
  const card = now.cue.things[c.touch!.targets[0]].card!;
  const onto = now.cue.things[c.touch!.targets[1]].card!;
  const word = (k: string) =>
    ({ T: 'ten', J: 'jack', Q: 'queen', K: 'king', A: 'ace' })[k[0]] ?? k[0];
  expect(
    go(
      now.hear(
        `move the ${word(card)} in column ${from + 1} onto the ${word(onto)} in column ${to + 1}`,
      ),
    ).move,
  ).toEqual(c.move);
  await g.say('deal');
  expect((await g.look()).seen.moves).toBe(1);
});

it('lays rummy melds named in one breath', async () => {
  const g = await open('rummy-500');
  await g.say('draw');
  const match = structuredClone(g.match());
  const s = match.state as any;
  s.hands[s.turn] = ['KS', 'KH', 'KD', '4H', '5H', '6H', '7H', '9C', '2S', 'JC'];
  s.melds = [{ cards: ['6C', '7C', '8C'], by: [1, 1, 1], owner: 1, run: true, low: 6 }];
  g.set(match);
  const now = await g.look();
  const laid = async (t: string) => {
    const r = now.hear(t);
    if (!r || !('answer' in r)) throw new Error(t);
    return (await now.resolve(r.value)).map((x) => x.move![1][0]);
  };
  expect((await laid('meld three kings'))[0].cards.sort()).toEqual(['KD', 'KH', 'KS']);
  expect(await laid('lay down a set of kings')).toHaveLength(1);
  expect((await laid('four five six of hearts'))[0].cards).toEqual(['4H', '5H', '6H']);
  expect((await laid('4 to 7 of hearts'))[0].cards).toHaveLength(4);
  expect((await laid('add the nine of clubs to the run'))[0]).toEqual({ cards: ['9C'], onto: 0 });
  expect((await laid('play the 9 on the 8s'))[0]).toEqual({ cards: ['9C'], onto: 0 });
  await expect(laid('meld the two and the jack')).rejects.toThrow();
  const step = stepOf(now.hear('I want to meld'));
  expect(now.follow(step, 'the kings')).toHaveProperty('answer');
  await g.say('meld the kings');
  await g.say('discard the two of spades');
});

it('claims sealed routes by town names', async () => {
  const g = await open('sealed-routes');
  const now = await g.look();
  const v = now.seen;
  const name = (e: number) => `${v.names[v.roads[e][0]]} to ${v.names[v.roads[e][1]]}`;
  const shorts = v.roads.flatMap((r: number[], e: number) => (r[2] === 1 ? [e] : []));
  const long = v.roads.findIndex((r: number[]) => r[2] === 2);
  expect(go(now.hear(`claim ${name(long)}`)).move).toEqual(['claim', { roads: [long] }]);
  await g.say(`${name(shorts[0])} and ${name(shorts[3])}`);
  const after = (await g.look()).seen;
  expect(after.owner[shorts[0]]).toBe(1);
  expect(after.owner[shorts[3]]).toBe(1);
  const next = await g.look();
  expect(go(next.hear('take on spare')).caution).toBeTruthy();
});

it('builds a deck and plays cards in Gate and Gorge', async () => {
  const g = await open('gate-and-gorge');
  await g.say('edit tinkers');
  await g.say('remove tin mouse');
  await g.say('add hill giant');
  await g.say('play this deck');
  await g.say('hedgefolk');
  for (let i = 0; i < 6; i++) {
    const now = await g.look();
    const c = now.list.find((x) => x.touch?.targets.length === 2);
    if (!c) {
      await g.say('end turn');
      continue;
    }
    const [card, lane] = c.touch!.targets.map((t) => now.cue.things[t].name!);
    expect(go(now.hear(`play ${card} on the ${lane}`)).move).toEqual(c.move);
    expect(go(now.hear(`${card} ${lane.split(' ')[0]}`)).move).toEqual(c.move);
    await g.say(`${card} on the ${lane}`);
    return;
  }
  throw new Error('No card to play');
});

it('builds and names a muddlebeast', async () => {
  const g = await open('muddlebeast');
  let now = await g.look();
  const c = now.list.find((x) => x.label.startsWith('Use'))!;
  await g.say(now.cue.things[c.touch!.targets[0]].name!);
  now = await g.look();
  const add =
    now.list.find((x) => x.label.startsWith('Add') && x.touch?.a.value === 1) ??
    now.list.find((x) => x.label.startsWith('Add'))!;
  const extra = now.cue.things[add.touch!.targets[0]].name!;
  await g.say(`add the ${extra}`);
  await g.say(`take off the ${extra}`);
  await g.say('name it');
  now = await g.look();
  const { first, second } = now.seen.day;
  const [i, j] = now.seen.words;
  const want = `${first[(i + 1) % first.length]} ${second[(j + 1) % second.length]}`;
  await g.say(`call it ${want}`);
  await g.say('finish');
  expect((g.match().state as any).beast.name).toBe(want);
});

it('shares least pleased parcels by number', async () => {
  const g = await open('least-pleased');
  const now = await g.look();
  const by = new Map(tableTargets(now.shown, now.cue).map((t, i) => [t, now.cue.things[i]]));
  const one = now.list.find((c) => c.touch?.targets.length === 1 && c.move?.[0] === 'give')!;
  const n = by.get(one.touch!.targets[0])!.n;
  expect(go(now.hear(`give ${n}`)).move).toEqual(one.move);
  expect(go(now.hear(`give parcel ${n} to the ${now.cue.things[0].name}`)).move).toEqual(one.move);
  const two = now.list.find((c) => c.touch?.targets.length === 2)!;
  const [who, what] = two.touch!.targets.map((t) => by.get(t)!);
  expect(go(now.hear(`give ${what.n} to the ${who.name}`)).move).toEqual(two.move);
  expect(go(now.hear(`give the ${who.name} ${what.n}`)).move).toEqual(two.move);
  await g.say(`${n}`);
  await g.say(`free ${n}`);
  await g.say(who.name!);
});

it('places and marches troops in Gullmarch', async () => {
  const g = await open('gullmarch');
  let now = await g.look();
  const s = now.seen;
  // The territory whose fresh troops can attack somewhere.
  for (const c of now.list) {
    const at = c.move![1].place;
    const trial = await open('gullmarch');
    await trial.say(`place troops on ${now.cue.things[at].n}`);
    const then = await trial.look();
    const hit = then.list.find((x) => x.label.startsWith('Attack') && x.move![1].from === at);
    if (!hit) continue;
    const [a, b] = [now.cue.things[at].n, now.cue.things[hit.move![1].to].n];
    await g.say(`${a} then attack ${b}`);
    now = await g.look();
    expect(now.seen.owner[hit.move![1].to]).toBe(0);
    if (now.me === 0) await g.say('end turn');
    return;
  }
  throw new Error(`No attack among ${s.owner.length}`);
});

it('tells what decides a Gullmarch match played from both sides', async () => {
  const g = await open('gullmarch', { settings: { both: true } });
  let now = await g.look();
  expect(JSON.stringify(now.shown)).toMatch(/Game 1 of 2.*faster win/);
  while (!now.seen.pair.first) {
    await g.bot();
    now = await g.look();
  }
  expect(now.me).toBe(1);
  expect(JSON.stringify(now.shown)).toMatch(/Game 2 of 2.*game 1|Game 2 of 2.*Game 1/);
  await g.say(`place troops on ${now.cue.things[now.list[0].move![1].place].n}`);
  while (!g.match().result) await g.bot();
  expect(JSON.stringify((await g.look(0)).shown)).toMatch(/Won|Split|Tied/);
});
