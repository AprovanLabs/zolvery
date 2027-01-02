import { expect, it } from 'vitest';
import { normalizeManifest } from '../runtime/manifest';
import { type Manifest, RUNTIME_VERSION } from '../runtime/protocol';
import {
  needsPlayerContent,
  type PlayerContent,
  playerContentOf,
  playerContentProblem,
  playerContentWithin,
  publicContentExceeds,
} from './content';
import { metaProblem, readListing } from './discovery';

const manifest = (more: object = {}) =>
  normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: 'G',
    seats: { min: 2, max: 4 },
    moves: ['go'],
    ...more,
  });
const table = manifest();
const solo = manifest({ seats: { min: 1, max: 1 } });
const room: Manifest = { ...solo, group: { min: 2, max: 8, start: 4, scoring: ['players'] } };
const entries = manifest({
  seats: { min: 1, max: 1 },
  daily: { generated: true },
  boards: [
    { id: 'b', title: 'B', kind: 'votes', period: 'day', votes: { range: [0, 1], perPlayer: 3 } },
  ],
});

it('reads the declaration in a listing', () => {
  const read = (playerContent: unknown) =>
    readListing(JSON.stringify({ category: 'word', playerContent }));
  expect(read('none')).toMatchObject({ meta: { category: 'word' }, playerContent: {} });
  expect(read({ images: 'free', words: 'limited' }).playerContent).toEqual({
    words: 'limited',
    images: 'free',
  });
  expect(readListing('{}').playerContent).toBeUndefined();
  for (const bad of [false, null, 'some', [], {}, { words: true }, { sounds: 'free' }])
    expect(() => read(bad)).toThrow(/^listing.json: .*playerContent/);
  // Makers can't declare it for their own games.
  expect(metaProblem({ playerContent: 'none' })).toMatch(/playerContent/);
});

it('asks every game people share to declare it', () => {
  for (const m of [table, room, entries]) {
    expect(needsPlayerContent(m)).toBe(true);
    expect(playerContentProblem(m, {})).toMatch(/needs playerContent/);
    expect(playerContentProblem(m, { playerContent: {} })).toBeNull();
  }
  expect(needsPlayerContent(solo)).toBe(false);
  expect(playerContentProblem(solo, {})).toBeNull();
});

it('keeps free content sent between devices out of the phone apps', () => {
  const free: PlayerContent = { images: 'free' };
  for (const m of [table, entries]) {
    expect(playerContentProblem(m, { playerContent: free, app: {} })).toMatch(/leave out app/);
    expect(playerContentProblem(m, { playerContent: free })).toBeNull();
    expect(playerContentProblem(m, { playerContent: { words: 'limited' }, app: {} })).toBeNull();
  }
  expect(playerContentProblem(room, { playerContent: free, app: {} })).toBeNull();
});

it('trusts only what first-party games declare', () => {
  const of = (playerContent?: PlayerContent) => ({ ownerId: null, playerContent });
  expect(playerContentOf(of({}))).toEqual({});
  expect(playerContentWithin(of({}))).toBe(true);
  expect(playerContentWithin(of({ words: 'limited' }))).toBe(false);
  expect(playerContentWithin(of({ words: 'limited' }), 'limited')).toBe(true);
  expect(playerContentWithin(of({ words: 'limited', images: 'free' }), 'limited')).toBe(false);
  expect(playerContentWithin(of({ images: 'free' }), 'free')).toBe(true);
  for (const unknown of [of(), { ownerId: 'maker', playerContent: {} }]) {
    expect(playerContentOf(unknown)).toBeNull();
    expect(playerContentWithin(unknown, 'free')).toBe(false);
  }
  expect(playerContentWithin(of({ words: 'wild' } as any), 'free')).toBe(false);
});

it('finds games that show the public freer content than allowed', () => {
  const over = (manifest: Manifest, playerContent?: PlayerContent, most: any = 'limited') =>
    publicContentExceeds({ ownerId: null, manifest, playerContent }, most);
  expect(over(entries, { words: 'free' })).toBe(true);
  expect(over(entries, { images: 'limited' })).toBe(false);
  expect(over(entries, { images: 'limited' }, 'none')).toBe(true);
  expect(over(entries, {}, 'none')).toBe(false);
  expect(over(entries)).toBe(true);
  expect(over(entries, undefined, 'free')).toBe(false);
  expect(over(entries, { words: 'free' }, 'free')).toBe(false);
  for (const m of [table, room, solo]) expect(over(m, { words: 'free' }, 'none')).toBe(false);
  expect(publicContentExceeds({ ownerId: 'maker', manifest: entries }, 'none')).toBe(false);
});
