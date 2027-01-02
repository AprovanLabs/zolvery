import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const CHALLENGE = 'c'.repeat(43);
const app = vi.hoisted(() => ({ challenge: null as string | null }));
vi.mock('../src/app/shell', async (real) => ({
  ...(await real<typeof import('../src/app/shell')>()),
  get PUSH_CHALLENGE() {
    return app.challenge;
  },
}));

let server: {
  via: 'web' | 'fcm' | null;
  fcm: boolean;
  answers: object[];
  quiet: 'on' | 'failed';
  calls: string[];
};
let sub: object | null;
let permission: NotificationPermission;
let opened: string[];
let clock: number;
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
    subscribe: async () => (sub = made),
  },
};
vi.mock('./client', () => ({ serving: () => true, workerFor: async () => worker }));

beforeEach(() => {
  vi.resetModules();
  app.challenge = CHALLENGE;
  server = { via: null, fcm: true, answers: [], quiet: 'failed', calls: [] };
  sub = null;
  permission = 'default';
  opened = [];
  clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const real = setTimeout;
  vi.stubGlobal('setTimeout', (fn: () => void, ms: number) => {
    if (ms > 2000) return 0;
    clock += ms;
    return real(fn, 0);
  });
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
  vi.stubGlobal('window', { PushManager: {}, Notification: {} });
  vi.stubGlobal('location', { assign: (to: string) => void opened.push(to) });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0' });
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: async () => (permission = 'granted'),
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('/api/notifications', '');
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (path === '/link') {
      if (body.code) {
        const a = (server.answers.shift() ?? { outcome: 'waiting' }) as { outcome: string };
        if (a.outcome === 'on') server.via = 'fcm';
        return Response.json(a);
      }
      expect(body.challenge).toBe(CHALLENGE);
      server.calls.push(body.again ? 'again' : 'link');
      if (!body.again) return Response.json({ outcome: 'waiting', code: 'CODE' });
      if (server.quiet === 'on') server.via = 'fcm';
      return Response.json({ outcome: server.quiet });
    }
    if (init.method === 'POST') {
      server.calls.push(path || 'web');
      server.via = path === '/off' ? null : 'web';
    }
    return Response.json({
      key: 'AAAA',
      on: !!server.via,
      transports: server.fcm ? ['web', 'fcm'] : ['web'],
      ...(server.via ? { transport: server.via } : {}),
    });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const load = async () => (await import('./alerts')).webAlerts;

it('turns notifications on through the app', async () => {
  const a = await load();
  expect(await a.state('ann')).toBe('off');
  server.answers = [{ outcome: 'waiting', taken: true }, { outcome: 'on' }];
  expect(await a.enable('ann')).toBe(true);
  expect(opened).toEqual([
    'intent://push/on?code=CODE#Intent;scheme=app.aprovan.zolvery;package=app.aprovan.zolvery;end',
  ]);
  expect(permission).toBe('default');
  expect(a.known()).toBe(true);
  expect(await a.state('ann')).toBe('on');
  await a.disable('ann');
  expect(server.via).toBeNull();
  expect(a.wanted?.('ann')).toBe(false);
  expect(await a.state('ann')).toBe('off');
});

it('leaves the switch usable after a refusal', async () => {
  const a = await load();
  await a.state('ann');
  server.answers = [{ outcome: 'declined' }];
  expect(await a.enable('ann')).toBe(false);
  expect(await a.state('ann')).toBe('off');
});

it('falls back to web push when the app fails or never answers', async () => {
  const a = await load();
  await a.state('ann');
  await expect(a.enable('ann')).rejects.toThrow("Couldn't turn on notifications");
  expect(await a.state('ann')).toBe('off');
  expect(await a.enable('ann')).toBe(true);
  expect(server.via).toBe('web');
  expect(opened).toHaveLength(1);
});

it('keeps web push while the server has no FCM', async () => {
  server.fcm = false;
  const a = await load();
  expect(await a.enable('ann')).toBe(true);
  expect(server.calls).toEqual(['web']);
  expect(await a.state('ann')).toBe('on');
});

it('moves web push over without a gap', async () => {
  permission = 'granted';
  sub = made;
  server.via = 'web';
  const a = await load();
  expect(await a.state('ann')).toBe('on');
  expect(await a.state('ann')).toBe('on');
  expect(server.calls).toEqual(['again']);
  expect(sub).not.toBeNull();
  server.via = 'fcm';
  expect(await a.state('ann')).toBe('on');
  expect(sub).toBeNull();
  expect(a.known()).toBe(true);
});

it('comes back after signing in again', async () => {
  server.via = 'fcm';
  const a = await load();
  await a.state('ann');
  server.via = null;
  await a.forget?.();
  expect(a.known()).toBe(false);
  server.quiet = 'on';
  expect(await a.state('ann')).toBe('on');
  expect(server.calls).toEqual(['again']);
});

it('leaves the app alone in an ordinary tab', async () => {
  server.via = 'fcm';
  await (await load()).state('ann');
  vi.resetModules();
  app.challenge = null;
  const tab = await load();
  expect(await tab.state('ann')).toBe('on');
  permission = 'granted';
  localStorage.removeItem('zolvery.alerts.linked');
  sub = made;
  expect(await tab.state('ann')).toBe('on');
  expect(sub).toBeNull();
  expect(server.calls).toEqual([]);
});
