import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer, planConfig } from './billing-server';
import { fits, gameAction, idOf, openPanel, signIn, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
let context: BrowserContext;
let page: Page;
test.beforeAll(async () => {
  s = await billingServer({
    ZOLVERY_FLAGS: 'zolvery-billing,zolvery-matchmaking',
    ...planConfig({
      tiers: {
        free: {
          grants: {
            'game.offline': false,
            'table.seek': false,
            'games.daily': 2,
            'archive.days': 3,
          },
        },
      },
    }),
  });
});
test.afterAll(() => s?.close());
test.beforeEach(async ({ browser }) => {
  context = await browser.newContext({ baseURL: s.url, serviceWorkers: 'allow' });
  page = await context.newPage();
});
test.afterEach(() => context.close());

const frame = () => page.locator('.game-frame[data-ready]');
const capped = () => page.getByRole('heading', { name: "That's all for today" });
const play = async (slug: string) => {
  await page.goto(`/play/${slug}?mode=local`);
  await expect(frame()).toBeVisible();
};

for (const member of [true, false])
  test(`caps the different games ${member ? 'an account' : 'a visitor'} plays in a day @phone`, async () => {
    if (member) await signIn(context.request, unique('cap'));
    await play('tic-tac-toe');
    await play('reversi');
    await play('tic-tac-toe');
    await page.goto('/play/checkers?mode=local');
    await expect(capped()).toBeVisible();
    await expect(page.getByText("You've played today's 2 games.")).toBeVisible();
    await expect(page.getByText('With Zolvery Pro, you can play as many games')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await page.getByRole('link', { name: 'See Pro' }).click();
    await expect(page).toHaveURL(/\/plans/);
    if (!member) return;
    await s.subscribe(context.request);
    await play('checkers');
  });

test('uses the configured number of free past days', async () => {
  await signIn(context.request, unique('arc'));
  await page.goto('/archive/crossword');
  await expect(page.getByText('The last 3 days are free to play.')).toBeVisible();
});

test('keeps finding players for the plan that includes it', async () => {
  await signIn(context.request, unique('seek'));
  await page.goto('/find-players');
  await expect(page.getByText('Finding players comes with Zolvery Pro.')).toBeVisible();
  await s.subscribe(context.request);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Find someone to play with' })).toBeVisible();
});

test('keeps offline play for the plan that includes it', async () => {
  await signIn(context.request, unique('off'));
  await page.goto('/play/chess');
  await page.getByRole('button', { name: 'Save offline' }).click();
  const ask = page.getByRole('dialog', { name: 'Play offline' });
  await expect(ask.getByRole('link', { name: 'See Pro' })).toBeVisible();
  await page.goto('/offline');
  await expect(page.getByText('Offline play comes with Zolvery Pro.')).toBeVisible();

  await s.subscribe(context.request);
  await page.goto('/play/chess');
  await page.getByRole('button', { name: 'Save offline' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await s.subscribe(context.request, 'free');
  await page.goto('/offline');
  await expect(page.getByText('Offline play comes with Zolvery Pro.')).toBeVisible();
  await context.setOffline(true);
  await page.goto('/play/chess');
  await expect(page.getByText('Connect to the internet to keep playing.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Connect to the internet to keep playing.')).toBeVisible();
  await context.setOffline(false);
});

test('leaves these gates out of app store builds', async () => {
  await signIn(context.request, unique('app'));
  await page.goto('/?shell=android');
  await play('tic-tac-toe');
  await play('reversi');
  await play('checkers');
  await page.goto('/offline');
  await expect(page.getByText('These games work without a connection')).toBeVisible();
});

test('shows moderators the settings in force', async () => {
  await signIn(context.request, 'e2e-mod');
  await page.goto('/moderation/settings');
  const c = page.getByRole('article', { name: 'Setting zolvery-plans' });
  await expect(c).toContainText('Custom');
  await c.getByText('Show settings').click();
  await expect(c.getByText('"games.daily"')).toBeVisible();
});

test.describe('more entitlements', () => {
  let v: Awaited<ReturnType<typeof billingServer>>;
  let mine: BrowserContext;
  let p: Page;
  test.beforeAll(async () => {
    v = await billingServer({
      ZOLVERY_FLAGS: 'zolvery-billing,zolvery-matchmaking,zolvery-voice,zolvery-voice-navigation',
      ZOLVERY_AI_FAKE: '1',
      ...planConfig({
        tiers: {
          free: {
            grants: {
              'voice.play': false,
              'table.matched': 3,
              'game.favorites': 1,
              'game.saved': 2,
              'account.photo': false,
            },
          },
          pro: { grants: { 'voice.commands': 2, 'voice.navigate': false, 'ai.credits': 100 } },
        },
        upsells: { 'account.photo': 'Show your face with {plan}.' },
      }),
    });
  });
  test.afterAll(() => v?.close());
  test.beforeEach(async ({ browser }, info) => {
    const { viewport, isMobile, hasTouch } = info.project.use;
    mine = await browser.newContext({
      baseURL: v.url,
      viewport,
      isMobile,
      hasTouch,
      serviceWorkers: 'allow',
    });
    p = await mine.newPage();
    await p.addInitScript(() => {
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    });
    await signIn(mine.request, unique('ent'));
  });
  test.afterEach(() => mine.close());

  test('offers voice control and then more commands @phone', async () => {
    await p.goto('/play/chess');
    await p
      .getByRole('group', { name: 'Voice control' })
      .getByRole('button', { name: 'Voice' })
      .click();
    const offer = p.getByRole('dialog', { name: 'Play by voice' });
    await expect(offer).toContainText('Voice control comes with Zolvery Pro.');
    expect(await fits(p)).toBe(true);
    await offer.getByRole('link', { name: 'See Pro' }).click();
    await expect(p).toHaveURL(/\/plans/);

    await v.subscribe(mine.request);
    await p.goto('/play/chess?mode=local');
    await (await gameAction(p, 'Voice control')).click();
    await p.getByRole('button', { name: 'Turn on' }).click();
    const panel = await openPanel(p);
    await expect(panel.getByText('You can use 2 more voice commands today.')).toBeVisible();
    await expect(panel.getByRole('link', { name: 'See Max' })).toBeVisible();
    await p.reload();
    for (let i = 0; i < 3; i++) {
      await p.getByLabel('Command').fill('jump smoothie');
      const sent = p.waitForResponse((r) => r.url().endsWith('/api/voice/decide'));
      await p.getByLabel('Command').press('Enter');
      await sent;
    }
    const more = p.getByRole('dialog', { name: '1,500 voice commands a day' });
    await expect(more).toContainText("You've used today's 2 voice commands.");
    await more.getByRole('button', { name: 'Not now' }).click();
    await expect(more).toHaveCount(0);

    await p.goto('/account');
    await p.getByRole('switch', { name: 'Voice navigation' }).click();
    await expect(
      p.getByRole('dialog', { name: 'Navigate by voice' }).getByRole('link', { name: 'See Max' }),
    ).toBeVisible();
  });

  test('follows refusals and shows what is left @phone', async () => {
    await mine.request.post('/api/favorites/reversi', {
      data: { account: await idOf(mine.request), on: true },
    });
    await p.goto('/play/chess');
    await p.locator('.topbar').getByRole('button', { name: 'Favorite', exact: true }).click();
    const toast = p.getByRole('alert');
    await expect(toast).toContainText('With Zolvery Pro, you can keep 200 favorites.');
    await expect(toast.getByRole('link', { name: 'See Pro' })).toBeVisible();

    await p.goto('/find-players');
    await expect(p.getByText('You can play 3 more matched games today.')).toBeVisible();
    expect(await fits(p)).toBe(true);

    await p.goto('/account');
    await p.getByRole('button', { name: 'Add picture' }).click();
    await expect(p.getByRole('dialog')).toContainText('Show your face with Zolvery Pro.');
  });

  test('limits games saved offline', async () => {
    for (const g of ['chess', 'reversi']) {
      await p.goto(`/play/${g}`);
      await p.getByRole('button', { name: 'Save offline' }).click();
      await expect(p.getByRole('button', { name: 'Saved' })).toBeVisible();
    }
    await p.goto('/play/checkers');
    await p.getByRole('button', { name: 'Save offline' }).click();
    await expect(p.getByRole('dialog')).toContainText('With Zolvery Pro, you get 20 saved games.');
    await p.goto('/offline');
    await expect(p.getByText('2 of 2')).toBeVisible();
    await expect(p.getByText('Save 20 games offline')).toBeVisible();
  });
});
