import { type APIRequestContext, expect, type Page, request } from '@playwright/test';

export const unique = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

export async function signIn(api: APIRequestContext, code: string) {
  const start = await api.get('/api/auth/signin', { maxRedirects: 0 });
  const state = new URL(start.headers().location, 'http://x').searchParams.get('state')!;
  await api.get(`/api/auth/callback?${new URLSearchParams({ state, code })}`, {
    maxRedirects: 0,
  });
  await api.post('/api/account/name', { data: { name: code } });
}

/** Signs the page in as a new maker. */
export async function maker(page: Page, baseURL: string) {
  const code = unique('mk');
  await signIn(page.request, code);
  const mod = await request.newContext({ baseURL });
  await signIn(mod, 'e2e-mod');
  const { token } = await (await mod.post('/api/invites', { data: { note: code } })).json();
  await mod.dispose();
  expect((await page.request.post('/api/invites/accept', { data: { token } })).ok()).toBe(true);
  return code;
}
