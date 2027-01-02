import { expect, type Page, test } from '@playwright/test';
import { ANDROID_SHELL, SHELL_PARAM, VOICE_READERS, type VoiceReader } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { nativeApp } from './native-app';
import { fits } from './people';

const ABOUT =
  'Zolvery is a place to play and make small games. Sign in to keep your scores and join leaderboards.';

test('says what Zolvery is on the home page @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('footer').getByText(ABOUT)).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('leaves that line out of the apps', async ({ page, baseURL }) => {
  const terms = page.getByRole('link', { name: 'Terms' });
  await page.goto(`/?${SHELL_PARAM}=${ANDROID_SHELL}`);
  await expect(terms).toBeVisible();
  await expect(page.getByText(ABOUT)).toHaveCount(0);
  await page.evaluate(() => sessionStorage.clear());
  await nativeApp(page, baseURL!, 'app');
  await page.goto('/');
  await expect(terms).toBeVisible();
  await expect(page.getByText(ABOUT)).toHaveCount(0);
});

test('sends the text in the HTML without showing it early', async ({ browser, request }) => {
  const home = await (await request.get('/')).text();
  expect(home).toContain(ABOUT);
  expect(home).toContain('href="/privacy"');
  const policy = await (await request.get('/privacy')).text();
  expect(policy).toContain('Signing in with Apple or Google');
  expect(policy).toContain('href="mailto:privacy@example.test"');
  expect(await (await request.get('/terms')).text()).toContain('<div id="root"></div>');

  const still = await browser.newContext({ javaScriptEnabled: false });
  const page = await still.newPage();
  await page.goto('/privacy');
  await expect(page.locator('main')).toBeHidden();
  expect(await page.locator('#root').boundingBox()).toMatchObject({ height: 0 });
  await still.close();
});

async function samePolicy(page: Page, base = '') {
  const html = await (await page.request.get(`${base}/privacy`)).text();
  await page.goto(`${base}/privacy`);
  await expect(page.getByRole('heading', { name: 'Questions' })).toBeVisible();
  const sent = await page.evaluate(
    (h) => new DOMParser().parseFromString(h, 'text/html').querySelector('main')!.textContent,
    html,
  );
  expect(await page.locator('main').textContent()).toBe(sent);
  return sent;
}

test('sends the same policy the app shows', async ({ page }) => {
  await samePolicy(page);
  const s = await billingServer({ SIGN_IN_PROVIDERS: 'apple,google' });
  try {
    const sent = await samePolicy(page, s.url);
    expect(sent).toContain('Paid plans');
    expect(sent).toContain("Apple's instructions");
  } finally {
    await s.close();
  }
});

test('sends the same policy while voice control is on', async ({ page }) => {
  const s = await billingServer({
    ZOLVERY_FLAGS:
      'zolvery-voice,zolvery-voice-navigation,zolvery-widget-matches,zolvery-mini-mode,zolvery-friends,zolvery-matchmaking,zolvery-screening',
    ZOLVERY_AI_FAKE: '1',
  });
  try {
    const facts = await (await page.request.get(`${s.url}/api/privacy`)).json();
    expect(facts).toMatchObject({
      widgets: true,
      watch: true,
      friends: true,
      matchmakingOnWeb: true,
      screening: true,
      voiceNavigation: true,
      voiceNavigationOnWeb: true,
    });
    expect(await samePolicy(page, s.url)).toContain(VOICE_READERS[facts.voice as VoiceReader]);
  } finally {
    await s.close();
  }
});
