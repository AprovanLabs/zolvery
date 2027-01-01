import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const server = { on: false, down: false, calls: [] as string[] };
/** How the browser answers a request for permission, and how long it takes. */
let answer: { says: NotificationPermission; keeps: NotificationPermission; ms: number };
let clock = 0;
let sub: object | null;
let permission: NotificationPermission;
let gate: Promise<void> | undefined;
const made = {
  options: {},
  toJSON: () => ({ endpoint: 'https://push.test/1', keys: {} }),
  unsubscribe: async () => {
    sub = null;
    return true;
  },
};
const worker = {
  getNotifications: async () => [],
  pushManager: {
    getSubscription: async () => sub,
    subscribe: async () => {
      sub = made;
      await gate;
      return made;
    },
  },
};
vi.mock('./client', () => ({ serving: () => true, workerFor: async () => worker }));

beforeEach(() => {
  vi.resetModules();
  Object.assign(server, { on: false, down: false, calls: [] });
  sub = null;
  permission = 'default';
  gate = undefined;
  answer = { says: 'granted', keeps: 'granted', ms: 1500 };
  clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
  vi.stubGlobal('window', { PushManager: {}, Notification: {} });
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0.0.0 Mobile Safari/537.36',
  });
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      if (permission !== 'default') return permission;
      clock += answer.ms;
      permission = answer.keeps;
      return answer.says;
    },
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (server.down) throw new TypeError('offline');
    const path = url.replace('/api/notifications', '');
    server.calls.push(`${init.method} ${path}`);
    if (path === '/off') server.on = false;
    else if (init.method === 'POST') server.on = true;
    return Response.json({ key: 'AAAA', on: server.on, transports: ['web'] });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const load = async () => (await import('./alerts')).webAlerts;
const settled = () => new Promise((r) => setTimeout(r, 0));

it('registers again when the same player signs back in', async () => {
  const a = await load();
  expect(await a.enable('ann')).toBe(true);
  server.on = false;
  await a.forget?.();
  expect(sub).toBeNull();
  expect(a.known()).toBe(false);
  expect(a.wanted?.('ann')).toBe(true);

  // Someone else on this device chooses for themselves.
  expect(await a.state('bob')).toBe('off');
  expect(server.on).toBe(false);

  expect(await a.state('ann')).toBe('on');
  expect(server.on).toBe(true);
  expect(sub).not.toBeNull();

  await a.disable('ann');
  expect(a.wanted?.('ann')).toBe(false);
  expect(await a.state('ann')).toBe('off');
});

it('remembers a choice made before choices were kept', async () => {
  const a = await load();
  permission = 'granted';
  sub = made;
  server.on = true;
  expect(await a.state('ann')).toBe('on');
  expect(a.wanted?.('ann')).toBe(true);
});

it('never clears a registration that is under way', async () => {
  const a = await load();
  let open!: () => void;
  gate = new Promise((r) => (open = r));
  const going = a.enable('ann');
  await settled();
  expect(sub).not.toBeNull();
  const checked = a.state('ann');
  await settled();
  open();
  expect(await going).toBe(true);
  expect(await checked).toBe('on');
  expect(sub).not.toBeNull();
  expect(server.on).toBe(true);
});

it('explains failures that happen before the server is asked', async () => {
  const a = await load();
  answer = { says: 'denied', keeps: 'denied', ms: 1500 };
  expect(await a.enable('ann')).toBe(false);
  expect(server.calls).toEqual([]);
  permission = 'granted';
  const spy = vi.spyOn(worker.pushManager, 'subscribe').mockRejectedValueOnce(new Error('no'));
  await expect(a.enable('ann')).rejects.toThrow("Couldn't turn on notifications");
  spy.mockRestore();
  server.down = true;
  await expect(a.enable('ann')).rejects.toThrow();
  server.down = false;
  expect(await a.state('ann')).toBe('off');
  expect(a.wanted?.('ann')).toBe(false);
  expect(server.calls).toEqual(['GET ', 'GET ']);
});

it('rests after failing to register again', async () => {
  const a = await load();
  await a.enable('ann');
  server.on = false;
  await a.forget?.();
  const spy = vi.spyOn(worker.pushManager, 'subscribe').mockRejectedValue(new Error('no'));
  expect(await a.state('ann')).toBe('off');
  expect(await a.state('ann')).toBe('off');
  expect(spy).toHaveBeenCalledTimes(1);
  expect(a.wanted?.('ann')).toBe(true);
  spy.mockRestore();
});

it('explains a refusal that came without a question', async () => {
  const a = await load();
  answer = { says: 'denied', keeps: 'default', ms: 900 };
  await expect(a.enable('ann')).rejects.toThrow("Couldn't ask for permission");
  expect(await a.state('ann')).toBe('off');

  answer = { says: 'default', keeps: 'default', ms: 50 };
  await expect(a.enable('ann')).rejects.toThrow("Couldn't ask for permission");

  answer = { says: 'default', keeps: 'default', ms: 1500 };
  expect(await a.enable('ann')).toBe(false);
  // What happens on the device stays there.
  expect(server.calls).toEqual([]);
});
