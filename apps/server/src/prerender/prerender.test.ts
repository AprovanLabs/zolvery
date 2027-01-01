import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { GUEST, PRERENDERED_FILE, prerenderedPage, prerenderPages } from 'zolvery/platform';
import { BILLING, defineFeature, NO_BILLING, OFFERED_PROVIDERS } from '../core/app';
import { fakeIssuer } from '../core/auth';
import { testServer } from '../core/testing';
import privacy from '../privacy';
import prerender from '.';

const built = prerenderPages(['/', '/privacy'], (path, r) => {
  if (path === '/') return `<h1>Home</h1><p>${r.actor.plan ? 'Plans' : 'Free'}</p>`;
  const c = r.privacy.contact;
  return [
    '<h2>Privacy</h2>',
    `<p>${r.signIn ? ['in', ...(r.providers ?? [])].join(' ') : 'closed'}</p>`,
    `<p>${r.actor.plan ? 'plans' : r.privacy.plans ? 'told' : 'free'}</p>`,
    r.privacy.emailStays ? '<p>stays</p>' : '',
    (r.privacy as { later?: true }).later ? '<p>later</p>' : '',
    c ? `<p>${c.email ? 'email' : 'visit'} <a href="${c.href}">${c.label}</a></p>` : '<p>none</p>',
  ].join('');
});

const shell = (file: string | null = JSON.stringify(built)) =>
  defineFeature({
    name: 'a-shell',
    setup({ config }) {
      mkdirSync(join(config.distDir, 'web'));
      writeFileSync(join(config.distDir, 'web/index.html'), '<body><div id="root"></div></body>');
      if (file) writeFileSync(join(config.distDir, PRERENDERED_FILE), file);
    },
  });

const other = defineFeature({
  name: 'b-other',
  setup(app) {
    app.dress(() => async (html) => ({ html: `${html}!`, headers: { 'x-other': '1' } }));
  },
});

it('keeps only the versions that differ', () => {
  expect(built.pages['/']).toEqual([
    expect.any(Number),
    { uses: ['plans'], versions: expect.objectContaining({ off: expect.any(Number) }) },
  ]);
  const reader = { actor: GUEST, signIn: true, providers: [], privacy: { contact: null } };
  expect(prerenderedPage(built, '/', reader, String)).toBe('<h1>Home</h1><p>Free</p>');
  const later = { ...reader, privacy: { contact: null, emailStays: true, later: true } as const };
  expect(prerenderedPage(built, '/privacy', later, String)).toContain('<p>stays</p><p>later</p>');
  expect(prerenderedPage(built, '/toString', reader, String)).toBeNull();
  expect(prerenderedPage(built, 'toString', reader, String)).toBeNull();
});

it('serves the version that fits this server, hidden in the page', async () => {
  const s = await testServer([shell(), other, privacy, prerender], {
    env: { PRIVACY_CONTACT: 'https://example.com/help?a=1&b=$&' },
  });
  try {
    const get = async (path: string) => (await fetch(s.url + path)).text();
    const res = await fetch(`${s.url}/`);
    expect(res.headers.get('x-other')).toBe('1');
    expect(await res.text()).toBe(
      '<body><div id="root"><div style="display:none"><h1>Home</h1><p>Free</p></div></div></body>!',
    );
    expect(await get('/terms')).toBe('<body><div id="root"></div></body>!');
    const page = await get('/privacy/');
    expect(page).toContain('<p>in</p><p>free</p><p>visit');
    expect(page).toContain('href="https://example.com/help?a=1&amp;b=$&amp;">example.com</a>');

    s.app.issuer = { ...fakeIssuer(), providers: ['apple', 'google'] };
    s.app.services.provide(OFFERED_PROVIDERS, () => [...(s.app.issuer?.providers ?? [])]);
    s.app.services.provide(BILLING, {
      ...NO_BILLING,
      disclosed: () => true,
      entitle: async (a) => ({ ...a, plan: 'free' }),
    });
    expect(await get('/privacy')).toContain('<p>in apple google</p><p>plans</p>');
    s.app.issuer = null;
    expect(await get('/privacy')).toContain('<p>closed</p>');
  } finally {
    await s.close();
  }
});

it('leaves pages alone without a build', async () => {
  const s = await testServer([shell(null), privacy, prerender]);
  expect(await (await fetch(`${s.url}/`)).text()).toBe('<body><div id="root"></div></body>');
  await s.close();
});
