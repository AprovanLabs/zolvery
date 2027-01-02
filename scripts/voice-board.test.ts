// Plays the large boards and ciphers through their voice views.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { areaFollow, areaReading } from '../apps/web/src/voice/answers';
import type { AreaReading, AreaStep } from '../apps/web/src/voice/areas/types';
import {
  type Choice,
  choicesOf,
  firstTry,
  type Moment,
  within,
} from '../apps/web/src/voice/choices';
import type { Json, Move } from '../packages/kit/src/api';
import type { Mini, MiniAnswer, MiniResolved } from '../packages/kit/src/mini';
import {
  boardMove,
  boardSize,
  cellName,
  type MiniBoardCommand,
  type MiniBoardCue,
  reachOf,
} from '../packages/kit/src/mini/areas/board-play';
import {
  answerMini,
  describeMini,
  directRules,
  type Match,
  observe,
  observedMini,
} from '../packages/kit/src/runtime';
import { miniInput } from '../packages/kit/src/runtime/mini/check';

const seed = '5a'.repeat(32);
const GAMES: [string, number, Record<string, string>?][] = [
  ['gomoku', 2],
  ['gomoku', 2, { board: 'classic', opening: 'swap' }],
  ['viking-chess', 2],
  ['viking-chess', 2, { side: 'defend' }],
  ['chinese-checkers', 2],
  ['chinese-checkers', 4, { jumps: 'long' }],
  ['late-orders', 2],
  ['nonogram', 1, { level: 'hard' }],
  ['scoop-and-spill', 1],
  ['codeword', 1],
  ['cryptogram', 1],
];

async function open(slug: string, n: number, settings?: Record<string, string>) {
  const dir = join(import.meta.dirname, '../games', slug);
  const { game } = await import(join(dir, 'game.tsx'));
  const mini: Mini = (await import(join(dir, 'mini.ts'))).default;
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const manifest = await rules.call('describe', {});
  let match: Match = await rules.call('start', {
    seed,
    day: '2027-01-01',
    daily: false,
    seats: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: null })),
    ...(settings ? { settings } : {}),
  });
  const look = async (me = match.turn[0] ?? 0, watching = false) => {
    const view = await rules.call('view', { match, seat: watching ? null : me });
    const { ctx } = miniInput(match, view, me, 'square', false, watching);
    const v = mini.view(view, { ...ctx, voice: true });
    const cue = v.cues!.board!;
    const found = (v.moves ?? []).find((x): x is MiniAnswer => 'answer' in x)?.answer;
    const seen = await observe(rules, match, me, [me]);
    const here = await observedMini(rules, manifest, seen);
    const d = describeMini(here.frame, { names: match.seats.map((x) => x.name), people: true });
    const m: Moment = { frame: here.frame, seen: d, told: d };
    const list = choicesOf(m);
    return {
      me,
      view: view as any,
      v,
      cue,
      found,
      m,
      list,
      say: (t: string) => areaReading('read', m, list, t) ?? areaReading('fallback', m, list, t),
      next: (step: AreaStep, t: string) => areaFollow(step, m, t),
      resolve: (id: string, value: Json) => answerMini(rules, match, view, me, id, value),
    };
  };
  return {
    look,
    match: () => match,
    async play(move: Move, seat = match.turn[0]) {
      const r = await rules.call('move', { match, seat, move });
      if (!r.ok) throw new Error(`${slug} refused ${JSON.stringify(move)}: ${r.reason}`);
      match = r.match;
    },
    bot: () => rules.call('bot', { match, seat: match.turn[0], strength: 'easy' }),
  };
}

type Look = Awaited<ReturnType<Awaited<ReturnType<typeof open>>['look']>>;
const moveOf = (l: Look, r: AreaReading | null): Move => {
  if (r && 'answer' in r) return (l.found!.resolve!(r.value) as MiniResolved).move!;
  throw new Error(`No move in ${JSON.stringify(r, (k, v) => (k === 'm' ? undefined : v))}`);
};
const stepOf = (r: AreaReading | null): AreaStep => {
  if (r && 'go' in r && r.go.next && 'area' in r.go.next) return r.go.next.area;
  throw new Error('No step opened');
};

function commands(b: MiniBoardCue): MiniBoardCommand[] {
  const p = b.play;
  if (!p) return [];
  if (p.kind === 'travel')
    return p.pieces.flatMap((x) =>
      [...reachOf(p, x), ...(x.stay !== undefined ? [x.stay] : [])].map(
        (t): MiniBoardCommand => ({ go: [x.at, t] }),
      ),
    );
  if (p.kind === 'place')
    return Array.from({ length: boardSize(b) }, (_, i) => i)
      .filter((i) => p.open[i] === '1')
      .map((put) => ({ put }));
  return [];
}

describe.each(GAMES)('%s', (slug, n, settings) => {
  it('offers legal moves and light cues', async () => {
    const g = await open(slug, n, settings);
    for (let i = 0; i < 8 && !g.match().result; i++) {
      const l = await g.look();
      expect(JSON.stringify(l.cue).length).toBeLessThan(12_000);
      expect(JSON.stringify(l.v.parts).length).toBeLessThan(30_000);
      const all = commands(l.cue);
      for (const c of all.filter((_, k) => k % Math.ceil(all.length / 5) === 0)) {
        const d = boardMove(l.cue, c);
        if ('no' in d) throw new Error(d.no);
        expect(d.label.length).toBeLessThanOrEqual(80);
        expect(new Set(l.list.map((x) => x.label)).size).toBe(l.list.length);
      }
      if (l.found?.sample) {
        expect(l.list.length).toBeGreaterThan(0);
        const r = await l.resolve(l.found.id!, l.found.sample as Json);
        if (!r.ok) throw new Error(r.reason);
        await g.play(r.results[0].move);
      } else {
        const other = (l.v.moves ?? []).find((x) => 'move' in x) as { move?: Move } | undefined;
        await g.play(other?.move ?? (await g.bot())!);
      }
    }
    if (n > 1) expect((await g.look(0, true)).cue.play).toBeUndefined();
  });
});

it('plays Gomoku by square', async () => {
  const g = await open('gomoku', 2, { opening: 'free' });
  const l = await g.look();
  expect(l.list.length).toBe(169);
  const short = within(l.list, 'somewhere in the top left corner', l.m);
  expect(short.length).toBeLessThanOrEqual(60);
  await g.play(moveOf(l, l.say('g7')));
  expect((await g.look()).say('g7')).toEqual({ say: 'That point is taken' });
});

it('plays Viking Chess in two steps', async () => {
  const g = await open('viking-chess', 2);
  const l = await g.look();
  const step = stepOf(l.say('d11'));
  await g.play(moveOf(l, l.next(step, 'down 3')));
  expect((g.match().state as any).last).toMatchObject({ from: 3, to: 36 });
  const d = await g.look();
  expect(within(d.list, 'get f8 closer to safety', d.m).some((c) => c.move)).toBe(true);
});

it('plays Chinese Checkers by number', async () => {
  const g = await open('chinese-checkers', 2);
  const l = await g.look();
  const [c] = commands(l.cue) as { go: [number, number] }[];
  const [a, z] = c.go.map((i) => cellName(l.cue, i));
  const move = moveOf(l, l.say(`${a} to ${z}`));
  expect(move).toEqual(['move', { from: c.go[0], to: c.go[1] }]);
  await g.play(move);
});

it('sends orders in Late Orders', async () => {
  const g = await open('late-orders', 2);
  const l = await g.look(0);
  const move = moveOf(l, l.say('send the commander to the middle flag'));
  expect(move).toEqual(['order', { piece: 0, to: 24 }]);
  await g.play(move, 0);
  const o = await g.look(1);
  // The second seat sees the board turned around.
  const left = o.cue.spots!.find((s) => s.names[0] === 'left flag')!;
  expect(left.at).toBe(o.view.flags[2]);
  await g.play(moveOf(o, o.say('commander to the left flag')), 1);
});

it('shades a stretch in Nonogram', async () => {
  const g = await open('nonogram', 1);
  const l = await g.look();
  await g.play(moveOf(l, l.say('shade row 3, columns 2 to 6')));
  const after = await g.look();
  expect(after.view.cells.slice(21, 26)).toEqual([2, 2, 2, 2, 2]);
  const step = stepOf(after.say('column 1'));
  await g.play(moveOf(after, after.next(step, 'shade all of it')));
});

it('moves earth in Scoop and Spill', async () => {
  const g = await open('scoop-and-spill', 1);
  const l = await g.look();
  const [c] = commands(l.cue) as { go: [number, number] }[];
  const step = stepOf(l.say(`dig ${cellName(l.cue, c.go[0])}`));
  await g.play(moveOf(l, l.next(step, cellName(l.cue, c.go[1]))));
  expect((await g.look()).view.steps).toEqual([c.go]);
});

it.each(['codeword', 'cryptogram'])('guesses letters in %s', async (slug) => {
  const g = await open(slug, 1);
  const l = await g.look();
  const p = l.cue.play!;
  if (p.kind !== 'cipher') throw new Error('not a cipher');
  const { set } = l.found!.sample as { set: [number, string][] };
  const [k, x] = set[0];
  await g.play(moveOf(l, l.say(`${p.keys[k]} is ${x}`)));
  const after = await g.look();
  expect(after.view.cells[k]).toBe(x.charCodeAt(0) - 96);
  await g.play(moveOf(after, after.say(`clear ${p.keys[k]}`)));
});

it('narrows only very long lists off the board', () => {
  const list = Array.from(
    { length: 200 },
    (_, i) => ({ label: `Move ship ${i}`, text: `Move ship ${i}`, names: [] }) as unknown as Choice,
  );
  expect(firstTry(list.slice(0, 100), 'send ship 42 away')).toBeNull();
  expect(within(list.slice(0, 100), 'send ship 42 away')).toHaveLength(100);
  expect(firstTry(list, 'send ship 42 away')!.map((c) => c.label)).toEqual(['Move ship 42']);
  expect(within(list, 'send ship 42 away')).toHaveLength(150);
});
