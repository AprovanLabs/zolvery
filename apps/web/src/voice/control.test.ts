import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame, miniGrid, miniSheet, type Sheet, sheetPuzzle } from 'zolvery';
import {
  createLocalHost,
  describeMini,
  directRules,
  type Game,
  miniSession,
  observedMini,
} from 'zolvery/runtime';
import type { VoiceAsk, VoiceDecision } from 'zolvery/voice';
import { MINI_INPUT, type MiniView } from '../../../../packages/kit/src/mini';
import type { Chip } from './chips';
import { choicesOf, type Moment, seatNames } from './choices';
import { createControl, type Face, listed, type Setup } from './control';
import type { Hearing } from './speech';
import { thingName } from './wording';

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
  expect(t.c.get()).toMatchObject({
    list: [{ label: 'Roll' }, { label: 'Bank' }, { label: 'Resign' }],
  });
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

it('follows the choice of spoken replies without starting over', async () => {
  const said: string[] = [];
  let on = false;
  const t = await start(buttons, { say: async (x) => void said.push(x), speaks: () => on });
  const ear = t.ear();
  await t.say('cancel');
  expect(said).toEqual([]);
  expect(t.ear()).toBe(ear);
  on = true;
  await t.say('cancel');
  expect(said).toEqual(['Nothing to cancel']);
  expect(t.ear()).not.toBeNull();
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

const menu = (
  ...labels: (string | { label: string; about?: string[]; icon?: 'undo' })[]
): MiniView => ({
  parts: [{ choices: { items: labels.map((_, i) => ({ id: `b${i}`, label: `B${i}` })) } }],
  moves: labels.map((l, i) => ({ to: `choices:b${i}`, move: ['go', i], a11y: l })),
});

it('shows why a move waits for a yes, even when tapped', async () => {
  const said: string[] = [];
  const t = await start(buttons, { say: async (x) => void said.push(x), linger: 450 });
  t.will({ kind: 'ask', options: [2] });
  await t.say('I quit');
  expect(t.c.get()).toMatchObject({ kind: 'go', ms: 0, caution: 'Gives up this game' });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(t.last()).toBe('');
  expect(said.at(-1)).toBe('Resign? Gives up this game. Say yes or cancel.');
  await t.say('yes');
  expect(t.last()).toBe('"c"');
});

it('plays a single guess after twice the countdown', async () => {
  const t = await start();
  t.will({ kind: 'ask', options: [1], icon: 'score' });
  await t.say('keep them');
  expect(t.c.get()).toEqual({
    kind: 'go',
    label: 'Bank',
    heard: 'keep them',
    icon: 'score',
    ms: 3000,
    guess: true,
  });
  expect(t.c.aim()).toMatchObject({ ask: false, list: [{ label: 'Bank' }] });
  await t.say('cancel');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Cancelled' });
  await t.say('keep them');
  t.c.cancel();
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.last()).toBe('');
  await t.say('keep them');
  await vi.advanceTimersByTimeAsync(2900);
  expect(t.last()).toBe('');
  await vi.advanceTimersByTimeAsync(200);
  expect(t.last()).toBe('"b"');
  for (const yes of ['yes', 'the first one', 'bank']) {
    const u = await start();
    u.will({ kind: 'ask', options: [1] });
    await u.say('keep them');
    await u.say(yes);
    expect(u.last()).toBe('"b"');
  }
});

it('follows the chosen wait with a single guess', async () => {
  const said: string[] = [];
  const t = await start(buttons, { wait: () => 3000, say: async (x) => void said.push(x) });
  t.will({ kind: 'ask', options: [0] });
  await t.say('do the thing');
  expect(t.c.get()).toMatchObject({ kind: 'go', ms: 6000, guess: true });
  expect(said).toEqual(['Roll?']);

  const u = await start(buttons, { wait: () => 0 });
  u.will({ kind: 'ask', options: [0] });
  await u.say('do the thing');
  expect(u.c.get()).toMatchObject({ kind: 'ask', title: 'Did you mean this?', options: ['Roll'] });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(u.last()).toBe('');
  u.c.choose(0);
  await vi.advanceTimersByTimeAsync(0);
  expect(u.last()).toBe('"a"');
});

it('counts down before a guessed step or command for the app', async () => {
  const t = await start({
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
  t.will({ kind: 'ask', options: [1] });
  await t.say('I want to make an offer');
  expect(t.c.get()).toMatchObject({ kind: 'go', ms: 3000, guess: true });
  await vi.advanceTimersByTimeAsync(3100);
  expect(t.c.get()).toMatchObject({ label: 'Say a number from 0 to 500' });

  let went = 0;
  const home = {
    label: 'Open Hearts',
    text: 'Open Hearts',
    icon: 'right' as const,
    names: [],
    run: async () => {
      went++;
      return { ok: true as const };
    },
  };
  const u = await start(buttons, {
    outside: (h) => (h === 'open hearts' ? { ask: [home] } : null),
  });
  await u.say('open hearts');
  expect(u.c.get()).toMatchObject({ kind: 'go', label: 'Open Hearts', ms: 3000, guess: true });
  await vi.advanceTimersByTimeAsync(3100);
  expect(went).toBe(1);
});

it('enters a word said beside other moves', async () => {
  const t = await start({
    parts: [
      { keys: { keys: 'ETLTSRPEA', layout: 'rack' } },
      { choices: { items: [{ id: 'p', label: 'Pass' }] } },
    ],
    moves: [
      { to: 'choices:p', move: ['go', 'p'], a11y: 'Pass this turn' },
      { enter: { length: 9, min: 3, move: ['go', MINI_INPUT], a11y: 'Claim a word' } },
    ],
  });
  await t.say("I'm thinking street");
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Claim STREET' });
  expect(t.asks).toEqual([]);
  t.will({ kind: 'go', pick: 0 });
  await t.say('pass');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Pass this turn' });
  expect(t.asks).toHaveLength(1);
  await t.say('tree please');
  await t.say('yes');
  expect(t.last()).toBe('"TREE"');
});

it('picks several things at once and asks once', async () => {
  const cards = ['AS', 'AD', '3H', '7S', '9C', 'TH'] as const;
  const view: MiniView = {
    parts: [{ hand: { cards: [...cards] } }, { choices: { items: [{ id: 'ok', label: 'Play' }] } }],
    moves: [
      {
        pick: {
          from: cards.map((_, i) => i),
          min: 1,
          max: 3,
          submit: 'choices:ok',
          move: ['go', MINI_INPUT],
          a11y: 'Play cards',
        },
      },
    ],
  };
  const t = await start(view, { wait: () => 0 });
  t.will({ kind: 'go', pick: 0 });
  await t.say('play cards');
  const f = t.c.get() as Extract<Face, { kind: 'note' }>;
  expect(f.form).toBe('row');
  expect(f.list).toHaveLength(6);
  expect(f.list![5]).toMatchObject({ look: 'card', card: { rank: '10', red: true } });
  await t.say("I'll take the three");
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Chose three of hearts' });
  await t.say('and the seven and the nine');
  expect(t.c.get()).toMatchObject({ kind: 'go', ms: 0 });
  await t.say('yes');
  expect(t.last()).toBe('[2,3,4]');
  expect(t.asks).toEqual([]);

  const u = await start(view);
  await u.say('play the seven');
  await u.say("that's it");
  expect(u.c.get()).toMatchObject({ kind: 'go', label: 'Play cards: Seven of spades' });
  await u.say('cancel');
  await u.say('play two aces');
  await u.say('yes');
  expect(u.last()).toBe('[0,1]');
  expect(u.asks).toEqual([]);
});

it('leaves picks that fit several ways to the model', async () => {
  const pick = (verb: string) => ({
    pick: {
      from: [0, 1, 2],
      suggest: [],
      move: ['go', [verb, MINI_INPUT]] as [string, [string, string]],
      a11y: `${verb} cards`,
    },
  });
  const t = await start({
    parts: [{ hand: { cards: ['AS', '3H', '7S'] } }],
    moves: [pick('Burn'), pick('Sell')],
  });
  await t.say('the three and the seven');
  expect(t.asks).toHaveLength(1);
  await t.say('cancel');
  await t.say('sell the three and the seven');
  expect(t.c.get()).toMatchObject({
    kind: 'go',
    label: 'Sell cards: Three of hearts, Seven of spades',
  });
});

it('goes on arranging until everything has a place', async () => {
  const t = await start({
    parts: [
      {
        groups: {
          groups: [{ items: ['Red', 'Blue', 'Green', 'Gold'] }],
          move: ['go', MINI_INPUT],
          does: { label: 'Line up', caution: 'Locks the order' },
        },
      },
    ],
  });
  await t.say('gold and blue');
  expect(t.c.get()).toMatchObject({ kind: 'note' });
  await t.say('red then green');
  expect(t.c.get()).toMatchObject({ kind: 'go', ms: 0, caution: 'Locks the order' });
  await t.say('yes');
  expect(t.last()).toBe('[["Gold","Blue","Red","Green"]]');
});

it('finds undo under other names', async () => {
  const back = (label: string, fact: string) => ({ label, about: [fact], icon: 'undo' as const });
  const t = await start(
    menu(
      'Walk on',
      back('Go back to the start', 'takes back 2 steps'),
      back('Go back one', 'takes back 1 step'),
    ),
  );
  await t.say('undo');
  expect(t.c.get()).toMatchObject({ label: 'Go back one' });

  const u = await start(menu('Undo stone 1', 'Undo stone 2'));
  await u.say('undo');
  expect(u.asks[0].choices).toHaveLength(2);
  expect(u.c.get()).toMatchObject({ label: 'Undo stone 2' });

  const v = await start(menu(back('Undo stone 1', 'also undoes 1 later move'), 'Undo stone 2'));
  await v.say('undo');
  expect(v.c.get()).toMatchObject({ label: 'Undo stone 2' });
  expect(v.asks).toEqual([]);
});

it('names a number by its range and samples the help list', async () => {
  const t = await start({
    parts: [
      {
        choices: {
          range: {
            min: 1,
            max: 100,
            label: 'Stake {n}',
            move: ['go', MINI_INPUT],
            a11y: 'Choose a stake from 1 to 100',
          },
        },
      },
    ],
  });
  await t.say('20');
  expect(t.c.get()).toMatchObject({ label: 'Stake 20' });

  const u = await start(menu(...Array.from({ length: 9 }, (_, i) => `Move ${i}`), 'Roll'));
  await u.say('help');
  const f = u.c.get() as Extract<Face, { kind: 'note' }>;
  expect(f.list!.map((c) => c.label)).toContain('Roll');
  expect(listed(f)).toMatch(/and 4 more$/);
});

it('leaves long choices to the board when it can show them', async () => {
  const view: MiniView = {
    parts: [{ dice: { dice: [2, 3, 5] } }, { choices: { items: [{ id: 'ok', label: 'Done' }] } }],
    moves: [
      { pick: { from: [0, 1, 2], min: 2, max: 2, submit: 'choices:ok', move: ['go', MINI_INPUT] } },
    ],
  };
  const t = await start(view, { wide: () => 100, points: async () => true });
  t.will({ kind: 'go', pick: 0 });
  await t.say('begin');
  expect(t.c.get()).toMatchObject({ label: 'Choose 2', form: 'board' });
  expect(t.c.aim()).toMatchObject({ all: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.c.aim()).toBeNull();

  const u = await start(view, { wide: () => 100, points: async () => false });
  u.will({ kind: 'go', pick: 0 });
  await u.say('begin');
  expect(u.c.get()).toMatchObject({ label: 'Choose 2', form: 'open' });
  expect(u.c.aim()).toBeNull();

  const far = menu(
    'Move piece from row 6, column 1 to row 5, column 2',
    'Move piece from row 6, column 5 to row 5, column 4',
    'Roll',
  );
  const v = await start(far, { points: async () => true, linger: 100 });
  v.will({ kind: 'ask', options: [0, 1, 2] });
  await v.say('move a piece');
  expect(v.c.get()).toMatchObject({ kind: 'ask', form: 'board' });
  v.c.choose(1);
  expect(v.c.get()).toMatchObject({ form: 'board', chosen: 1 });
  await vi.advanceTimersByTimeAsync(200);
  expect(v.last()).toBe('1');

  expect(thingName('10, the King')).toBe('10 (King)');
  expect(thingName('Row 1, column 2')).toBe('Row 1, column 2');
});

async function beside(g: Game, view: (s: any, ctx: any) => MiniView) {
  const rules = directRules(g, undefined, undefined, undefined, { view });
  const m = await rules.call('describe', {});
  const host = await createLocalHost(rules, m, {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: [{ name: 'Ann', bot: null }],
  });
  const session = miniSession(host);
  const t = await start(buttons, {
    host,
    session,
    async look() {
      const { frame } = await session.look(rules, m, host.get());
      const seen = describeMini(frame, { names: ['Ann'] });
      return { frame, seen, told: seen };
    },
  });
  const play = async (words: string) => {
    await t.say(words);
    await vi.advanceTimersByTimeAsync(1600);
  };
  return { ...t, host, play };
}

it('undoes and reports checks in a puzzle', async () => {
  const g = defineGame(
    sheetPuzzle({
      name: 'Fill',
      description: 'Fill',
      make: () => ({}),
      solve: () => [1, 2, 1],
      most: 2,
    }),
  );
  const t = await beside(g, (s: Sheet) => ({
    parts: [{ choices: { items: [{ id: 'a', label: 'Fill' }] } }],
    moves: [{ to: 'choices:a', move: ['fill', [[1, 1]]], a11y: 'Fill' }],
    puzzle: miniSheet(s, { most: 2 }).puzzle,
  }));
  const cells = () => (t.host.get().state as Sheet).cells;
  await t.play('fill');
  await t.play('undo');
  expect(cells()).toEqual([0, 0, 0]);
  await t.play('fill');
  await t.play('check');
  expect(t.c.get()).toEqual({ kind: 'done', label: '1 cell is wrong' });
  expect(t.asks).toEqual([]);
});

it('tells the news of a move and keeps a lone letter capitalized', async () => {
  const g = defineGame({
    name: 'Find',
    setup: () => ({ got: [] as number[] }),
    turn: () => 0,
    moves: {
      find(s, cells: number[]) {
        s.got = cells;
      },
    },
    end: () => null,
  });
  const t = await beside(g, (s: { got: number[] }) => ({
    parts: [
      {
        choices: {
          items: ['A', 'B', 'C'].map((c, i) => ({
            id: c,
            label: c,
            a11y: `${c}, column ${i + 1}`,
          })),
        },
      },
    ],
    moves: [
      {
        pick: {
          from: [0, 1, 2],
          min: 2,
          max: 2,
          move: ['find', MINI_INPUT],
          suggest: [],
          a11y: 'Mark a word',
        },
      },
    ],
    news: s.got.length ? [{ move: ['find', s.got], says: 'Found ABC' }] : [],
  }));
  t.will({ kind: 'go', pick: 0 });
  await t.say('mark a word');
  await t.say('the first one');
  expect(t.c.get()).toMatchObject({ label: 'Chose A, column 1' });
  t.will({ kind: 'go', pick: 1 });
  await t.play('the last one');
  expect((t.host.get().state as { got: number[] }).got).toEqual([0, 2]);
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Found ABC' });
});

it('edits a draft and then plays with it', async () => {
  const g = defineGame({
    name: 'Plan',
    setup: () => ({ got: 0 }),
    turn: () => 0,
    moves: {
      go(s, n: number) {
        s.got = n;
      },
    },
    end: () => null,
  });
  const t = await beside(g, (_, { draft = 1 }) => ({
    draft: { name: 'plan' },
    parts: [
      {
        choices: {
          items: [
            { id: 'a', label: 'Raise' },
            { id: 'b', label: 'Go' },
          ],
        },
      },
    ],
    moves: [
      {
        to: 'choices:a',
        draft: draft + 1,
        news: draft === 2 ? 'The plan is at 3' : undefined,
        a11y: `Raise to ${draft + 1}`,
      },
      { to: 'choices:b', move: ['go', draft], a11y: `Go with ${draft}` },
    ],
  }));
  await t.play('raise to 2');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'Raised to 2' });
  await t.play('raise to 3');
  expect(t.c.get()).toEqual({ kind: 'done', label: 'The plan is at 3' });
  await t.play('go with 3');
  expect((t.host.get().state as { got: number }).got).toBe(3);
  expect(t.asks).toEqual([]);
});

it('sends seat names for the names a player says', async () => {
  const t = await start();
  await t.say("take Sam's points");
  expect(t.asks[0].heard).toBe("take Player 2's points");
  expect(t.c.get()).toMatchObject({ kind: 'go', heard: "take Sam's points" });
});

const grid = (n: number): MiniView => ({
  parts: [
    miniGrid(n, n, () => ({ text: '' })),
    { choices: { items: [{ id: 'h', label: 'Hint' }] } },
  ],
  moves: [
    { to: 'choices:h', move: ['go', 'h'], a11y: 'Get a hint' },
    ...Array.from({ length: n * n * 4 }, (_, i) => {
      const cell = Math.floor(i / 4);
      return {
        to: cell,
        move: ['go', i] as [string, number],
        label: `${(i % 4) + 1}`,
        a11y: `Put ${(i % 4) + 1} in row ${Math.floor(cell / n) + 1}, column ${(cell % n) + 1}`,
      };
    }),
  ],
});

it('fills cells of a grid without the model', async () => {
  const t = await start(grid(4));
  await t.say('put three in row two column four');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Put 3 in row 2, column 4' });
  await t.say('cancel');
  await t.say('row 3 column 1');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Which number in row 3, column 1?' });
  expect(t.c.aim()?.list[0].touch?.targets).toEqual([8]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.c.get()).toMatchObject({ kind: 'idle', note: 'Which number in row 3, column 1?' });
  expect(t.c.aim()?.list[0].touch?.targets).toEqual([8]);
  await t.say('two');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Put 2 in row 3, column 1' });
  await t.say('cancel');
  expect(t.c.aim()).toBeNull();
  await t.say('9 in row 3 column 1');
  expect(t.c.get()).toMatchObject({ kind: 'note', shake: true });
  expect(t.asks).toEqual([]);

  await t.say('help');
  const list = (t.c.get() as { list: Chip[] }).list.map((c) => c.label);
  expect(list).toContain('Get a hint');
  const cells = list.filter((l) => l.startsWith('Put')).map((l) => l.slice(9));
  expect(new Set(cells).size).toBe(cells.length);
  expect(t.c.get()).toMatchObject({ more: 59 });

  await t.say('four in the bottom right corner');
  expect(t.asks[0].choices.length).toBeLessThan(30);
  expect(t.asks[0].choices[0]).toMatch(/^Get a hint/);
  expect(t.asks[0].choices.some((c) => c.startsWith('Put 4 in row 4, column 4'))).toBe(true);
});

it('picks two cells said together, even across overlapping picks', async () => {
  const all = Array.from({ length: 16 }, (_, i) => i);
  const pick = (from: number[], label: string) => ({
    pick: {
      from,
      min: 2,
      max: 2,
      suggest: [],
      move: ['go', MINI_INPUT] as [string, string],
      a11y: label,
    },
  });
  const t = await start({
    parts: [miniGrid(4, 4, (_, r, c) => ({ text: 'Q', a11y: `Q, row ${r + 1}, column ${c + 1}` }))],
    moves: [pick(all.slice(0, 12), 'Mark a word above'), pick(all.slice(4), 'Mark a word below')],
  });
  await t.say('help');
  expect((t.c.get() as { list: Chip[] }).list.map((c) => c.label)).toEqual([
    expect.stringMatching(/^Row \d, column \d to row/),
  ]);
  await t.say('row 2 column 1 to row 3 column 4');
  expect(t.c.get()).toMatchObject({ kind: 'go' });
  await t.say('cancel');
  await t.say('row 2 column 2');
  await t.say('row 4 column 2');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: expect.stringContaining('below') });
  await t.say('yes');
  expect(t.last()).toBe('[5,13]');
  expect(t.asks).toEqual([]);
});

it('opens the free pick when its name is shared with offered sets', async () => {
  const t = await start({
    parts: [{ hand: { cards: ['AS', '3H', '7S', '9C'] } }],
    moves: [
      {
        pick: {
          from: [0, 1, 2, 3],
          min: 2,
          max: 2,
          suggest: [
            { set: [0, 1], a11y: { label: 'Pass the first two', aliases: ['pass cards'] } },
          ],
          move: ['go', MINI_INPUT],
          a11y: { label: 'Pass two cards left', aliases: ['pass cards'] },
        },
      },
    ],
  });
  await t.say('pass cards');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Choose 2' });
  t.c.cancel();
  await t.say('I want to choose which cards to pass');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: 'Choose 2' });
  t.c.cancel();
  await t.say('give away the seven of spades and the nine of clubs');
  await t.say('yes');
  expect(t.last()).toBe('[2,3]');
  expect(t.asks).toEqual([]);
});

it('steps between clues and asks about doubtful words', async () => {
  const g = defineGame({
    name: 'Clues',
    setup: () => ({ k: 1, got: '' }),
    turn: () => 0,
    moves: {
      answer(s, [k, w]: [number, string?]) {
        s.k = k;
        if (w) s.got = w;
      },
    },
    end: () => null,
  });
  const t = await beside(g, (s) => ({
    parts: [
      { keys: { layout: 'letters' } },
      { choices: { items: [1, 2, 3].map((k) => ({ id: `c${k}`, label: `${k}` })) } },
    ],
    moves: [
      {
        enter: {
          length: 4,
          move: ['answer', [s.k, MINI_INPUT]],
          a11y: `Enter the answer to ${s.k} Across`,
        },
      },
      ...[1, 2, 3]
        .filter((k) => k !== s.k)
        .map((k) => ({
          to: `choices:c${k}`,
          move: ['answer', [k]] as [string, number[]],
          a11y: {
            label: `Choose ${k} Across`,
            icon: 'choose' as const,
            aliases: [k === (s.k % 3) + 1 ? 'next clue' : 'previous clue'],
          },
        })),
    ],
  }));
  const state = () => t.host.get().state as { k: number; got: string };
  await t.play('skip');
  expect(state().k).toBe(2);
  await t.play('back');
  expect(state().k).toBe(1);
  await t.play('go back');
  expect(state().k).toBe(3);
  await t.say('sure');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Enter SURE', guess: true });
  t.c.cancel();
  for (const w of ['stop', 'nope', 'undo']) {
    await t.say(w);
    expect(t.c.get()).toMatchObject({ kind: 'ask', options: [`Enter ${w.toUpperCase()}`] });
    t.c.cancel();
  }
  await t.say('help');
  expect((t.c.get() as { list: Chip[] }).list[0].label).toBe('Enter help');
  await t.play('two across is raft');
  expect(state().k).toBe(2);
  await vi.advanceTimersByTimeAsync(1600);
  expect(state().got).toBe('RAFT');
  await t.say('mute');
  expect(t.c.get()).toEqual({ kind: 'paused', tip: 'To enter it, say “enter mute”' });
  expect(t.asks).toEqual([]);
});

const ASIDE: VoiceDecision = { kind: 'miss', aside: true };
const TALK = 'babe can you grab the door';
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A decider whose answers wait to be given. */
function slow() {
  const waiting: ((d: VoiceDecision) => void)[] = [];
  return {
    waiting,
    decide: () => new Promise<VoiceDecision>((ok) => void waiting.push(ok)),
    answer: async (d: VoiceDecision) => {
      waiting.shift()!(d);
      await pass(0);
    },
  };
}

it('lets talk in the room pass quietly', async () => {
  const said: string[] = [];
  const t = await start(buttons, { say: async (x) => void said.push(x) });
  t.will(ASIDE);
  t.ear()!.partial('babe can');
  await t.say(TALK);
  expect(t.c.get()).toEqual({ kind: 'idle', note: undefined });
  expect(said).toEqual([]);
  await t.say('roll twice more');
  expect(t.c.get()).toMatchObject({ kind: 'note', label: "That move isn't available" });

  const once = await start(buttons, { once: () => true });
  once.will(ASIDE);
  await once.say(TALK);
  expect(once.c.get()).toMatchObject({ kind: 'note', shake: true });
  const typed = await start(buttons, { recognizer: null });
  typed.will(ASIDE);
  await typed.say(TALK);
  expect(typed.c.get()).toMatchObject({ kind: 'note', shake: true });
});

it('keeps a waiting move through other talk', async () => {
  const d = slow();
  const t = await start(buttons, { decide: d.decide });
  await t.say('roll');
  t.ear()!.partial('babe');
  await t.say(TALK);
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Roll', held: true });
  await t.say('and more talk');
  expect(d.waiting).toHaveLength(1);
  await d.answer(ASIDE);
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Roll' });
  expect(t.c.get()).not.toHaveProperty('held');
  expect(t.c.aim()).toMatchObject({ list: [{ label: 'Roll' }] });
  await t.say('oh dear me');
  await d.answer({ kind: 'ask', options: [1, 2] });
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Roll' });
  await t.say('actually keep my points');
  await d.answer({ kind: 'go', pick: 1 });
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Bank' });
  await t.say(TALK);
  await t.say('cancel');
  expect(t.c.get()).toMatchObject({ label: 'Cancelled' });
  await d.answer({ kind: 'go', pick: 0 });
  expect(t.c.get()).toMatchObject({ label: 'Cancelled' });
  await t.say('roll');
  await t.say(TALK);
  await d.answer({ kind: 'miss' });
  await pass(1600);
  expect(t.last()).toBe('"a"');
});

it('holds one countdown only so long', async () => {
  const t = await start();
  await t.say('roll');
  for (let i = 0; i < 5; i++) {
    t.ear()?.partial(`and then ${i}`);
    await pass(1000);
  }
  expect(t.c.get()).not.toHaveProperty('held');
  await pass(600);
  expect(t.last()).toBe('"a"');
});

it('keeps a question open through other talk', async () => {
  const t = await start(buttons, { linger: 450 });
  t.will({ kind: 'ask', options: [0, 1] });
  await t.say('do the thing');
  t.will(ASIDE);
  await t.say(TALK);
  expect(t.asks).toHaveLength(2);
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['Roll', 'Bank'] });
  t.will({ kind: 'miss' });
  await t.say('move along');
  expect(t.asks).toHaveLength(4);
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['Roll', 'Bank'] });
  await t.say('the second one');
  await pass(500);
  expect(t.last()).toBe('"b"');

  const d = slow();
  const u = await start(buttons, { decide: d.decide, linger: 450 });
  await u.say('do the thing');
  await d.answer({ kind: 'ask', options: [0, 1] });
  await u.say(TALK);
  u.c.choose(0);
  await d.answer({ kind: 'go', pick: 1 });
  await pass(500);
  expect(u.last()).toBe('"a"');
});

it('listens mostly for moves in a noisy room', async () => {
  const t = await start();
  t.will(ASIDE);
  for (let i = 0; i < 3; i++) await t.say(TALK);
  expect(t.c.get().kind).toBe('idle');
  await t.say(TALK);
  expect(t.c.get()).toMatchObject({
    kind: 'note',
    label: 'Lots of background talk',
    tip: expect.stringMatching(/Tap to talk/),
  });
  await pass(5000);
  expect(t.c.get()).toEqual({ kind: 'idle', note: 'Listening for moves' });
  t.ear()!.partial('babe can');
  expect(t.c.get().kind).toBe('idle');
  await t.say(TALK);
  expect(t.asks).toHaveLength(4);
  t.ear()!.partial('roll the');
  expect(t.c.get().kind).toBe('hear');
  await t.say('roll the window down');
  expect(t.asks).toHaveLength(5);
  expect(t.c.get().kind).toBe('idle');
  await pass(30_000);
  t.will({ kind: 'ask', options: [0, 1] });
  await t.say(TALK);
  expect(t.asks).toHaveLength(6);
  expect(t.c.get().kind).toBe('idle');

  // A move ends it.
  await t.say('roll');
  await t.say('cancel');
  await pass(2000);
  expect(t.c.get()).toEqual({ kind: 'idle', note: undefined });
  t.will(ASIDE);
  await t.say(TALK);
  expect(t.asks).toHaveLength(7);
});

it('pauses in a noisy room when nobody plays', async () => {
  const t = await start();
  t.will(ASIDE);
  for (let i = 0; i < 4; i++) await t.say(TALK);
  for (let i = 0; i < 3; i++) await t.host.move(['go', i]);
  await pass(6000);
  await t.say(TALK);
  expect(t.c.get()).toEqual({ kind: 'idle', note: 'Game over' });
  for (let i = 0; i < 18; i++) {
    t.ear()?.partial('and so');
    if (t.ear()) await t.say(TALK);
    await pass(10_000);
  }
  expect(t.c.get()).toEqual({ kind: 'paused', why: 'Paused after a quiet while' });
  t.c.start();
  await t.say(TALK);
  expect(t.c.get()).toMatchObject({ label: 'The game is over' });
});

it('asks before entries that could be talk in a noisy room', async () => {
  const t = await start({
    parts: [{ keys: { keys: '0123456789' } }],
    moves: [{ enter: { length: 3, move: ['go', MINI_INPUT], a11y: 'Guess' } }],
  });
  for (let i = 0; i < 4; i++) await t.say(TALK);
  expect(t.c.get()).toMatchObject({ label: 'Lots of background talk' });
  await t.say('we met at gate 123');
  expect(t.c.get()).toMatchObject({ kind: 'ask', options: ['Guess 123'] });
  await pass(5000);
  expect(t.last()).toBe('');
  await t.say('456');
  expect(t.c.get()).toMatchObject({ kind: 'go', label: 'Guess 456' });
});
