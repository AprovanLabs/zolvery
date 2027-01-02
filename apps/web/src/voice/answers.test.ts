import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame, refuse } from 'zolvery';
import {
  answerMini,
  createLocalHost,
  describeMini,
  directRules,
  miniListing,
  miniSession,
  tryMini,
} from 'zolvery/runtime';
import type { VoiceAsk, VoiceDecision } from 'zolvery/voice';
import {
  MINI_INPUT,
  type Mini,
  type MiniMove,
  type MiniView,
} from '../../../../packages/kit/src/mini';
import { AREAS, type VoiceArea } from './areas';
import { choicesOf, inputFor, within } from './choices';
import { createControl } from './control';

const game = defineGame({
  name: 'Quiz',
  setup: () => ({ said: [] as unknown[] }),
  turn: () => 0,
  moves: {
    go(s, x: unknown) {
      if (x === 'bad') refuse('Not that');
      s.said.push(x ?? null);
    },
  },
  end: (s) => (s.said.length >= 9 ? { winners: [0] } : null),
});
const seed = 'ab'.repeat(32);
const day = '2027-01-01';

async function start(view: Mini['view'], voiceOnly = true) {
  const rules = directRules(game, undefined, undefined, undefined, { view, voiceOnly });
  const m = await rules.call('describe', {});
  const host = await createLocalHost(rules, m, { seed, day, seats: [{ name: 'Ann', bot: null }] });
  const session = miniSession(host);
  const asks: VoiceAsk[] = [];
  let next: VoiceDecision = { kind: 'miss' };
  const look = async () => {
    const { frame } = await session.look(rules, m, host.get());
    const seen = describeMini(frame, { names: ['Ann'] });
    return { frame, seen, told: seen };
  };
  const c = createControl({
    host,
    game: 'Quiz',
    look,
    session,
    async decide(ask) {
      asks.push(ask);
      return next;
    },
    recognizer: null,
    wait: () => 1500,
    once: () => false,
    over: () => false,
    explain: (e) => (e as Error).message,
  });
  c.start();
  await vi.advanceTimersByTimeAsync(0);
  const say = async (t: string) => {
    c.hear(t);
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    c,
    rules,
    m,
    host,
    asks,
    look,
    say,
    will: (d: VoiceDecision) => {
      next = d;
    },
    play: async (t: string) => {
      await say(t);
      await vi.advanceTimersByTimeAsync(1600);
    },
    said: () => (host.match.state as { said: unknown[] }).said,
  };
}

const areas = AREAS as VoiceArea[];
const real = areas.slice();
let area: VoiceArea;
beforeEach(() => {
  vi.useFakeTimers();
  area = { name: 'board' };
  areas.splice(0, areas.length, area);
});
afterEach(() => {
  vi.useRealTimers();
  areas.splice(0, areas.length, ...real);
});

const skip: MiniMove = { to: 'menu', label: 'Skip', move: ['go', 'skip'] };

it('takes a single word beside other moves', async () => {
  const t = await start(() => ({
    moves: [
      skip,
      {
        answer: { words: 1, a11y: 'Guess a fruit', hint: 'Say a fruit', move: ['go', MINI_INPUT] },
      },
    ],
  }));
  expect(t.c.get()).toEqual({ kind: 'idle', note: 'Say a fruit' });
  await t.say('I think apple');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'apple', ms: 1500 });
  await vi.advanceTimersByTimeAsync(1600);
  await t.play('skip');
  expect(t.said()).toEqual(['apple', 'skip']);
  expect(t.asks).toEqual([]);
  await t.say("I don't know");
  expect(t.asks[0].choices).toHaveLength(1);
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Say a fruit' });
});

it('keeps no spoken phrase as a move', async () => {
  const move: [string, any] = ['go', MINI_INPUT];
  const old = [
    { a11y: 'Anything', move },
    { a11y: 'Several', words: 6, move },
    { a11y: 'Writing', words: 1, verbatim: true, move },
    { a11y: 'Or else', known: ['Peru'], loose: true, move },
  ];
  const t = await start(() => ({
    moves: [
      skip,
      ...old.map((answer) => ({ answer: answer as any })),
      { answer: { id: 'word', a11y: 'Word', words: 1, open: 'always', move } },
      { answer: { id: 'name', a11y: 'Name', known: ['Peru'], move } },
      { answer: { id: 'any', a11y: 'Any', kind: 'custom', reader: 'board', move } },
    ],
  }));
  const { frame } = await t.look();
  expect(frame.shown.answers?.map((a) => a.id)).toEqual(['word', 'name', 'any']);
  const give = (id: string, v: any) =>
    answerMini(t.rules, t.host.match, t.host.match.state, 0, id, v);
  await t.play('call my sister tomorrow');
  await t.play('I think call my sister tomorrow');
  expect(t.said()).toEqual([]);
  expect((await give('0', 'hello')).ok).toBe(false);
  expect((await give('word', 'two words')).ok).toBe(false);
  expect((await give('word', 'a'.repeat(17))).ok).toBe(false);
  expect((await give('name', 'banana')).ok).toBe(false);
  expect((await give('any', { said: ['two words'] })).ok).toBe(false);
  expect((await give('name', 'Peru')).ok).toBe(true);
  expect((await give('any', { words: ['kite'] })).ok).toBe(true);

  vi.useRealTimers();
  await expect(tryMini(t.rules, t.m, { seed, day })).rejects.toThrow(/needs known names/);
});

it('enters no phrase from keys of several letters', async () => {
  const t = await start(
    () => ({
      parts: [{ keys: { layout: 'pad', keys: ['cat', 'dog', 'a', 'b'] } }],
      moves: [{ enter: { length: 4, min: 1, move: ['go', MINI_INPUT] } }],
    }),
    false,
  );
  const m = await t.look();
  const a = m.seen.actions.find((x) => x.kind === 'enter')!;
  expect(inputFor(m, a, 'cat dog')).toBe(null);
  expect(inputFor(m, a, 'ab')?.move).toEqual(['go', 'ab']);
});

it('matches known names and offers close ones', async () => {
  const t = await start(() => ({
    moves: [
      {
        answer: {
          a11y: 'Guess a country',
          known: ['North Korea', 'South Korea', 'Peru'],
          move: ['go', MINI_INPUT],
        },
      },
    ],
  }));
  await t.play('peru');
  await t.say('Korea');
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['North Korea', 'South Korea'] });
  await t.say('second');
  expect(t.said()).toEqual(['Peru', 'South Korea']);
  await t.say('banana');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Say your answer' });
  expect(t.asks).toEqual([]);
});

it('reads numbers, spans, and letters', async () => {
  const t = await start(() => ({
    moves: [
      { answer: { kind: 'number', a11y: 'Bid', max: 1e7, move: ['go', MINI_INPUT] } },
      { answer: { kind: 'span', a11y: 'Estimate', move: ['go', MINI_INPUT] } },
      { answer: { kind: 'letter', a11y: 'Pick a letter', move: ['go', MINI_INPUT] } },
    ],
  }));
  await t.play('2.5 million');
  await t.play('between 20 and 50');
  await t.play('bee');
  expect(t.said()).toEqual([2.5e6, [20, 50], 'b']);
  await t.say('20 million');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Say 10,000,000 or less' });
});

it('waits to be asked when several answers share a kind', async () => {
  const t = await start(() => ({
    moves: [
      { answer: { words: 1, a11y: 'First clue', lead: ['first'], move: ['go', [1, MINI_INPUT]] } },
      { answer: { words: 1, a11y: 'Second clue', move: ['go', [2, MINI_INPUT]] } },
    ],
  }));
  await t.play('first tree');
  await t.say('second clue');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Say your answer' });
  await t.play('leaves');
  expect(t.said()).toEqual([
    [1, 'tree'],
    [2, 'leaves'],
  ]);
});

it('resolves answers in the game', async () => {
  const t = await start(() => ({
    moves: [
      skip,
      {
        answer: {
          a11y: 'Spell a word',
          words: 1,
          resolve: (w: string) => {
            if (w === 'zzz') refuse("Can't spell zzz");
            if (w === 'later') return null;
            if (w === 'two')
              return [1, 2, 3, 4].map((i) => ({ move: ['go', i], a11y: `Way ${i}` }));
            return { move: ['go', w], a11y: `Spell ${w}`, news: `Found ${w}` };
          },
        },
      },
    ],
  }));
  await t.play('cat');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Found cat' });
  await t.say('zzz');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: "Can't spell zzz" });
  await t.say('two');
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['Way 1', 'Way 2', 'Way 3'] });
  await t.say('cancel');
  expect(t.asks).toEqual([]);
  await t.say('later');
  expect(t.asks).toHaveLength(1);
  expect(await answerMini(t.rules, t.host.match, t.host.match.state, 0, '0', 'dog')).toMatchObject({
    ok: true,
    results: [{ move: ['go', 'dog'], label: 'Spell dog' }],
  });
});

it('builds a move step by step in a draft', async () => {
  const t = await start((_, ctx) => {
    const d: string[] = ctx.draft ?? [];
    return {
      draft: { name: 'plan' },
      moves: [
        { to: 'menu', label: 'Add salt', draft: [...d, 'salt'], quick: true, news: 'Salt added' },
        { answer: { words: 1, a11y: 'Add spice', draft: [...d, MINI_INPUT], news: 'Spice added' } },
        ...(d.length ? [{ to: 'menu', label: 'Cook', move: ['go', d] as [string, any] }] : []),
      ],
    };
  });
  await t.say('add salt');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Salt added' });
  await t.play('cumin');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Spice added' });
  await t.play('cook');
  expect(t.said()).toEqual([['salt', 'cumin']]);
});

it('takes drafts from free input in ordinary views', async () => {
  const t = await start((_, ctx) => {
    const d = ctx.draft ?? {};
    return {
      draft: { name: 'plan' },
      parts: [
        {
          id: 'n',
          choices: {
            items: [],
            range: {
              min: 0,
              max: 100,
              draft: { ...d, n: MINI_INPUT },
              news: 'Number set',
              a11y: 'Set number',
            },
          },
        },
        { id: 'c', choices: { items: [{ label: 'Red' }, { label: 'Blue' }, { label: 'Green' }] } },
      ],
      moves: [
        {
          pick: {
            from: ['c:0', 'c:1', 'c:2'],
            max: 2,
            draft: { ...d, c: MINI_INPUT },
            news: 'Colors set',
            a11y: 'Choose colors',
          },
        },
        { to: 'menu', label: 'Send', move: ['go', d] },
      ],
    };
  }, false);
  await t.play('42');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Number set' });
  await t.play('red and blue');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Colors set' });
  await t.play('send');
  expect(t.said()).toEqual([{ n: 42, c: [0, 1] }]);
});

it('asks areas in order', async () => {
  const view = (): MiniView => ({
    cues: { board: { rows: 3, cols: 3 } },
    moves: [
      skip,
      { to: 'menu', label: 'Left', move: ['go', 'l'] },
      { to: 'menu', label: 'Right', move: ['go', 'r'] },
      {
        answer: {
          kind: 'custom',
          reader: 'board',
          a11y: 'Mark cells',
          resolve: (n: number) => ({ move: ['go', n], a11y: `Mark ${n}` }),
        },
      },
    ],
  });
  area.choices = (_, list, cues) =>
    cues
      ? [
          ...list.filter((c) => c.label !== 'Left' && c.label !== 'Right'),
          {
            label: 'Turn',
            text: 'Turn',
            icon: 'move',
            names: ['turn'],
            next: {
              area: {
                area: 'board',
                hint: 'Which way?',
                among: list.filter((c) => c.label === 'Left' || c.label === 'Right'),
              },
            },
          },
        ]
      : list;
  area.follow = (_, h) => (h.heard === 'port' ? { go: h.list[0] } : null);
  area.read = (h) =>
    h.heard === 'size'
      ? { say: `Size ${(h.cues as any).rows}` }
      : h.heard === 'skip then left'
        ? { go: { ...h.list[0], afterward: 'turn' } }
        : null;
  area.value = (heard) => (/^cells (\d)$/.exec(heard) ? Number(heard.slice(6)) : null);
  area.fallback = (h) => (h.heard === 'whatever' ? { go: h.list[0] } : null);
  area.shortlist = (list) => list.slice(0, 1);
  const t = await start(view);
  await t.say('size');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Size 3' });
  await t.say('turn');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Which way?' });
  await t.play('port');
  await t.say('turn');
  await t.play('right');
  await t.play('cells 4');
  await t.play('whatever');
  await t.play('skip then left');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Which way?' });
  expect(t.said()).toEqual(['l', 'r', 4, 'skip', 'skip']);
  const m = await t.look();
  expect(within(choicesOf(m), 'x', m)).toHaveLength(1);
});

it('tries voice-only views and keeps them off widgets', async () => {
  vi.useRealTimers();
  const rules = directRules(game, undefined, undefined, undefined, {
    voiceOnly: true,
    view: (_, ctx) => ({
      prompt: ctx.voice ? 'x'.repeat(250) : 'drawn',
      parts: [{ grid: { rows: 20, cols: 20, cells: Array(400).fill(null) } }],
      moves: [
        { path: Array.from({ length: 30 }, (_, i) => i), move: ['go', 1], a11y: 'Walk' },
        { answer: { words: 1, a11y: 'Guess', move: ['go', MINI_INPUT], sample: 'secret' } },
      ],
    }),
  });
  const m = await rules.call('describe', {});
  const t = await tryMini(rules, m, { seed, day });
  expect(t).toMatchObject({ stuck: 0, gaps: [], watch: false, moves: 9 });
  expect((t.end.state as any).said).toContain('secret');
  expect(await miniListing(rules, m)).toEqual({ own: false, watch: false, voiceOnly: true });

  const bad = directRules(game, undefined, undefined, undefined, {
    voiceOnly: true,
    view: () => ({
      moves: [{ answer: { words: 1, a11y: 'Guess', move: ['go', MINI_INPUT], sample: 'bad' } }],
    }),
  });
  await expect(tryMini(bad, m, { seed, day })).rejects.toThrow(/Not that/);
  const plain = directRules(game, undefined, undefined, undefined, {
    view: () => ({ parts: [], moves: [{ answer: { move: ['go', MINI_INPUT] } }] }),
  });
  await expect(tryMini(plain, m, { seed, day })).rejects.toThrow(/voiceOnly/);
});

it('tells what came of any answer', async () => {
  const t = await start((s) => ({
    moves: [{ answer: { words: 1, a11y: 'Guess', move: ['go', MINI_INPUT] } }],
    news: s.said.length ? [{ move: ['go', MINI_INPUT], says: `${s.said.length} so far` }] : [],
  }));
  await t.play('pear');
  expect(t.c.get()).toEqual({ kind: 'done', label: '1 so far' });
});

it('tells ordinary views that voice reads them', async () => {
  const t = await start(
    (_, ctx) => ({ prompt: ctx.voice ? 'Heard' : 'Drawn', parts: [], moves: [skip] }),
    false,
  );
  expect((await t.look()).seen.prompt).toBe('Heard');
});
