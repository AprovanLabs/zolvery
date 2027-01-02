import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { arrange, search } from 'zolvery/browse';
import type { GameSummary } from 'zolvery/platform';
import {
  describeGroup,
  normalizeManifest,
  type Observation,
  RUNTIME_VERSION,
  resolveGroup,
} from 'zolvery/runtime';
import { timeLeft } from '../app/format';
import { Markdown } from './markdown';
import {
  choicesFor,
  choicesOf,
  countsFor,
  embedCode,
  localBlock,
  playPath,
  rankedNote,
  setupFor,
  summarize,
  verdict,
} from './model';

const manifest = (o: object = {}) =>
  normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: 'G',
    seats: { min: 2, max: 4 },
    shared: true,
    hasBot: true,
    moves: [],
    settings: { goal: { type: 'number', label: 'Goal', min: 1, max: 9, default: 5 } },
    ...o,
  });

describe('setup', () => {
  it('keeps saved choices that still fit', () => {
    const m = manifest();
    expect(choicesFor(m)).toEqual({ count: 2, opponent: 'medium', settings: { goal: 5 } });
    expect(choicesFor(m, { count: 3, opponent: 'person', settings: { goal: 7 } })).toEqual({
      count: 3,
      opponent: 'person',
      settings: { goal: 7 },
    });
    expect(choicesFor(m, { count: 9, opponent: 'person', settings: { goal: 70 } }, true)).toEqual({
      count: 2,
      opponent: 'medium',
      settings: { goal: 5 },
    });
  });

  it('offers only even teams', () => {
    const m = manifest({ seats: { min: 2, max: 6 }, teams: ['Blue', 'Orange'] });
    expect(countsFor(m)).toEqual([2, 4, 6]);
    expect(summarize(m, choicesFor(m, { count: 4 }))[0]).toBe('2 v 2');
    const live = { ...m, realtime: { rate: 60, maxSteps: 600 } };
    expect(countsFor(live)).toEqual([2]);
    expect(countsFor(live, false, true)).toEqual([2, 4, 6]);
  });

  it('sets up a group around one device', () => {
    const group = describeGroup({
      players: [2, 8],
      scoring: ['players', 'teams', 'together'],
      open: true,
      change: () => {},
    });
    const m = manifest({ seats: { min: 1, max: 1 }, settings: {}, group });
    const first = choicesFor(m);
    expect(first.group?.players).toHaveLength(4);
    const chosen = resolveGroup(m.group!, { scoring: 'teams', players: 6, teams: 3 });
    const setup = setupFor({ ...first, group: chosen });
    expect(setup.seats).toHaveLength(1);
    expect(choicesOf(m, setup).group).toEqual(chosen);
    expect(summarize(m, choicesOf(m, setup))).toEqual(['6 players in 3 teams']);
    const stale = choicesFor(m, { group: { ...chosen, teams: ['a'], split: [] } });
    expect(stale.group).toMatchObject({ scoring: 'teams', teams: ['Blue', 'Orange'] });
  });

  it('names seats', () => {
    expect(setupFor({ count: 3, opponent: 'hard', settings: {} }).seats).toEqual([
      { name: 'You', bot: null },
      { name: 'Bot 1', bot: 'hard' },
      { name: 'Bot 2', bot: 'hard' },
    ]);
    expect(setupFor({ count: 1, opponent: 'person', settings: {} }).seats[0].name).toBe('You');
  });

  it('reads choices back from a table and describes them', () => {
    const m = manifest({
      settings: {
        length: {
          type: 'choice',
          label: 'Length',
          options: [
            { value: 'a', label: 'Short' },
            { value: 'b', label: 'Long' },
          ],
          default: 'a',
        },
      },
    });
    for (const opponent of ['hard', 'person'] as const) {
      const c = { count: 3, opponent, settings: { length: 'b' } };
      expect(choicesOf(m, setupFor(c))).toEqual(c);
    }
    expect(summarize(m, { count: 3, opponent: 'hard', settings: { length: 'b' } })).toEqual([
      '3 players',
      'hard computer',
      'long',
    ]);
    expect(playPath('a', 'daily')).toBe('/play/a?mode=daily');
    expect(playPath('a', 'x', { day: '2026-01-02' })).toBe('/play/a?mode=x&day=2026-01-02');
  });

  it('names the first setting and any other that was changed', () => {
    const choice = (label: string, ...all: string[]) => ({
      type: 'choice',
      label,
      options: all.map((l) => ({ value: l, label: l })),
      default: all[0],
    });
    const m = manifest({
      seats: { min: 1, max: 1 },
      settings: {
        level: choice('Difficulty', 'Easy', 'Hard'),
        rounds: choice('Rounds', '3', '5'),
        region: choice('Region', 'Mixed', 'South America'),
      },
    });
    const said = (settings: Record<string, string>) => summarize(m, choicesFor(m, { settings }));
    expect(said({})).toEqual(['Easy']);
    expect(said({ rounds: '5', region: 'South America' })).toEqual([
      'Easy',
      'rounds: 5',
      'South America',
    ]);
  });

  it('explains games one device cannot run', () => {
    const block = (o: object) => localBlock({ manifest: manifest(o), rules: '/r' })?.title;
    expect(block({})).toBeUndefined();
    expect(block({ shared: false, hasBot: false })).toMatch(/other players/);
    expect(block({ daily: { attempts: 1 } })).toBe('Sign in to play');
    expect(block({ shared: false, onlineOnly: true })).toMatch(/played online/);
  });
});

describe('results', () => {
  const seen = (winners: number[], local: number[], n = 3): Observation => ({
    state: null,
    me: local[0] ?? null,
    seats: Array.from({ length: n }, (_, seat) => ({
      seat,
      name: ['Ada', 'Bo', 'Cy'][seat],
      bot: false,
      local: local.includes(seat),
    })),
    turn: [],
    result: { winners },
    settings: {},
    day: '2026-12-30',
    seq: 1,
  });
  it('speaks to the player', () => {
    expect(verdict(seen([0], [0]))).toBe('You won');
    expect(verdict(seen([1], [0]))).toBe('Bo won');
    expect(verdict(seen([1], [0, 1, 2]))).toBe('Bo won');
    expect(verdict(seen([0, 1], [0]))).toBe('You and Bo tied for first');
    expect(verdict(seen([0, 1], [1]))).toBe('You and Ada tied for first');
    expect(verdict(seen([1, 2], [0]))).toBe('Bo and Cy tied for first');
    expect(verdict(seen([], [0]))).toBe("It's a draw");
    expect(verdict(seen([], [0], 1))).toBe('Game over');
  });
  it('explains forfeits', () => {
    const quit = (forfeit: number, n = 2) =>
      verdict({
        ...seen([], [0], n),
        result: { winners: [0, 1, 2].slice(0, n).filter((s) => s !== forfeit), forfeit },
      });
    expect(quit(0)).toBe('You forfeited');
    expect(quit(1)).toBe('You won by forfeit');
    expect(quit(1, 3)).toBe('Bo forfeited');
  });
  it('credits a whole team', () => {
    const teams = ['Blue', 'Orange'];
    const end = (winners: number[], local: number[], forfeit?: number) =>
      verdict({ ...seen([], local, 4), result: { winners, forfeit } }, teams);
    expect(end([0, 2], [2])).toBe('Your team won');
    expect(end([1, 3], [0])).toBe('Orange won');
    expect(end([1, 3], [])).toBe('Orange won');
    expect(end([0, 2], [0], 1)).toBe('Your team won by forfeit');
    expect(end([1, 3], [0], 2)).toBe('Cy forfeited');
    expect(end([], [0])).toBe("It's a draw");
    expect(verdict(seen([0], [0], 2), teams)).toBe('You won');
  });
  it('formats time', () => {
    expect(timeLeft(372 * 60_000)).toBe('6h 12m');
    expect(timeLeft(10)).toBe('1m');
  });
});

it('escapes embed code', () => {
  expect(embedCode('https://z.test', 'a', '"><script>')).toContain('&quot;&gt;&lt;script&gt;');
});

it('renders rules safely', () => {
  const html = renderToStaticMarkup(
    <Markdown
      source={
        '# Title\n\n## Goal\n\nRoll **five**\ndice <img src=x>\n\n- one\n  more\n- [a](javascript:alert(1)) [b](https://e.test)\n\n| A | B |\n|---|---|\n| 1 | 2 |'
      }
    />,
  );
  expect(html).not.toContain('Title');
  expect(html).toContain('<h3>Goal</h3>');
  expect(html).toContain('<p>Roll <strong>five</strong> dice &lt;img src=x&gt;</p>');
  expect(html).toContain('<li>one more</li>');
  expect(html).not.toContain('javascript:');
  expect(html).toContain('href="https://e.test"');
  expect(html).toContain('<td>2</td>');
});

describe('home', () => {
  const g = (slug: string, o: object = {}, ownerId: string | null = null): GameSummary => ({
    slug,
    version: 'v',
    author: ownerId ?? 'Zolvery',
    ownerId,
    icon: null,
    manifest: manifest({ name: slug, seats: { min: 1, max: 2 }, ...o }),
  });
  const daily = { daily: { attempts: 1, generated: true } };
  const both = { daily: { attempts: 1, generated: true, optional: true } };

  it('leads with daily games', () => {
    const s = arrange([g('a'), g('b', daily), g('c', {}, 'ada'), g('d', both)], '2026-12-30', []);
    expect(s.daily).toBe(true);
    expect(s.lead?.slug).toBe('b');
    expect(s.shelves.map((x) => [x.title, x.games.map((y) => y.slug)])).toEqual([
      ['Games', ['a', 'c', 'd']],
    ]);
    const more = arrange([g('b', daily), g('d', both)], '2026-12-30', [], true);
    expect([more.lead, ...more.today]).toHaveLength(2);
    expect(more.shelves).toEqual([]);
  });

  it('shows recent games only in a long list', () => {
    const many = 'abcdefgh'.split('').map((x) => g(x, x === 'a' ? daily : {}));
    expect(arrange(many, '2026-12-30', ['c', 'gone']).again).toMatchObject([{ slug: 'c' }]);
    expect(arrange([], '2026-12-30', []).lead).toBeNull();
  });

  it('searches names first', () => {
    const list = [g('cards', { description: 'like dice' }), g('dice')];
    expect(search(list, 'DICE').map((x) => x.slug)).toEqual(['dice', 'cards']);
  });
});

it('says which online matches count', () => {
  const board = { id: 'w', title: 'Most wins', kind: 'score', period: 'week', only: ['online'] };
  const note = rankedNote(manifest({ boards: [{ ...board, forfeits: true }] }));
  expect(note).toMatch(/count only at ranked tables/);
  expect(note).toContain('**Most wins** starts over each week and counts forfeits between two');
  expect(rankedNote(manifest({ seats: { min: 4, max: 4 }, boards: [board] }))).toMatch(
    /each week\.$/,
  );
  expect(rankedNote(manifest())).toBe('');
});
