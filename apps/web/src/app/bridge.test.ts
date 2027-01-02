import { expect, it, vi } from 'vitest';
import { openBridge } from './bridge';

const origin = 'https://z.test';
const given = { v: 2, origin, surface: 'chat' as const };
const hello = { v: 2, capabilities: ['close', 'share'], style: 'compact' };
const news = (event: string, data: object = {}) => JSON.stringify({ v: 2, event, data });

function webkit(answer: (call: string, args: any) => unknown = () => ({ ok: true, result: {} })) {
  const calls: any[] = [];
  const at: any = {
    __zolveryHost: given,
    location: { origin },
    webkit: {
      messageHandlers: {
        zolveryBridge: {
          postMessage: async (json: string) => {
            const m = JSON.parse(json);
            calls.push(m);
            return JSON.stringify(
              m.call === 'hello' ? { ok: true, result: hello } : answer(m.call, m.args),
            );
          },
        },
      },
    },
  };
  return { at, calls };
}

it('connects only to a v2 host on this origin', () => {
  const { at } = webkit();
  expect(openBridge({ ...at, __zolveryHost: { ...given, origin: 'https://x.test' } })).toBeNull();
  expect(openBridge({ ...at, __zolveryHost: { origin, chat: true } as any })).toBeNull();
  expect(openBridge({ ...at, __zolveryHost: { ...given, surface: 'tv' as any } })).toBeNull();
  expect(openBridge({ ...at, webkit: undefined })).toBeNull();
  expect(openBridge(at)).toMatchObject({ surface: 'chat', platform: 'ios' });
});

it("reads the app's release from its build", () => {
  const { at } = webkit();
  const of = (build: string) => openBridge({ ...at, __zolveryHost: { ...given, build } })?.version;
  expect(of('1.2 (40)')).toBe('1.2');
  expect(of('test')).toBeUndefined();
});

it('takes the root of a tab only in the app itself', () => {
  const { at } = webkit();
  const root = (h: object) => openBridge({ ...at, __zolveryHost: { ...given, ...h } })!.root;
  expect(root({ surface: 'app', root: true })).toBe(true);
  expect(root({ surface: 'app' })).toBe(false);
  expect(root({ surface: 'app', root: 'yes' })).toBe(false);
  expect(root({ root: true })).toBe(false);
});

it('makes only the calls the app supports', async () => {
  const { at, calls } = webkit((call) =>
    call === 'share' ? { ok: false, error: 'failed' } : { ok: true, result: {} },
  );
  const b = openBridge(at)!;
  expect(await b.call('close', {})).toEqual({});
  expect(b.style()).toBe('compact');
  expect(await b.call('expand', {})).toBeNull();
  expect(await b.call('share', { url: origin, title: 'x' })).toBeNull();
  expect(calls.map((c) => c.call)).toEqual(['hello', 'close', 'share']);
  expect(calls[0]).toEqual({ v: 2, call: 'hello', args: { versions: [2], surface: 'chat' } });
});

it('says whether an event was handled', async () => {
  const { at } = webkit();
  const b = openBridge(at)!;
  await b.ready;
  const { receive } = at.__zolveryBridge;
  expect(receive(news('back'))).toBe(false);
  expect(receive('nonsense')).toBe(false);
  const off = b.on('back', () => false);
  expect(receive(news('back'))).toBe(false);
  off();
  const heard = vi.fn();
  b.on('bubble', heard);
  expect(receive(news('bubble', { table: 't' }))).toBe(true);
  expect(heard).toHaveBeenCalledWith({ table: 't' });
  expect(receive(news('style', { style: 'expanded' }))).toBe(true);
  expect(b.style()).toBe('expanded');
  expect(receive(news('style', { style: 'huge' }))).toBe(false);
});

it('pairs replies by id over other transports', async () => {
  const at: any = {
    __zolveryHost: { ...given, surface: 'app', platform: 'android' },
    location: { origin },
    zolveryBridge: {
      postMessage(json: string) {
        const m = JSON.parse(json);
        const result = m.call === 'hello' ? hello : {};
        queueMicrotask(() =>
          at.__zolveryBridge.reply(JSON.stringify({ ok: true, result, id: m.id })),
        );
      },
    },
  };
  const b = openBridge(at)!;
  expect(b.platform).toBe('android');
  expect(await b.call('close', {})).toEqual({});
});

it('carries on when the app never answers', async () => {
  vi.useFakeTimers();
  const b = openBridge({
    __zolveryHost: given,
    location: { origin },
    zolveryBridge: { postMessage() {} },
  })!;
  const out = b.call('close', {});
  await vi.runAllTimersAsync();
  expect(await out).toBeNull();
  vi.useRealTimers();
});
