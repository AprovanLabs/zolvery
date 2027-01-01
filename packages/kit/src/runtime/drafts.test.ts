import { afterEach, expect, it, vi } from 'vitest';
import type { Observation } from '../api';
import { BRIDGE_NAMESPACE } from './bridge';
import { DRAFT_LIMITS, DRAFTS, type Draft, draftsFor, draftsOf, putDraft } from './drafts';
import type { MatchHost } from './host';

function setup(o: Partial<Observation> = {}, id: string | undefined = 'm1') {
  let seen = { me: 1, result: null, ...o } as Observation;
  const kept = new Map<string, unknown>();
  const host = { id, get: () => seen } as MatchHost;
  const store = {
    read: (k: string) => kept.get(k) ?? null,
    write: (k: string, d: Draft[]) => void (d.length ? kept.set(k, d) : kept.delete(k)),
  };
  const open = () => {
    const d = draftsFor(host, store);
    const call = d.bridge(() => 'next');
    return { ...d, call: (args: object) => call(BRIDGE_NAMESPACE, DRAFTS, args as any), raw: call };
  };
  return {
    kept,
    open,
    end: () => {
      seen = { ...seen, result: { winners: [] } };
    },
  };
}

afterEach(() => vi.useRealTimers());

it('keeps drafts for one seat until the match ends', () => {
  const s = setup();
  const a = s.open();
  expect(a.inputs({})).toEqual({ drafts: [] });
  expect(a.raw(BRIDGE_NAMESPACE, 'move', {})).toBe('next');
  expect(a.call({ name: 'guess', key: 2, value: 'a cat' })).toEqual({ ok: true });
  expect(a.call({ name: 'pick', key: 2, value: 1 })).toEqual({ ok: true });
  a.call({ name: 'pick', key: '', value: null });
  const b = s.open();
  expect(b.inputs({})).toEqual({ drafts: [{ name: 'guess', key: 2, value: 'a cat' }] });
  expect(b.call({ name: 'x', key: 1, value: 'y'.repeat(DRAFT_LIMITS.chars) })).toMatchObject({
    ok: false,
  });
  expect(b.call({ key: 1, value: 1 })).toMatchObject({ ok: false });
  s.end();
  b.follow();
  expect(s.kept.size).toBe(0);
  expect(b.call({ name: 'guess', key: 2, value: 'late' })).toMatchObject({ ok: false });
  expect(s.open().inputs({})).toEqual({});
});

it('keeps none for spectators or matches without an id', () => {
  expect(setup({ me: null }).open().inputs({})).toEqual({});
  expect(setup({}, '').open().inputs({})).toEqual({});
});

it('lets the oldest drafts give way', () => {
  let all: Draft[] = [];
  for (let i = 0; i < 20; i++) all = putDraft(all, `d${i}`, { name: `d${i}`, key: 0, value: i });
  expect(all).toHaveLength(DRAFT_LIMITS.count);
  expect(all[0].name).toBe('d19');
  expect(draftsOf([...all, 'junk'])).toEqual(all);
  for (let i = 0; i < 5; i++)
    all = putDraft(all, `b${i}`, { name: `b${i}`, key: 0, value: 'x'.repeat(12_000) });
  expect(JSON.stringify(all).length).toBeLessThanOrEqual(DRAFT_LIMITS.total + 10);
});

it('sends changes from a frame without flooding the host', async () => {
  vi.useFakeTimers({ now: 10_000 });
  const f = await import('../view/drafts');
  f.keepDraft('a', 1, 'ignored');
  expect(f.keptDraft('a', 1)).toBeUndefined();
  const sent: unknown[] = [];
  f.receiveDrafts([{ name: 'a', key: 1, value: 'old' }], (c) => sent.push(c));
  f.receiveDrafts([], () => {});
  expect(f.keptDraft('a', 1)).toBe('old');
  expect(f.keptDraft('a', 2)).toBeUndefined();
  for (const v of ['n', 'ne', 'new']) f.keepDraft('a', 1, v);
  expect(sent).toHaveLength(1);
  vi.advanceTimersByTime(200);
  expect(sent[1]).toEqual({ name: 'a', key: 1, value: 'new' });
  f.dropDraft('a', 0);
  expect(f.keptDraft('a', 1)).toBe('new');
  f.dropDraft('a', 1);
  vi.advanceTimersByTime(200);
  expect(sent[2]).toEqual({ name: 'a', key: '', value: null });
});

it('follows drafts changed outside a frame', async () => {
  vi.resetModules();
  const f = await import('../view/drafts');
  const sent: unknown[] = [];
  f.noteDraft('early', 1, 'mine');
  f.receiveDrafts([], (c) => sent.push(c));
  expect(sent).toEqual([{ name: 'early', key: 1, value: 'mine' }]);
  let told = 0;
  f.watchDrafts(() => told++);
  const said = [{ name: 'early', key: 1, value: 'spoken', sent: 1 }];
  f.receiveDrafts(said, () => {});
  await Promise.resolve();
  expect(f.keptDraft('early', 1)).toBe('spoken');
  expect([told, f.draftTurn('early')]).toEqual([1, 1]);
  f.keepDraft('early', 1, 'again');
  f.receiveDrafts(said, () => {});
  expect(f.keptDraft('early', 1)).toBe('again');
});
