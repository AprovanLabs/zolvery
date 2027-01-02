import { expect, it, vi } from 'vitest';
import { defineGame } from '../core';
import type { Mini } from '../mini';
import { BRIDGE_NAMESPACE } from './bridge';
import { DRAFTS, type Draft, draftsFor, RECAP, sharedDrafts } from './drafts';
import { createLocalHost } from './host';
import { isOnward } from './interlude';
import { describeMini } from './mini/describe';
import type { MiniFrame } from './mini/layout';
import { miniSession } from './mini/observed';
import { directRules } from './rules';

const game = defineGame({
  name: 'Rounds',
  seats: [2, 2],
  setup: () => ({ n: 0, plan: 0 }),
  turn: (s) => (s.n >= 2 ? 1 : 0),
  moves: {
    go(s) {
      s.n++;
    },
  },
  bot: () => ['go'],
  end: () => null,
});
const mini: Mini<{ n: number }> = {
  view: (s) => ({
    parts: [{ choices: { items: [{ id: 'go', label: 'Go' }] } }],
    moves: [{ to: 'choices:go', move: ['go'] }],
    news: s.n ? [{ move: ['go'], says: 'Went' }] : [],
  }),
};
const names = ['Ann', 'Sam'];
const actions = (f: MiniFrame) => describeMini(f, { names }).actions;

async function start(id?: string) {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const kept: Draft[][] = [];
  const store = { read: () => null, write: (_: string, d: Draft[]) => void kept.push(d) };
  const local = await createLocalHost(rules, m, {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: [
      { name: 'Ann', bot: null },
      { name: 'Sam', bot: 'easy' },
    ],
  });
  const host = Object.assign(local, id ? { id } : {});
  const frame = draftsFor(host, store);
  const tell = (value: unknown, name = RECAP) =>
    frame.bridge(() => null)(BRIDGE_NAMESPACE, DRAFTS, { name, key: '', value });
  const listen = () => {
    const session = miniSession(host, sharedDrafts(host, store));
    return { session, look: async () => (await session.look(rules, m, host.get())).frame };
  };
  return { host, frame, tell, listen, kept, store };
}

it('offers only the way on while a frame holds a finished round', async () => {
  const { host, frame, tell, listen } = await start();
  const { session, look } = listen();
  expect(actions(await look()).map((a) => a.label)).toEqual(['Go']);
  expect(frame.inputs({})).toEqual({});

  tell({ at: 0, to: 1, label: 'Start round 2' });
  expect(session.edits()).toBe(1);
  const [next, ...rest] = actions(await look());
  expect(rest).toEqual([]);
  expect(next.label).toBe('Start round 2');
  expect(next.aliases).toContain('next');
  expect(next.caution).toBeUndefined();
  expect(isOnward(next.move)).toBe(true);

  // Moves of the round behind the recap wait.
  expect((await session.move(['go'])).ok).toBe(false);
  expect(await session.move(next.move!)).toEqual({ ok: true });
  expect(frame.inputs({}).drafts).toEqual([{ name: RECAP, key: '', value: { seen: 1 }, sent: 1 }]);
  expect((await session.move(next.move!)).ok).toBe(false);
  expect(actions(await look()).map((a) => a.label)).toEqual(['Go']);
  await session.move(['go']);
  expect((host.get().state as { n: number }).n).toBe(1);
  expect(session.news()).toBe('Went');
});

it('hears of a recap held before it listened, and of one left by hand', async () => {
  const { frame, tell, listen } = await start();
  tell({ at: 0, to: 2 });
  expect(frame.inputs({})).toEqual({});
  const { look } = listen();
  expect(frame.inputs({})).toEqual({ drafts: [] });
  tell({ at: 0, to: 2 });
  expect(actions(await look())[0].label).toBe('Next round');
  tell(null);
  expect(actions(await look())[0].label).toBe('Go');
});

it('keeps recaps out of storage and forgets them with the frame', async () => {
  const { host, tell, listen, kept, store } = await start('m1');
  const { session, look } = listen();
  tell({ at: 1, to: 2 });
  tell('mine', 'plan');
  expect(kept).toEqual([[{ name: 'plan', key: '', value: 'mine' }]]);
  expect(isOnward(actions(await look())[0].move)).toBe(true);
  draftsFor(host, store);
  expect(session.edits()).toBe(2);
  tell({ at: 3, to: 1 });
  expect(actions(await look())[0].label).toBe('Go');
});

it('lets a frame offer a recap before drafts are kept', async () => {
  vi.resetModules();
  const f = await import('../view/drafts');
  const offered: unknown[] = [];
  const sent: unknown[] = [];
  f.offerRecaps((c) => offered.push(c));
  f.tellRecap('', null);
  f.tellRecap('', { at: 0, to: 1 });
  expect(offered).toEqual([{ name: RECAP, key: '', value: { at: 0, to: 1 } }]);
  f.receiveDrafts([], (c) => sent.push(c));
  expect(sent).toEqual(offered);
});
