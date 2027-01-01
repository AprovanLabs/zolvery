import { describe, expect, it } from 'vitest';
import type { Json } from 'zolvery';
import { gameData, play } from 'zolvery/test';
import { coach, fibProblem, POOL, type Question, readPool, tooClose, vetQuestion } from './fibs';
import { game } from './game';

const NAMES = 'amber birch cedar dune ember fjord grove heath inlet juniper'.split(' ');
const question = (i: number, prefix = 'q'): Question => ({
  id: `${prefix}${i}`,
  topic: 'Laws',
  ask: `What did the people of ${NAMES[i]} count for their tax?`,
  answer: 'Roasted chestnuts',
  fibs: ['Copper kettles', 'Wool blankets', 'Garden gates'],
  note: 'A note.',
  also: ['chestnuts', 'marrons'],
});
const content = NAMES.map((_, i) => question(i)) as unknown as Json;
const sample = (i: number, fib = 'Silver spoons') => ({
  entry: fib,
  secret: { q: question(i, 'old'), fib } as unknown as Json,
  group: `old${i}`,
});

type M = Awaited<ReturnType<typeof play<typeof game>>>;
async function finish(m: M) {
  for (const r of m.state.rounds) {
    await m.move(['guess', r.truth]);
    await m.move(['next']);
  }
}

describe('fib almanac', () => {
  it('ships distinct, checked questions', () => {
    const days = Object.values(gameData<Question[]>());
    expect(days.length).toBe(game.daily!.distinct);
    const ids = days.flatMap((d) => {
      expect(d).toHaveLength(POOL.usual);
      return d.map((q) => vetQuestion(q).id);
    });
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses fibs too close to the truth', () => {
    const q = question(0);
    for (const f of [
      'roasted chestnut',
      'Chesnuts',
      'Chestnuts',
      'Marrons glacés',
      'Lots of roasted chestnuts',
    ])
      expect(tooClose(f, q), f).toBe(true);
    for (const f of ['Roasted acorns', 'Copper kettles']) expect(tooClose(f, q), f).toBe(false);
    expect(fibProblem('see example.com', q)).toMatch(/links/);
    expect(fibProblem(7, q)).toBeTruthy();
  });

  it('coaches while a fib is written', () => {
    const q = { ask: 'Why?', answer: 'To scare away crows' };
    expect(coach('', q).ok).toBe(false);
    expect(coach('To scare crows away', q)).toMatchObject({ ok: false, bad: true });
    expect(coach('Keeping milk cool', q).say).toMatch(/"To"/);
    expect(coach('To keep milk cool', q)).toMatchObject({ ok: true, bad: false });
  });

  it('hides answers until guessed and judges dealt fibs', async () => {
    const m = await play(game, { content, dealt: [sample(0), sample(1), sample(2)] });
    const v = await m.view(0);
    expect(v.round!.told).toBeNull();
    expect(v.mine).toBeNull();
    expect(JSON.stringify(v)).not.toMatch(/A note|truth/);
    expect(await m.refused(['next'])).toMatch(/first/);
    expect(await m.refused(['guess', 4])).toMatch(/Pick/);
    expect(await m.refused(['write', 'Brass bells'])).toMatch(/first/);

    const [a, b] = m.state.rounds;
    await m.move(['guess', a.fib]);
    expect((await m.view(0)).round!.told).toMatchObject({ truth: a.truth, theirs: true });
    expect(await m.refused(['guess', a.truth])).toMatch(/already/);
    await m.move(['next']);
    await m.move(['guess', [0, 1, 2, 3].find((i) => i !== b.fib && i !== b.truth)!]);
    await m.move(['next']);
    await m.move(['pass']);
    await m.move(['next']);
    await m.move(['skip']);
    expect(m.result).toEqual({ winners: [0], label: 'Found 0 of 3 truths' });
    expect(await m.entries()).toMatchObject([{ entry: null, judged: [1, 0, 0] }]);
  });

  it('carries a fib into another day and a challenge', async () => {
    const m = await play(game, { content });
    expect(m.state.rounds.every((r) => r.dealt >= 0 && !r.theirs)).toBe(true);
    await finish(m);
    const first = m.state.mine[0].id;
    expect(m.state.rounds.map((r) => r.q.id)).not.toContain(first);
    expect((await m.view(null)).mine).toBeNull();
    await m.move(['swap']);
    expect(await m.refused(['swap'])).toMatch(/swap/);
    const q = m.state.mine[0];
    expect(q.id).not.toBe(first);
    expect(await m.refused(['write', q.answer])).toMatch(/too close/);
    await m.move(['write', 'copper kettle.']);
    const [e] = (await m.entries()) as any[];
    expect(e).toMatchObject({
      entry: { text: q.ask, lines: ['Copper kettle'], reveal: `The truth: ${q.answer}` },
      group: q.id,
      judged: [0, 0, 0],
    });

    const other = NAMES.map((_, i) => question(i, 'next')) as unknown as Json;
    const n = await play(game, { content: other, dealt: [e] });
    expect(n.state.rounds).toHaveLength(3);
    expect(n.state.rounds[0]).toMatchObject({ theirs: true, q: { id: q.id } });
    expect(n.state.rounds[0].options).not.toContain('Copper kettles');

    const c = await play(game, { content: other, dealt: [e], challenge: true });
    expect(c.state.rounds).toHaveLength(1);
    await c.move(['guess', c.state.rounds[0].truth]);
    expect(c.result).toEqual({ winners: [0], label: 'Found the truth' });
    expect((await c.view(0)).round!.told!.note).toBe(q.note);
  });

  it('fills in for an empty or unreadable deal', async () => {
    const { examples, ...board } = game.boards!.today as any;
    expect(examples({ content }).map((e: any) => e.group)).toEqual(NAMES.map((_, i) => `q${i}`));
    const bare = { ...game, boards: { today: board } } as typeof game;
    const m = await play(bare, { content, dealt: [] });
    expect(m.state.rounds.map((r) => r.dealt)).toEqual([-1, -1, -1]);
    await m.autoplay();
    expect(m.state.fib).toBeTruthy();

    const odd = await play(game, {
      content,
      dealt: [{ entry: 'x', secret: null }, sample(1), sample(1)],
    });
    await odd.autoplay();
    const [e] = (await odd.entries()) as any[];
    expect(e.judged[0]).toBeNull();
    expect(e.judged[1]).not.toBeNull();
    expect(e.judged[2]).toBeNull();
  });

  it('gives players their own questions', async () => {
    const ids = new Set<string>();
    for (const player of 'abcdef')
      ids.add((await play(game, { content, player })).state.mine[0].id);
    expect(ids.size).toBeGreaterThan(1);
  });

  it('keeps practice off the board', async () => {
    const m = await play(game, { content, daily: false });
    await m.autoplay();
    expect(((await m.entries()) as any[]).every((e) => e.entry === null)).toBe(true);
  });

  it('rejects malformed content', async () => {
    expect(() => readPool([])).toThrow(/questions/);
    expect(() => readPool(Array.from({ length: POOL.most + 1 }, (_, i) => question(i)))).toThrow(
      /questions/,
    );
    expect(() => readPool(Array(8).fill(question(0)))).toThrow(/share/);
    expect(() => readPool(NAMES.map(() => ({ ask: 'x' })))).toThrow(/needs/);
    await expect(play(game, { content: { nope: 1 } })).rejects.toThrow();
  });

  it('plays every built-in day', async () => {
    for (const day of Object.values(gameData<Json>())) {
      const m = await play(game, { content: day });
      await m.autoplay();
      expect(m.state.fib).toBeTruthy();
    }
  });
});
