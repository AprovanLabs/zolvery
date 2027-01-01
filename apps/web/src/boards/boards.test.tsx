import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type BoardOverview, placePath, readPlaceLink, type VoteSheet } from 'zolvery/platform';
import type { EntryFormat, Json, ManifestBoard, Observation } from 'zolvery/runtime';
import { Entry, labelOf } from './Entry';
import {
  cheer,
  earned,
  emptiness,
  describe as how,
  nextBatch,
  ownStatus,
  sharedPlace,
  sharedResult,
  shortDay,
} from './format';

const html = (entry: Json, format?: EntryFormat) =>
  renderToStaticMarkup(<Entry entry={entry} format={format} />);

describe('entries', () => {
  it('lays out text and lists by format', () => {
    expect(html('hello')).toContain('entry-text');
    expect(html(['a b', 'c d'])).toContain('entry-list');
    expect(html(['a b', 'c d'], 'verse')).toContain('<span>a b</span><span>c d</span>');
    expect(html('one\ntwo', 'tags')).toContain('<li>one</li><li>two</li>');
    expect(html(true)).toContain('Yes');
    expect(html('<b>x</b>')).toContain('&lt;b&gt;');
  });

  it('keeps a preview apart from the whole entry', () => {
    const entry = {
      lines: ['Sly half', 'Plain half'],
      caption: '5 letters',
      reveal: 'otter',
      preview: 'Sly half',
    };
    const veiled = renderToStaticMarkup(<Entry entry={entry} veiled />);
    expect(veiled).toContain('Sly half');
    expect(veiled).toContain('5 letters');
    expect(veiled).toContain('Reveal');
    expect(veiled).not.toMatch(/Plain half|otter/);
    expect(html(entry)).toContain('Plain half');
    expect(html(entry)).not.toContain('Preview');
  });

  it('draws known fields and labels the rest', () => {
    const out = html({
      title: 'T',
      lines: ['l1', 'l2'],
      caption: 'C',
      tags: ['t'],
      colors: ['#fff'],
      pixels: [['#000', null]],
      madeWith: 'ink',
    });
    for (const c of ['title', 'caption', 'tags', 'swatches', 'pixels', 'fields'])
      expect(out).toContain(`entry-${c}`);
    expect(out).toContain('<dt>Made with</dt>');
    expect(labelOf('first_line')).toBe('First line');
  });

  it('falls back for values that do not fit', () => {
    const out = html({ colors: ['url(https://x)'], title: 4, pixels: [['red']] });
    expect(out).not.toContain('style=');
    expect(out).toContain('<dt>Colors</dt>');
    expect(html({ a: { b: { c: { d: { e: { f: 1 } } } } } })).toContain('F: 1');
  });
});

describe('voting', () => {
  const sheet = (left: number) =>
    ({
      left,
      entries: [null, 3, null, null].map((mine, i) => ({ id: `${i}`, entry: i, mine })),
    }) as VoteSheet;

  it('offers unrated entries within the votes left', () => {
    expect(nextBatch(sheet(9), 2)).toEqual(['0', '2']);
    expect(nextBatch(sheet(1), 2)).toEqual(['0']);
    expect(nextBatch(sheet(9), 2, new Set(['0']))).toEqual(['2', '3']);
  });

  it('describes progress toward the minimum', () => {
    expect(ownStatus(1, 2)).toBe('1 of 2 votes needed to rank');
    expect(ownStatus(0, 1)).toBe('No votes yet');
    expect(ownStatus(3, 2)).toBe('3 votes');
  });
});

it('explains only unusual rankings', () => {
  const b = (o: object) =>
    how({ kind: 'score', source: 'score', order: 'desc', keep: 'best', ...o } as ManifestBoard);
  expect(b({})).toBe('');
  expect(b({ order: 'asc' })).toBe('Lowest wins.');
  expect(b({ tiebreak: 'time' })).toBe('Ties go to the faster player.');
  expect(b({ keep: 'sum', tiebreak: 'time' })).toBe(
    'Adds up every game. Ties go to the faster player.',
  );
});

it('words a daily result for friends', () => {
  const m = { name: 'Grid', seats: { min: 1, max: 1 } };
  const day = '2026-12-30';
  const at = (value: number, o: object = {}, time?: number) =>
    ({
      board: { title: 'Today', kind: 'score', period: 'day', keep: 'best', format: 'number', ...o },
      total: 40,
      me: { rank: 3, value, time },
    }) as BoardOverview;
  const say = (label: string | undefined, placed?: BoardOverview, only = true) => {
    const [head, line] = sharedResult(
      m,
      { day, result: { winners: [0], label } },
      placed,
      only,
    ).split('\n');
    expect(head).toBe(`Grid · ${shortDay(day)}`);
    return line;
  };
  expect(say('Out of guesses')).toBe('Out of guesses');
  expect(say('Solved', at(252_000, { format: 'duration' }))).toBe('Solved in 4:12 · #3 of 40');
  expect(say('Solved in 4 guesses', at(4, {}, 65_000))).toBe(
    'Solved in 4 guesses · 1:05 · #3 of 40',
  );
  expect(say('Solved in 14 moves', at(4))).toBe('Solved in 14 moves · Today: 4 · #3 of 40');
  expect(say(undefined, at(9))).toBe('Won · Today: 9 · #3 of 40');
  expect(say('Won big', at(9), false)).toBe('Won big · Today: 9 · #3 of 40');
  expect(say('Solved', at(252_000, { format: 'duration' }), false)).toBe(
    'Solved · Today: 4:12 · #3 of 40',
  );
  expect(say('Solved', at(9, { period: 'all' }))).toBe('Solved');
  expect(say('Scored 9', { ...at(9), total: 1 })).toBe('Scored 9');
});

it('says why a board is empty', () => {
  const b = (o: object = {}) => ({ kind: 'score', period: 'day', ...o }) as ManifestBoard;
  const at = { period: '2026-12-31', past: false, member: true };
  expect(emptiness(b(), at)).toEqual({
    title: 'No results yet',
    text: 'Finish a ranked game to be first.',
  });
  expect(emptiness(b({ only: ['online'] }), at).text).toContain('ranked table');
  expect(emptiness(b(), { ...at, member: false }).text).toContain('ranked games');
  expect(emptiness(b(), { ...at, past: true }).title).toBe('No one played then');
  expect(emptiness(b({ kind: 'votes', votes: { minimum: 2 } }), at).text).toBe(
    'Entries appear once they have 2 votes.',
  );
  const season = b({ period: { from: '2027-01-05', to: '2027-01-31' } });
  expect(emptiness(season, { ...at, period: null }).title).toBe(`Starts ${shortDay('2027-01-05')}`);
});

describe('places near the top', () => {
  const day = '2026-12-30';
  const at = (rank: number, o: object = {}) =>
    ({
      board: { id: 'today', title: 'Best', kind: 'score', period: 'day', format: 'number', ...o },
      total: 40,
      me: { rank, value: 120, player: 'p', name: 'Ada' },
    }) as BoardOverview;
  const end = (winners: number[], seats = 1, forfeit?: number) =>
    ({
      day,
      me: 0,
      seats: Array.from({ length: seats }, (_, seat) => ({ seat })),
      result: { winners, forfeit },
    }) as unknown as Observation;

  it('celebrates the first five places', () => {
    expect(earned(at(1), 'daily', end([0]), day)).toBe(true);
    expect(earned(at(5), 'daily', end([]), day)).toBe(true);
    expect(earned(at(6), 'daily', end([0]), day)).toBe(false);
    expect(earned({ ...at(1), me: null }, 'daily', end([0]), day)).toBe(false);
  });

  it('leaves out losses, forfeits, other modes, and earlier periods', () => {
    expect(earned(at(2), 'online', end([0], 2), day)).toBe(true);
    expect(earned(at(2), 'online', end([1], 2), day)).toBe(false);
    expect(earned(at(2), 'online', end([1], 2, 0), day)).toBe(false);
    expect(earned(at(2, { only: ['online'] }), 'solo', end([0]), day)).toBe(false);
    expect(earned(at(2), 'daily', end([0]), '2026-12-31')).toBe(false);
    expect(earned(at(2, { period: 'all' }), 'solo', end([0]), '2026-12-31')).toBe(true);
  });

  it('words the place for the player and their friends', () => {
    expect(cheer(1, 40)).toBe("You're in 1st place");
    expect(cheer(3, 40)).toBe("You're in the top 5");
    expect(cheer(3, 4)).toBe("You're in 3rd place");
    expect(cheer(3, 40, true)).toBe('You finished in the top 5');
    expect(sharedPlace('Grid', at(3), day)).toBe(
      `I'm #3 of 40 in Grid · ${shortDay(day)}\nBest: 120`,
    );
    expect(sharedPlace('Grid', { ...at(1, { period: 'all' }), total: 1 }, day)).toBe(
      "I'm #1 in Grid\nBest: 120",
    );
  });

  it('reads back the link it shares', () => {
    const link = { game: 'grid', board: 'today', player: 'a_b-c', day };
    const u = new URL(placePath(link), 'https://z.test');
    expect(readPlaceLink(u.pathname, u.search)).toEqual(link);
    expect(readPlaceLink('/boards/grid', '?board=today')).toBeNull();
    expect(readPlaceLink('/boards/grid/content', u.search)).toBeNull();
    expect(readPlaceLink('/boards/%', u.search)).toBeNull();
  });
});
