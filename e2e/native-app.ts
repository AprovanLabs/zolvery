// A stand-in for a native app that speaks bridge v2 (docs/app-contract.md).
import { expect, type Page } from '@playwright/test';

export const CALLS = [
  'route',
  'ready',
  'sessionChanged',
  'share',
  'table',
  'turnDone',
  'unavailable',
  'expand',
  'close',
  'openApp',
  'openOutside',
  'pushState',
  'enablePush',
  'disablePush',
  'badge',
  'seen',
  'haptic',
  'orientation',
];

type Call = { v: number; call: string; args: any };

export async function nativeApp(
  page: Page,
  origin: string,
  surface: 'app' | 'chat' = 'chat',
  calls = CALLS,
  root = false,
) {
  const heard: Call[] = [];
  const says = { turnDone: 'sent', share: 'sent', push: 'off', enable: 'on', transaction: '' };
  await page.exposeFunction('__answer', (json: string) => {
    const m: Call = JSON.parse(json);
    heard.push(m);
    const reply = (result: object) => JSON.stringify({ ok: true, result });
    if (m.call === 'hello') return reply({ v: 2, capabilities: calls, style: 'expanded' });
    if (m.call === 'turnDone') return reply({ outcome: says.turnDone });
    if (m.call === 'share') return reply({ outcome: says.share });
    if (m.call === 'listen') return reply({ state: m.args.on ? 'on' : 'off' });
    if (m.call === 'appTransaction') return reply({ jws: says.transaction || null });
    if (m.call === 'enablePush') says.push = says.enable;
    if (m.call === 'disablePush') says.push = 'off';
    if (m.call.endsWith('Push') || m.call === 'pushState') return reply({ state: says.push });
    return reply({});
  });
  await page.addInitScript(
    `if (window === window.top) {
      window.__zolveryHost = ${JSON.stringify({ v: 2, origin, surface, build: 'test', ...(root ? { root } : {}) })};
      window.webkit = { messageHandlers: { zolveryBridge: { postMessage: (s) => window.__answer(s) } } };
    }`,
  );
  const all = (call: string) => heard.filter((h) => h.call === call).map((h) => h.args);
  /** Waits for a call whose arguments pass. */
  const find = async (call: string, ok: (args: any) => boolean = () => true) => {
    await expect.poll(() => all(call).some(ok), { message: call }).toBe(true);
    return all(call).find(ok);
  };
  const tell = (event: string, data: object = {}) =>
    page.evaluate(
      (json) => (window as any).__zolveryBridge.receive(json) as boolean,
      JSON.stringify({ v: 2, event, data }),
    );
  return { heard, says, all, find, tell };
}
