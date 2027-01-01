import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery';
import { createLocalHost, describeMini, directRules, observedMini } from 'zolvery/runtime';
import type { VoiceAsk, VoiceDecision } from 'zolvery/voice';
import { MINI_INPUT, type MiniView } from '../../../../packages/kit/src/mini';
import { choicesOf, type Moment, seatNames } from './choices';
import { createControl, type Setup } from './control';
import type { Hearing } from './speech';

const game = defineGame({
  name: 'Count',
  seats: [2, 2],
  setup: () => ({ n: 0, last: '' }),
  turn: (s) => s.n % 2,
  moves: {
    go(s, x: unknown) {
      s.n++;
      s.last = JSON.stringify(x ?? null);
    },
  },
  end: (s) => (s.n >= 3 ? { winners: [0] } : null),
});

const buttons: MiniView = {
  parts: [
    {
      choices: {
        items: [
          { id: 'a', label: 'Roll' },
          { id: 'b', label: 'Bank' },
          { id: 'c', label: 'Resign' },
        ],
      },
    },
  ],
  moves: [
    { to: 'choices:a', move: ['go', 'a'], a11y: { label: 'Roll', about: ['ahead of {1}'] } },
    { to: 'choices:b', move: ['go', 'b'] },
    { to: 'choices:c', move: ['go', 'c'] },
  ],
};

async function start(view: MiniView = buttons, more: Partial<Setup> = {}) {
  const rules = directRules(game, undefined, undefined, undefined, { view: () => view });
  const m = await rules.call('describe', {});
  const host = await createLocalHost(rules, m, {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: [
      { name: 'Ann', bot: null },
      { name: 'Sam', bot: null },
    ],
  });
  const asks: VoiceAsk[] = [];
  let answer: VoiceDecision | Error = { kind: 'go', pick: 1, icon: 'score' };
  let ear: Hearing | null = null;
  const c = createControl({
    host,
    game: 'Count',
    async look() {
      const seen = host.get();
      const { frame } = await observedMini(rules, m, seen);
      return {
        frame,
        seen: describeMini(frame, { names: ['Ann', 'Sam'] }),
        told: describeMini(frame, { names: seatNames(2), people: true }),
      };
    },
    async decide(ask) {
      asks.push(ask);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    recognizer: {
      listen(to) {
        ear = to;
        return () => {
          ear = null;
        };
      },
    },
    wait: () => 1500,
    once: () => false,
    over: (e) => (e as Error).message === 'Enough for today',
    explain: (e) => (e as Error).message,
    ...more,
  });
  c.start();
  await vi.advanceTimersByTimeAsync(0);
  return {
    c,
    host,
    asks,
    ear: () => ear,
    last: () => (host.match.state as { last: string }).last,
    will: (d: VoiceDecision | Error) => {
      answer = d;
    },
    say: async (t: string) => {
      if (ear) ear.final(t);
      else c.hear(t);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('plays after the countdown and keeps names from the model', async () => {
  const t = await start();
  expect(t.c.get()).toEqual({ kind: 'idle', note: undefined });
  await t.say('keep my points');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Bank', icon: 'score', ms: 1500 });
  expect(JSON.stringify(t.asks)).not.toMatch(/Ann|Sam/);
  await vi.advanceTimersByTimeAsync(1400);
  expect(t.last()).toBe('');
  await vi.advanceTimersByTimeAsync(200);
  expect(t.last()).toBe('"b"');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Banked' });
});

it('handles fixed words without the model', async () => {
  const t = await start();
  await t.say('roll');
  t.ear()!.partial('can');
  expect(t.c.get()).toMatchObject({ kind: 'go', held: true });
  await vi.advanceTimersByTimeAsync(2000);
  await t.say('cancel');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Cancelled' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.last()).toBe('');
  for (const w of ['cancel', 'yes', 'undo', 'what can I say']) await t.say(w);
  expect(t.c.get()).toMatchObject({ list: ['Roll', 'Bank', 'Resign'] });
  await t.say('roll');
  await t.say('yes');
  expect(t.last()).toBe('"a"');
  await t.say('stop listening');
  expect(t.c.get()).toEqual({ kind: 'paused' });
  expect(t.ear()).toBeNull();
  expect(t.asks).toEqual([]);
});

it('asks which one and confirms final moves', async () => {
  const t = await start();
  t.will({ kind: 'ask', options: [0, 2] });
  await t.say('do the thing');
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['Roll', 'Resign'] });
  await t.say('the second one');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Resign', ms: 0 });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(t.last()).toBe('');
  t.c.cancel();
  await t.say('do the thing');
  t.c.choose(0);
  await vi.advanceTimersByTimeAsync(0);
  expect(t.last()).toBe('"a"');
});

it('drops a waiting move when the game moves on', async () => {
  const t = await start();
  await t.say('roll');
  await t.host.move(['go', 'hand']);
  await vi.advanceTimersByTimeAsync(3000);
  expect(t.last()).toBe('"hand"');
});

it('reports misses and failures', async () => {
  const t = await start();
  t.will({ kind: 'miss' });
  await t.say('banana');
  expect(t.c.get()).toMatchObject({ kind: 'note', shake: true });
  t.will(new Error('Try again'));
  await t.say('banana');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Try again' });
  t.will(new Error('Enough for today'));
  await t.say('banana');
  expect(t.c.get()).toEqual({ kind: 'paused', why: 'Enough for today' });
  t.c.start();
  t.ear()!.stopped('blocked');
  expect(t.c.get()).toMatchObject({ kind: 'paused', why: expect.stringMatching(/microphone/) });
});

it('listens once in tap to talk and starts again after the end', async () => {
  const again = vi.fn();
  const t = await start(buttons, { once: () => true, again });
  await t.say('roll');
  await t.say('yes');
  expect(t.ear()).toBeNull();
  await t.host.move(['go', 1]);
  await t.host.move(['go', 2]);
  t.c.start();
  await t.say('play again');
  expect(again).toHaveBeenCalledOnce();
});

it('enters digits and numbers directly', async () => {
  const t = await start({
    parts: [{ keys: { keys: '0123456789' } }],
    moves: [{ enter: { length: 3, move: ['go', MINI_INPUT], a11y: 'Guess' } }],
  });
  expect(t.c.get()).toEqual({ kind: 'idle', note: 'Say 3 digits' });
  await t.say('one two three');
  await t.say('yes');
  expect(t.last()).toBe('"123"');
  expect(t.asks).toEqual([]);

  const b = await start({
    parts: [
      {
        choices: {
          items: [{ id: 'p', label: 'Pass' }],
          range: { min: 0, max: 500, step: 5, label: 'Bid {n}', move: ['go', MINI_INPUT] },
        },
      },
    ],
    moves: [{ to: 'choices:p', move: ['go', 'p'] }],
  });
  await b.say('I want to make an offer');
  expect(b.c.get()).toMatchObject({ label: 'Say a number from 0 to 500' });
  await b.say('forty five');
  expect(b.c.get()).toMatchObject({ kind: 'go', label: 'Bid 45' });
  await b.say('yes');
  expect(b.last()).toBe('45');
});

it('picks several things in turn', async () => {
  const t = await start({
    parts: [{ dice: { dice: [2, 3, 5] } }, { choices: { items: [{ id: 'ok', label: 'Keep' }] } }],
    moves: [
      { pick: { from: [0, 1, 2], min: 1, max: 3, submit: 'choices:ok', move: ['go', MINI_INPUT] } },
    ],
  });
  t.will({ kind: 'go', pick: 0 });
  await t.say('hold some dice');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Choose up to 3' });
  await t.say('the first die');
  expect(t.c.get().kind).toBe('note');
  expect(t.c.get()).toMatchObject({ label: 'Chose die showing 2' });
  await t.say('done');
  await t.say('yes');
  expect(t.last()).toBe('[0]');
});

it('shortens labels worked out from a board', () => {
  const act = (label: string, n = 2) => ({
    kind: 'move',
    label,
    guessed: true,
    targets: Array.from({ length: n }, (_, i) => i),
    move: ['go', label],
  });
  const d = {
    status: '',
    sides: [],
    groups: [],
    actions: [
      act('Move E2, white pawn to E4'),
      act('Move D4, white pawn to E5, black pawn'),
      act('Move B1, white knight to D2'),
      act('Move F3, white knight to D2'),
      act('Play row 3, column 4, empty', 1),
    ],
  };
  const list = choicesOf({ frame: {}, seen: d, told: d } as unknown as Moment);
  expect(list.map((c) => c.label)).toEqual([
    'Pawn to e4',
    'Pawn takes e5',
    'Knight to d2 from b1',
    'Knight to d2 from f3',
    'Play row 3, column 4',
  ]);
});

it('says what to point out on the board', async () => {
  const t = await start(buttons, { linger: 450 });
  expect(t.c.aim()).toBeNull();
  await t.say('roll');
  expect(t.c.aim()).toMatchObject({
    ask: false,
    list: [{ label: 'Roll', touch: { targets: [0] } }],
  });
  await t.say('cancel');
  expect(t.c.aim()).toBeNull();
  t.will({ kind: 'ask', options: [0, 1] });
  await t.say('do the thing');
  const list = t.c.aim()!.list;
  expect(t.c.aim()).toMatchObject({ ask: true });
  await t.say('the second one');
  expect(t.c.get()).toMatchObject({ kind: 'ask', chosen: 1 });
  t.c.choose(0);
  await vi.advanceTimersByTimeAsync(400);
  expect(t.last()).toBe('');
  await vi.advanceTimersByTimeAsync(100);
  expect(t.last()).toBe('"b"');
  expect(t.c.aim()).toEqual({ list, ask: true, played: 1 });
});
