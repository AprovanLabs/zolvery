// Adapted from Patchwork. Copyright (c) 2026 Aprovan Labs, MIT. See the LICENSE in @aprovan/patchwork.
// Tries to escape a game frame in a real browser.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type FrameDocument, frameDocument, manifestFor } from '@aprovan/patchwork/frame';
import { expect, type Page, test } from '@playwright/test';
import { build } from 'esbuild';
import { compileGame, frameKit, type KitBuild } from 'zolvery/compile';

const listen = (s: Server) =>
  new Promise<string>((r) =>
    s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)),
  );

let kit: KitBuild;
let home: Server;
let outside: Server;
let HOME: string;
let OUT: string;
const hits: string[] = [];
const docs = new Map<string, FrameDocument>();

const HARNESS = `
import { mountFrame, manifestFor } from '@aprovan/patchwork/host';
window.mount = async (src, services, inputs) => {
  window.frame?.unmount();
  const log = (window.log = { calls: [], stops: [], errors: [], height: 0 });
  window.frame = mountFrame({
    target: document.body, src, inputs, manifest: manifestFor('t', services),
    call: (ns, op, args) => { log.calls.push([ns, op, args]); return { ok: true }; },
    onResize: (h) => { log.height = h; window.frame.iframe.style.height = h + 'px'; },
    onError: (e) => log.errors.push(e), onStop: (e) => log.stops.push(e),
  });
  window.frame.iframe.style.width = '600px';
  return window.frame.ready.then(() => 'ok', (e) => e.message);
};`;

test.beforeAll(async () => {
  kit = JSON.parse(readFileSync('dist/kit.json', 'utf8'));
  const harness = await build({
    stdin: { contents: HARNESS, resolveDir: process.cwd() },
    bundle: true,
    write: false,
    format: 'iife',
  });
  outside = createServer((req, res) => {
    hits.push(req.url!);
    res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x');
  });
  outside.on('upgrade', (req, s) => {
    hits.push(req.url!);
    s.destroy();
  });
  OUT = await listen(outside);
  home = createServer((req, res) => {
    const doc = docs.get(req.url!);
    if (doc) return res.writeHead(200, doc.headers).end(doc.html);
    if (req.url === '/h.js')
      return res
        .writeHead(200, { 'content-type': 'text/javascript' })
        .end(harness.outputFiles[0].text);
    if (req.url === '/') {
      return res
        .writeHead(200, {
          'content-type': 'text/html',
          'content-security-policy': "script-src 'self'; frame-src 'self'",
        })
        .end('<!doctype html><body><script src="/h.js"></script>');
    }
    if (req.url !== '/favicon.ico') hits.push(req.url!);
    res.writeHead(404).end();
  });
  HOME = await listen(home);
});

test.afterAll(() => {
  for (const s of [home, outside]) {
    s.closeAllConnections();
    s.close();
  }
});

test.beforeEach(async ({ page }) => {
  hits.length = 0;
  await page.goto(HOME);
});

async function mount(
  page: Page,
  source: string,
  services: string[] = [],
  inputs: object = { turn: [] },
) {
  const out = await compileGame({ 'game.tsx': `${source}\nexport const game = {};` }, kit);
  const doc = frameDocument({
    runtime: frameKit(kit.frame, out.uses).runtime,
    code: out.view,
    manifest: manifestFor('t', services),
  });
  docs.set(`/f/${doc.hash}`, doc);
  return page.evaluate(([s, v, i]) => (window as any).mount(s, v, i), [
    `/f/${doc.hash}`,
    services,
    inputs,
  ] as const);
}
const log = (page: Page) => page.evaluate(() => (window as any).log);

async function probe(
  page: Page,
  body: string,
  services: string[] = [],
): Promise<Record<string, string>> {
  const source = `import { useEffect, useState } from 'react';
const OUT = ${JSON.stringify(OUT)}, HOME = ${JSON.stringify(HOME)};
const tries = {};
const t = async (name, fn) => {
  try {
    await Promise.race([Promise.resolve().then(fn), new Promise((_, no) => setTimeout(no, 800))]);
    tries[name] = 'allowed';
  } catch { tries[name] = 'blocked'; }
};
const load = (el) => new Promise((ok, no) => { el.onload = ok; el.onerror = no; document.body.appendChild(el); });
const forge = (id, namespace, procedure, args = [{}]) => new Promise((ok, no) => {
  addEventListener('message', (e) => e.data.id === id && (e.data.payload.error ? no() : ok()));
  parent.postMessage({ type: 'service-call', id, payload: { namespace, procedure, args } }, '*');
});
const deny = (ok) => { if (!ok) throw 0; };
export default function P() {
  const [r, set] = useState('');
  useEffect(() => { (async () => { ${body} })().then(() => set(JSON.stringify(tries))); }, []);
  return <pre id="r">{r}</pre>;
}`;
  expect(await mount(page, source, services)).toBe('ok');
  const pre = page.frameLocator('iframe').locator('#r', { hasText: '{' });
  return JSON.parse((await pre.textContent())!);
}
const allBlocked = (r: Record<string, string>) => {
  expect(Object.keys(r).length).toBeGreaterThan(0);
  for (const [k, v] of Object.entries(r)) expect(v, k).toBe('blocked');
};

test('storage, the parent, and popups are out of reach', async ({ page }) => {
  allBlocked(
    await probe(
      page,
      `
    await t('cookie', () => document.cookie);
    await t('local', () => localStorage.getItem('x'));
    await t('session', () => sessionStorage.length);
    await t('idb', () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = no; }));
    await t('parent', () => parent.document.title);
    await t('top', () => top.location.href);
    await t('popup', () => deny(window.open(OUT + '/popup')));
    await t('origin', () => deny(origin !== 'null'));`,
    ),
  );
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  expect((await log(page)).height).toBeGreaterThan(0);
});

test('the network and injected scripts are blocked', async ({ page }) => {
  allBlocked(
    await probe(
      page,
      `
    await Promise.all([
      t('fetch', () => fetch(OUT + '/fetch')),
      t('home', () => fetch(HOME + '/api/x')),
      t('nocors', () => fetch(OUT + '/nocors', { mode: 'no-cors' })),
      t('xhr', () => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', OUT + '/xhr'); x.onload = ok; x.onerror = no; x.send(); })),
      t('ws', () => new Promise((ok, no) => { const s = new WebSocket(OUT.replace('http', 'ws')); s.onopen = ok; s.onerror = no; })),
      t('sse', () => new Promise((ok, no) => { const s = new EventSource(OUT + '/sse'); s.onopen = ok; s.onerror = no; })),
      t('img', () => { const i = new Image(); i.src = OUT + '/img'; return load(i); }),
      t('script', () => { const s = document.createElement('script'); s.src = OUT + '/s.js'; return load(s); }),
      t('worker', () => new Worker(OUT + '/w.js')),
      t('rtc', () => new RTCPeerConnection()),
      t('eval', () => eval('1')),
      t('inline', () => { const s = document.createElement('script'); s.textContent = 'window.pwned = 1'; document.body.appendChild(s); deny(window.pwned); }),
    ]);
    navigator.sendBeacon(OUT + '/beacon', 'x');
    const st = document.createElement('style');
    st.textContent = '@import url(' + OUT + '/i.css); body{background:url(' + OUT + '/bg)}';
    document.head.appendChild(st);
    const d = document.createElement('div');
    d.innerHTML = '<link rel=prefetch href="' + OUT + '/pf"><video src="' + OUT + '/v"></video><iframe src="' + OUT + '/if"></iframe>';
    document.body.appendChild(d);`,
    ),
  );
  await page.waitForTimeout(400);
  expect(hits).toEqual([]);
});

test('links and forms stay put, and leaving removes the frame', async ({ page }) => {
  const f = page.frameLocator('iframe');
  expect(
    await mount(
      page,
      `export default () => <div><a href="${OUT}/a">out</a> <a href="${OUT}/b" target="_top">top</a>
      <form action="${OUT}/c" method="post"><button>send</button></form></div>`,
    ),
  ).toBe('ok');
  for (const n of ['out', 'top', 'send']) await f.getByText(n, { exact: true }).click();
  await page.waitForTimeout(300);
  expect((await log(page)).stops).toEqual([]);
  for (const to of [`${OUT}/nav`, 'about:blank']) {
    await mount(
      page,
      `export default () => <button onClick={() => { location.href = ${JSON.stringify(to)}; }}>go</button>`,
    );
    await f.getByText('go').click();
    await expect(page.locator('iframe')).toHaveCount(0);
  }
  expect(page.url()).toBe(`${HOME}/`);
  expect(hits).toEqual([]);
});

test('only granted, well-formed calls arrive', async ({ page }) => {
  allBlocked(
    await probe(
      page,
      `await t('none', () => window.tools.match.move({})); await t('forged', () => forge('a', 'match', 'move'));`,
    ),
  );
  expect((await log(page)).calls).toEqual([]);

  const r = await probe(
    page,
    `await t('granted', () => window.tools.match.move({ name: 'go' }));
    await t('other', () => forge('b', 'admin', 'wipe'));
    await Promise.all([
      t('big', () => forge('c', 'match', 'move', [{ x: 'y'.repeat(50000) }])),
      t('bad', () => forge('d', 'match', '../x')),
    ]);
    parent.postMessage({ type: 'widget-resize', height: Infinity }, '*');
    parent.postMessage('junk', '*');`,
    ['match'],
  );
  expect(r).toEqual({ granted: 'allowed', other: 'blocked', big: 'blocked', bad: 'blocked' });
  await page.evaluate(() =>
    window.postMessage(
      {
        type: 'service-call',
        id: 'q',
        payload: { namespace: 'match', procedure: 'move', args: [{}] },
      },
      '*',
    ),
  );
  await page.waitForTimeout(100);
  expect((await log(page)).calls).toEqual([['match', 'move', { name: 'go' }]]);
});

test('floods and replayed handshakes stop the frame', async ({ page }) => {
  for (const body of [
    `for (let i = 0; i < 5000; i++) parent.postMessage({ type: 'x' }, '*');`,
    `parent.postMessage({ type: 'widget-ready' }, '*');`,
  ]) {
    await mount(page, `export default () => <button onClick={() => { ${body} }}>go</button>`);
    await page.frameLocator('iframe').getByText('go').click();
    await expect(page.locator('iframe')).toHaveCount(0);
  }
});

test('errors surface, forms submit, and updates keep state', async ({ page }) => {
  const f = page.frameLocator('iframe');
  expect(await mount(page, `export default () => { throw new Error('boom'); }`)).toMatch(/boom/);
  expect(await mount(page, `throw new Error('early'); export default () => null;`)).toMatch(
    /early/,
  );
  expect(await mount(page, `export default () => <p>{"</script><b><!--"}</p>`)).toBe('ok');
  await expect(f.getByText('</script><b><!--')).toBeVisible();
  expect(
    await mount(
      page,
      `import { useState } from 'react';
      export default function C({ state }) {
        const [n, set] = useState(0);
        return <form onSubmit={(e) => { e.preventDefault(); set(n + 1); }}><input aria-label="i" /><button>{state}:{n}</button></form>;
      }`,
      [],
      { state: 'a', turn: [] },
    ),
  ).toBe('ok');
  await f.getByText('a:0').click();
  await f.getByLabel('i').press('Enter');
  await expect(f.getByText('a:2')).toBeVisible();
  await page.evaluate(() => (window as any).frame.update({ state: 'b', turn: [] }));
  await expect(f.getByText('b:2')).toBeVisible();
});
