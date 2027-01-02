import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { IOS_AGENT } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { draft, fits, maker, moderator, pick, signIn, source, unique, write } from './people';

test('tells moderators how to turn AI building on', async ({ page }) => {
  await signIn(page.request, 'e2e-mod');
  await page.goto('/make');
  await expect(page.getByText('AI game building is off')).toBeVisible();
  await expect(page.getByLabel('Describe your game')).toHaveCount(0);
});

test.describe('with AI building on', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_AI_FAKE: '1', ZOLVERY_AI_BUDGET: '2' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ baseURL: s.url });
    page = await context.newPage();
  });
  test.afterEach(() => context.close());

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const box = () => page.getByLabel('Ask for a change');
  const proposal = () => page.getByRole('region', { name: 'Proposed change' });
  const nameOf = async (id: string) =>
    (await (await page.request.get(`/api/maker/games/${id}`)).json()).name;

  async function open() {
    await maker(page, s.url);
    const d = await draft(page, { 'game.tsx': source('Before') });
    await page.goto(`/make/${d.id}`);
    await expect(page.getByRole('heading', { name: 'What would you change?' })).toBeVisible();
    return d;
  }
  const loaded = (img: ReturnType<Page['locator']>) =>
    img.evaluate((i: HTMLImageElement) => i.naturalWidth > 0);
  const ask = async (text: string) => {
    await box().fill(text);
    await button('Send').click();
  };

  test('a subscriber builds a game from a description @phone', async ({ isMobile }) => {
    test.slow();
    await signIn(page.request, unique('pay'));
    await page.goto('/make');
    await expect(page.getByRole('heading', { name: 'Make your own games with AI' })).toBeVisible();
    await page.getByRole('link', { name: 'See Max' }).click();
    await expect(page.getByRole('heading', { name: 'Zolvery Max' })).toBeVisible();
    await button('Get Max').click();
    await page.getByRole('checkbox').check();
    await button('Continue to payment').click();
    await page.getByRole('button', { name: /^Pay \$/ }).click();
    await page.getByRole('link', { name: 'Make a game' }).click();

    await expect(button('Continue')).toBeDisabled();
    await page.getByRole('checkbox', { name: "I'm 18 or older" }).check();
    await button('Continue').click();
    await expect(page.getByText('500 credits left')).toBeVisible();
    await expect(page.getByText(/about \d+ credit/)).toHaveCount(0);
    const balance = page.getByRole('region', { name: 'AI credits' });
    await expect(balance).not.toContainText('Renews');
    await balance.getByRole('link', { name: 'Manage plan' }).click();
    await expect(page.getByRole('heading', { name: 'Subscription' })).toBeVisible();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await pick(page.getByLabel('Quality'), 'standard');
    await pick(page.getByLabel('Quality'), 'best');
    expect(await fits(page)).toBe(true);

    const describe = page.getByLabel('Describe your game');
    await describe.fill('fail');
    await button('Build game').click();
    await expect(page.getByRole('alert')).toContainText("The AI service couldn't answer.");
    await expect(page.getByText('No credits were used.')).toBeVisible();
    await expect(describe).toHaveValue('fail');

    await describe.fill('Lucky Dice');
    await button('Build game').click();
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Private', { exact: true })).toBeVisible();
    await expect(button('Publish')).toHaveCount(0);
    expect(await fits(page)).toBe(true);
    if (isMobile) await button('Design').click();
    await expect(page.getByText('Made Lucky Dice.')).toBeVisible();
    await expect(page.getByText('486 credits left')).toBeVisible();
    await button('Edit icon').click();
    const art = page.getByRole('dialog', { name: 'Game icon' });
    await expect(art.getByRole('region', { name: 'AI credits' })).toContainText('486 credits left');
    await expect(art.getByText(/about \d+ credit/)).toHaveCount(0);
    await expect(art.getByRole('link', { name: 'Manage plan' })).toBeVisible();
    await art.getByRole('button', { name: 'Close' }).click();
    await ask('Luckier Dice');
    await button('Keep').click({ timeout: 20_000 });
    await expect(page.getByText('Kept the change')).toBeVisible();
    await page.getByRole('link', { name: 'My games' }).first().click();
    const row = page.getByRole('link', { name: /Luckier Dice/ });
    await expect(row).toBeVisible();
    await expect.poll(() => loaded(row.locator('img'))).toBe(true);
    await expect(page.getByText('Work on your computer')).toHaveCount(0);
  });

  test('proposes a change to keep or discard @phone', async ({ isMobile }) => {
    const d = await open();
    await expect(button('Send')).toBeDisabled();

    await ask('After');
    if (isMobile) {
      await expect(page.getByText('Previewing this change')).toBeVisible();
      expect(await fits(page)).toBe(true);
      await button('Design').click();
    } else await expect(page.getByText('Previewing this change')).toBeVisible();
    await expect(proposal()).toContainText('Renamed the game to After.');
    await proposal().getByText('See the code').click();
    await expect(proposal().locator('[data-kind="del"].ai-line')).toContainText("name: 'Before'");
    await expect(proposal().locator('[data-kind="add"].ai-line')).toContainText("name: 'After'");
    expect(await fits(page)).toBe(true);

    await proposal().getByRole('button', { name: 'Discard' }).click();
    await expect(page.getByText('Discarded')).toBeVisible();
    expect(await nameOf(d.id)).toBe('Before');

    await box().fill('Later');
    await box().press('Enter');
    await button('Keep').click();
    await expect(page.getByText('Kept the change')).toBeVisible();
    expect(await nameOf(d.id)).toBe('Later');
    await button('Undo').click();
    await expect.poll(() => nameOf(d.id)).toBe('Before');

    // The conversation outlives the page.
    await page.reload();
    await expect(page.getByText('Renamed the game to Later.')).toBeVisible();
  });

  test('builds on a proposal and takes a kept one back', async () => {
    const d = await open();
    await ask('One');
    await expect(proposal()).toContainText('Renamed the game to One.');
    await button('Before').click();
    await expect(page.getByText('Before this change')).toBeVisible();
    await ask('Two');
    await expect(proposal()).toContainText('Renamed the game to Two.');
    await expect(proposal()).toHaveCount(1);
    await button('Keep').click();
    await button('Take back').click();
    await expect.poll(() => nameOf(d.id)).toBe('Before');
  });

  test('draws, changes, and keeps an icon @phone', async ({ browser, isMobile }) => {
    const d = await open();
    const iconOf = async () =>
      (await (await page.request.get(`/api/maker/games/${d.id}`)).json()).files['icon.svg'] ?? '';
    await expect(page.getByText('No icon yet')).toBeVisible();
    await button('Add icon').click();
    const dialog = page.getByRole('dialog', { name: 'Game icon' });
    const describe = dialog.getByLabel('Describe the icon');
    const drawn = dialog.getByRole('region', { name: 'Proposed icon' });

    await describe.fill('fail');
    await button('Draw icon').click();
    await expect(dialog.getByRole('alert')).toContainText("The AI service couldn't answer.");
    await describe.fill('');
    await button('Draw an icon').click();
    await expect(drawn).toContainText('Here is a new icon.');
    await describe.fill('Make it pink');
    await describe.press('Enter');
    await expect(drawn).toContainText('Here is your icon with that change.');
    expect(await fits(page)).toBe(true);
    expect(await iconOf()).toBe('');

    // A proposal waits while the dialog is closed.
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByText('A new icon is ready to review')).toBeVisible();
    await button('View icon').click();
    await button('Keep icon').click();
    await expect(page.getByText('Kept the icon')).toBeVisible();
    expect(await iconOf()).toContain('#ff9ec4');
    await expect.poll(() => loaded(page.locator('img.game-icon').first())).toBe(true);

    await button('Edit icon').click();
    await describe.fill('Make it green');
    await button('Redraw').click();
    await expect(drawn).toContainText('Here is your icon with that change.');
    expect(await fits(page)).toBe(true);
    if (isMobile) {
      await button('Discard').click();
      await button('Remove this icon').click();
      await expect.poll(iconOf).toBe('');
      return;
    }
    await drawn.getByRole('button', { name: 'Report suggestion' }).click();
    const report = page.getByRole('dialog').filter({ hasText: 'Moderators will see' });
    await report.getByLabel('Offensive or hateful').check();
    await report.getByRole('button', { name: 'Send report' }).click();
    await button('Done').click();
    await expect(drawn).toHaveCount(0);
    await page.goto('/make');
    await expect
      .poll(() => loaded(page.getByRole('link', { name: /Before/ }).locator('img')))
      .toBe(true);

    const mod = await moderator(s.url);
    const other = await browser.newContext({
      baseURL: s.url,
      storageState: await mod.storageState(),
    });
    await mod.dispose();
    const review = await other.newPage();
    await review.goto('/moderation');
    const item = review
      .getByRole('listitem', { name: 'AI suggestion: Before' })
      .filter({ hasText: 'Make it green' });
    await expect.poll(() => loaded(item.getByAltText('The icon AI drew'))).toBe(true);
    await item.getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(item).toHaveCount(0);
    await other.close();
  });

  test('replaces an uploaded picture with a drawn icon', async () => {
    await maker(page, s.url);
    const png = {
      base64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    };
    const files = { 'game.tsx': source('Pictured'), 'icon.png': png };
    const d = await (await page.request.post('/api/maker/games', { data: { files } })).json();
    const saved = async () =>
      (await (await page.request.get(`/api/maker/games/${d.id}`)).json()).files;
    await page.goto(`/make/${d.id}`);
    await button('Replace icon').click();
    await expect(page.getByText('This icon is an uploaded picture.')).toBeVisible();
    await button('Draw an icon').click();
    await button('Keep icon').click();
    await expect(page.getByText('Kept the icon')).toBeVisible();
    expect(Object.keys(await saved()).sort()).toEqual(['game.tsx', 'icon.svg']);
    await button('Edit icon').click();
    await button('Go back to the previous one').click();
    await expect.poll(saved).toEqual(files);
  });

  test('reports an offensive suggestion to moderators', async ({ browser }) => {
    await open();
    const asked = unique('Rude');
    await ask(asked);
    const flag = button('Report suggestion');
    await flag.click();
    await button('Cancel').click();
    await flag.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Moderators will see your name, your request');
    await dialog.getByLabel('Offensive or hateful').check();
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await button('Done').click();
    await expect(proposal()).toHaveCount(0);
    await button('Code').click();
    await expect(page.locator('.cm-content')).toContainText("name: 'Before'");

    const mod = await moderator(s.url);
    const other = await browser.newContext({
      baseURL: s.url,
      storageState: await mod.storageState(),
    });
    await mod.dispose();
    const review = await other.newPage();
    await review.goto('/moderation');
    const item = review.getByRole('listitem', { name: 'AI suggestion: Before' }).filter({
      hasText: asked,
    });
    await expect(item).toContainText('Offensive or hateful');
    await item.getByText('Full answer').click();
    await expect(item.locator('pre')).toContainText('<<<EDIT game.tsx');
    await item.getByRole('button', { name: 'Mark reviewed' }).click();
    await expect(item).toHaveCount(0);
    await other.close();
  });

  test('explains failures and lets the maker stop', async () => {
    await open();
    // Unsaved edits go along with the request.
    await button('Code').click();
    await write(page, source('Edited'));
    await button('Design').click();
    await ask('fail');
    await expect(page.getByRole('alert')).toContainText("The AI service couldn't answer.");
    await expect(button('Report suggestion')).toHaveCount(0);
    await ask('nothing');
    await expect(page.getByText('There is nothing to change.')).toBeVisible();
    await ask('break');
    await expect(page.getByRole('alert')).toContainText("didn't pass our checks");
    await page.getByText('What went wrong').click();
    await expect(page.locator('.ai-more .ed-checks')).toBeVisible();

    let held = true;
    await page.route('**/api/assist/jobs/*', async (r) => {
      const res = await r.fetch();
      const j = await res.json();
      await r.fulfill({
        json: held
          ? { ...j, status: 'thinking', changes: undefined }
          : { ...j, status: 'failed', discarded: true, changes: undefined },
      });
    });
    await page.route('**/api/assist/jobs/*/cancel', async (r) => {
      held = false;
      await r.continue();
    });
    await ask('Later');
    await expect(page.getByText('Making the change…')).toBeAttached();
    await button('Stop').click();
    await expect(box()).toHaveValue('Later');
  });

  test('stays off without a model and pauses when the budget is spent', async () => {
    const renewsAt = Date.now() + 3600_000;
    let status: object = { enabled: false, spent: false, renewsAt };
    await page.route('**/api/assist', (r) => r.fulfill({ json: status }));
    await maker(page, s.url);
    const d = await draft(page, { 'game.tsx': source('Before') });
    await page.goto(`/make/${d.id}`);
    await expect(page.locator('.cm-content')).toBeVisible();
    await expect(box()).toHaveCount(0);
    const spent = { enabled: true, spent: true, renewsAt };
    status = spent;
    await page.reload();
    await expect(page.getByText("Today's AI budget is used up.")).toBeVisible();
    await expect(box()).toHaveCount(0);
    status = { ...spent, share: true };
    await page.reload();
    await expect(page.getByText("You've used your share of today's AI budget.")).toBeVisible();
    const credits = { left: 200, month: 500, today: 0, day: 150, renewsAt };
    const balance = page.getByRole('region', { name: 'AI credits' });
    await expect(balance).toHaveCount(0);
    status = { ...spent, spent: false, credits: { ...credits, today: 20 } };
    await page.reload();
    await expect(balance).toContainText('20 more today');
    status = { ...spent, spent: false, credits: { ...credits, left: 30, today: 30 } };
    await page.reload();
    await expect(balance).toContainText('30 credits left');
    await expect(balance).toContainText('Running low');
    status = { ...spent, share: true, credits };
    await page.reload();
    await expect(page.getByText("You've used today's 150 credits.")).toBeVisible();
    status = { ...spent, credits: { ...credits, left: 0 } };
    await page.reload();
    await expect(page.getByText("You've used this month's credits.")).toBeVisible();
    await expect(balance).toContainText('0 credits left');
  });

  test('offers an upgrade beside credits only when one can be bought', async () => {
    // Credits come with the top plan, so a free account stands in for one that can upgrade.
    const renewsAt = Date.now() + 3600_000;
    const credits = { left: 200, month: 500, today: 150, day: 150, renewsAt };
    await page.route('**/api/assist', (r) =>
      r.fulfill({ json: { enabled: true, spent: false, renewsAt, credits } }),
    );
    await maker(page, s.url);
    const d = await draft(page, { 'game.tsx': source('Before') });
    const balance = page.getByRole('region', { name: 'AI credits' });
    await page.goto(`/make/${d.id}`);
    await balance.getByRole('link', { name: 'Upgrade to Max' }).click();
    await expect(page.getByRole('heading', { name: 'Zolvery Max' })).toBeVisible();
    await expect(button('Get Max')).toBeVisible();

    await page.route('**/api/entitlements', async (r) => {
      const e = await (await r.fetch()).json();
      for (const t of e.tiers) t.buy = false;
      await r.fulfill({ json: e });
    });
    await page.goto(`/make/${d.id}`);
    await expect(balance.getByRole('link', { name: 'Manage plan' })).toBeVisible();
    await page.unroute('**/api/entitlements');

    await s.subscribe(page.request, 'max');
    // The Android app leaves the editor out, so the iOS prototype stands in for an app store.
    await page.addInitScript((mark) => {
      const agent = `${navigator.userAgent} ${mark}1`;
      Object.defineProperty(navigator, 'userAgent', { get: () => agent });
    }, IOS_AGENT);
    await page.goto(`/make/${d.id}`);
    await expect(balance.getByRole('link', { name: 'Manage plan' })).toBeVisible();
  });

  test('moderators build without paying and set the AI cap', async () => {
    await signIn(page.request, 'e2e-mod');
    await page.goto('/make');
    await expect(page.getByLabel('Describe your game')).toBeVisible();
    await expect(page.getByText('credits')).toHaveCount(0);
    await page.goto('/moderation/settings');
    const cap = page.getByLabel('Daily cap in dollars');
    await expect(cap).toHaveValue('2.00');
    await cap.fill('5');
    await button('Set cap').click();
    await expect(page.getByRole('alert')).toContainText('from $0 to $2');
    await cap.fill('1.5');
    await button('Set cap').click();
    await expect(page.getByText('Cap updated')).toBeVisible();
    const budget = page.locator('section', {
      has: page.getByRole('heading', { name: 'AI budget' }),
    });
    await expect(budget.locator('.kv', { hasText: /^Spent today/ })).toContainText('of $1.50');
    await expect(page.locator('.kv', { hasText: 'Most per maker' })).toContainText('$0.75');
    await expect(page.getByText('Subscribers with credits')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await cap.fill('2');
    await button('Set cap').click();
    await expect(page.getByText('Cap updated')).toBeVisible();
  });
});
