import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { catalogWords } from 'zolvery/browse';
import type { GameSummary } from 'zolvery/platform';
import type { MatchHost, Observation } from 'zolvery/runtime';
import { NAVIGATING, type VoiceAsk, type VoiceDecision } from 'zolvery/voice';
import { createControl, type Setup } from '../control';
import type { Hearing } from '../speech';
import { catalogOf } from './catalog';
import { alsoFor, readingOf, type Screen, type Target } from './read';

const game = (name: string, category: string, more: Partial<GameSummary> = {}) =>
  ({
    slug: name.toLowerCase().replace(/ /g, '-'),
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    manifest: {
      name,
      description: 'Race your pieces home.',
      seats: { min: 2, max: 4 },
      daily: null,
      boards: [],
    },
    meta: { category, tags: [] },
    ...more,
  }) as unknown as GameSummary;

const GAMES = [
  game('Chess', 'board'),
  game('Royal Game of Ur', 'board'),
  game('Hearts', 'cards'),
  game('Spades', 'cards'),
  game('Sourcomb', 'word'),
];

let did: string[];
const t = (name: string, more: Partial<Target> = {}): Target => ({
  name,
  kind: 'button',
  also: alsoFor(name),
  open: true,
  seen: true,
  press: () => void did.push(name),
  ...more,
});

async function start(more: Partial<Screen> = {}, setup: Partial<Setup> = {}) {
  const screen: Screen = {
    about: 'The home page',
    layer: false,
    targets: [
      t('Chess', { kind: 'link', game: 'chess', to: '/play/chess' }),
      t('Favorite Chess', { minor: true, on: false }),
      t('Start game', { main: true }),
      t('Ranked', { kind: 'switch', on: true }),
      t('Difficulty', {
        kind: 'menu',
        value: 'Easy',
        menu: { labels: ['Easy', 'Hard'], choose: (i) => void did.push(`pick ${i}`) },
      }),
      t('Rounds', { kind: 'number', range: [1, 9], enter: (n) => void did.push(`rounds ${n}`) }),
      t('Fast', { kind: 'option', group: 'Speed', on: false }),
      t('Invite Wilhelmina', { open: false }),
      t('Sign out', { caution: 'Say yes to go ahead' }),
      t('Delete account', { refuse: 'Do that one yourself' }),
      t('Your name', { kind: 'text' }),
    ],
    places: [
      { name: 'Home', to: '/' },
      { name: 'Settings', to: '/account', also: ['account'] },
    ],
    catalog: catalogOf(GAMES),
    go: (to) => void did.push(to),
    back: () => !!did.push('back'),
    close: () => void did.push('close'),
    scroll: (w) => w !== 'up' && !!did.push(w),
    browsing: true,
    searches: true,
    search: (q) => void did.push(`?${q}`),
    ...more,
  };
  const r = readingOf(screen);
  const seen: Observation = {
    state: null,
    me: 0,
    seats: [],
    turn: [0],
    result: null,
    settings: {},
    day: '',
    seq: 0,
  };
  const host: MatchHost = { get: () => seen, subscribe: () => () => {}, move: r.run, close() {} };
  const asks: VoiceAsk[] = [];
  let answer: VoiceDecision = { kind: 'go', pick: 0 };
  let ear: Hearing | null = null;
  const c = createControl({
    host,
    game: 'Zolvery',
    words: { miss: 'Missed', moved: 'Moved', say: 'Say', none: 'None' },
    look: async () => r.moment,
    decide: async (a) => {
      asks.push(a);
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
    wait: () => 1000,
    once: () => false,
    over: () => false,
    explain: String,
    ...setup,
  });
  c.start();
  await vi.advanceTimersByTimeAsync(0);
  const hear = async (s: string) => {
    if (ear) ear.final(s);
    else c.hear(s);
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    c,
    r,
    asks,
    hear,
    will: (d: VoiceDecision) => {
      answer = d;
    },
    say: async (s: string) => {
      await hear(s);
      await vi.advanceTimersByTimeAsync(1100);
      return did.at(-1);
    },
  };
}

beforeEach(() => {
  did = [];
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

it('understands everyday commands without the model', async () => {
  const v = await start();
  const cases: [string, string][] = [
    ['Chess', 'Chess'],
    ['open chess please', 'Chess'],
    ['favorite chess', 'Favorite Chess'],
    ["let's start", 'Start game'],
    ['begin', 'Start game'],
    ['turn off ranked', 'Ranked'],
    ['difficulty', 'Difficulty'],
    ['set difficulty to hard', 'pick 1'],
    ['easy', 'pick 0'],
    ['hard difficulty', 'pick 1'],
    ['set rounds to 5', 'rounds 5'],
    ['set speed to fast', 'Fast'],
    ['take me to settings', '/account'],
    ['go home', '/'],
    ['go back', 'back'],
    ['back', 'back'],
    ['scroll down', 'down'],
    ['scroll to the top', 'top'],
    ['play hearts', '/play/hearts'],
    ['I want to play spades', '/play/spades'],
    ['show me card games', '/browse/cards'],
    ['board games', '/browse/board'],
    ['show all games', '/?all=1'],
    ['search for race', '?race'],
    ['search for games for four players', '?4 players'],
  ];
  for (const [said, want] of cases) expect([said, await v.say(said)]).toEqual([said, want]);
  expect(v.asks).toEqual([]);
});

it('prefers the main action and stays put off the catalog', async () => {
  const v = await start({
    browsing: false,
    targets: [t("Play today's game", { main: true }), t('Start game')],
  });
  expect(await v.say('play')).toBe("Play today's game");
  expect(v.r.read('3 players')).toBeNull();
  expect(v.r.read('hearts')).toMatchObject({ ask: [{ label: 'Open Hearts' }] });
  await v.hear('hearts');
  expect(v.c.get()).toMatchObject({ kind: 'go', label: 'Open Hearts', ms: 2000, guess: true });
  await vi.advanceTimersByTimeAsync(2100);
  expect(did.at(-1)).toBe('/play/hearts');
  did = [];
  expect(await v.say('play hearts')).toBe('/play/hearts');
});

it('asks what to search for and keeps unknown words out', async () => {
  const v = await start();
  await v.hear('search');
  expect(v.c.get()).toMatchObject({ kind: 'note', label: 'What should I look for?' });
  expect(await v.say('pieces')).toBe('?pieces');
  await v.hear('search for my secret diary');
  expect(v.c.get()).toMatchObject({ kind: 'note', label: 'No games match that' });
  expect(did).toEqual(['?pieces']);
  expect(catalogWords(GAMES, 'Royal game of UR!')).toBe('Royal Game of Ur');
  expect(catalogWords(GAMES, 'tabletop')).toBe('Board');
  expect(catalogWords([game('Mine', 'word', { ownerId: 'x' })], 'mine')).toBeNull();
});

it('numbers the controls in view', async () => {
  const w = await start({ targets: [t('Numbers', { kind: 'link' })] });
  expect(w.r.read('show numbers')).toMatchObject({ go: { label: 'Show numbers' } });
  const v = await start();
  await v.hear('show numbers');
  expect(v.c.aim()).toMatchObject({ numbered: true });
  expect(v.c.aim()!.list).toHaveLength(10);
  await v.say('scroll down');
  expect(v.c.aim()).toMatchObject({ numbered: true });
  expect(await v.say('three')).toBe('Start game');
  expect(v.c.aim()?.numbered).toBeUndefined();
});

it('takes a number for a field', async () => {
  const v = await start();
  await v.hear('rounds');
  await v.hear('12');
  expect(v.c.get()).toMatchObject({ label: 'Say a number from 1 to 9' });
  expect(await v.say('seven')).toBe('rounds 7');
});

it('guards risky and typed controls', async () => {
  const v = await start();
  await v.say('sign out');
  expect(v.c.get()).toMatchObject({ kind: 'go', ms: 0 });
  expect(did).toEqual([]);
  await v.hear('yes');
  expect(did).toEqual(['Sign out']);
  await v.hear('delete account');
  expect(v.c.get()).toMatchObject({ label: 'Do that one yourself' });
  await v.hear('your name');
  expect(v.c.get()).toMatchObject({ label: 'Type that in yourself' });
  await v.hear('turn on ranked');
  expect(v.c.get()).toMatchObject({ label: 'Ranked is already on' });
  await v.hear('scroll up');
  expect(v.c.get()).toMatchObject({ label: "That's the top" });
});

it('closes layers and presses their own buttons', async () => {
  const v = await start({
    layer: true,
    targets: [t('Close'), t('Cancel'), t('Leave', { main: true, caution: 'Sure?' })],
  });
  expect(await v.say('cancel')).toBe('Cancel');
  expect(await v.say('close this')).toBe('close');
  expect(await v.say('go back')).toBe('close');
  await v.hear('yes');
  expect(v.c.get()).toMatchObject({ kind: 'go', label: 'Leave', ms: 0 });
});

it('sends the model few choices and no private labels', async () => {
  const many = Array.from({ length: 200 }, (_, i) => t(`Thing ${i}`));
  const v = await start({
    targets: [t('Invite Wilhelmina', { open: false }), t('Rules'), ...many],
  });
  await v.hear('could we get the rules going');
  expect(v.asks).toHaveLength(1);
  expect(v.asks[0].choices.length).toBeLessThanOrEqual(NAVIGATING.choices);
  expect(v.asks[0].choices[0]).toMatch(/^Rules/);
  expect(JSON.stringify(v.asks)).not.toMatch(/Wilhelmina/);
  await v.hear('cancel');
  await v.hear('dinner was lovely yesterday');
  await v.hear(
    'and then I told her that we should probably open the window in the kitchen a bit later on',
  );
  expect(v.asks).toHaveLength(1);
});

it('counts down to a guess from the model, unless it needs care', async () => {
  const v = await start({
    targets: [t('Rules'), t('Leave', { caution: 'Say yes to go ahead' })],
  });
  v.will({ kind: 'ask', options: [0] });
  await v.hear('could we get the rules going');
  expect(v.c.get()).toMatchObject({ kind: 'go', label: 'Rules', ms: 2000, guess: true });
  await vi.advanceTimersByTimeAsync(2100);
  expect(did).toEqual(['Rules']);
  await v.hear('could we get the rules going');
  const leave = v.asks[1].choices.findIndex((c) => c.startsWith('Leave'));
  await v.hear('cancel');
  v.will({ kind: 'ask', options: [leave] });
  await v.hear('could we get the rules going');
  expect(v.c.get()).toMatchObject({ kind: 'go', label: 'Leave', ms: 0 });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(did).toEqual(['Rules']);
});

it('leaves ordinary moves to a match', async () => {
  const v = await start({ targets: [t('Rules'), t('Restart')] });
  expect(v.r.read('show rules', true)).toMatchObject({ go: { label: 'Rules' } });
  expect(v.r.read('go home', true)).toMatchObject({ go: { label: 'Go home' } });
  expect(v.r.read('leave the game', true)).toMatchObject({ go: { label: 'Go back' } });
  for (const move of ['hearts', 'knight to f3', 'show numbers', 'take the queen', 'pass'])
    expect(v.r.read(move, true)).toBeNull();
});
