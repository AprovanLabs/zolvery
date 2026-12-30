import { expect, type Page, test } from '@playwright/test';
import { cleanUp, draft, fits, maker, moderator, signIn, source, unique, write } from './people';

test.afterEach(({ page }) => cleanUp(page));

async function open(page: Page, baseURL: string, isMobile = false) {
  await maker(page, baseURL);
  const d = await draft(page, { 'game.tsx': source('Before') });
  await page.goto(`/make/${d.id}`);
  await expect(page.frameLocator('iframe').getByRole('button', { name: 'Tap' })).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Code' }).click();
  return d;
}

const ask = async (page: Page, text: string) => {
  await page.getByLabel('Ask AI for a change').fill(text);
  await page.getByRole('button', { name: 'Propose' }).click();
};

test('proposes a change to accept or discard @phone', async ({ page, baseURL, isMobile }) => {
  const d = await open(page, baseURL!, isMobile);
  const code = page.locator('.cm-content');
  await expect(page.getByRole('button', { name: 'Propose' })).toBeDisabled();

  await ask(page, 'After');
  const proposal = page.getByRole('region', { name: 'Proposed change' });
  await expect(proposal).toContainText('Renamed the game to After.');
  await expect(proposal.locator('[data-kind="del"].ai-line')).toContainText("name: 'Before'");
  await expect(proposal.locator('[data-kind="add"].ai-line')).toContainText("name: 'After'");
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(code).toContainText('Before');
  await expect(page.getByLabel('Ask AI for a change')).toHaveValue('After');

  await page.getByLabel('Ask AI for a change').press('Enter');
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(code).toContainText("name: 'After'");
  await expect
    .poll(async () => (await (await page.request.get(`/api/maker/games/${d.id}`)).json()).name)
    .toBe('After');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(code).toContainText("name: 'Before'");
});

test('reports an offensive suggestion to moderators @phone', async ({
  page,
  baseURL,
  browser,
  isMobile,
}) => {
  await open(page, baseURL!, isMobile);
  const asked = unique('Rude');
  await ask(page, asked);
  const flag = page.getByRole('button', { name: 'Report suggestion' });
  await flag.click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await flag.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Moderators will see your name, your request');
  await dialog.getByLabel('Offensive or hateful').check();
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('region', { name: 'Proposed change' })).toHaveCount(0);
  await expect(page.locator('.cm-content')).toContainText("name: 'Before'");

  const mod = await moderator(baseURL!);
  const context = await browser.newContext({ baseURL, storageState: await mod.storageState() });
  await mod.dispose();
  const review = await context.newPage();
  await review.goto('/moderation');
  const item = review.getByRole('listitem', { name: 'AI suggestion: Before' }).filter({
    hasText: asked,
  });
  await expect(item).toContainText('Offensive or hateful');
  await item.getByText('Full answer').click();
  await expect(item.locator('pre')).toContainText('<<<EDIT game.tsx');
  await item.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(item).toHaveCount(0);
  await context.close();
});

test('explains failures and lets the maker stop', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  // Unsaved edits go along with the request.
  await write(page, source('Edited'));
  await ask(page, 'fail');
  await expect(page.getByRole('alert')).toContainText("The AI service couldn't answer.");
  await expect(page.getByRole('button', { name: 'Report suggestion' })).toHaveCount(0);
  await ask(page, 'nothing');
  await expect(page.getByText('There is nothing to change.')).toBeVisible();
  await ask(page, 'break');
  await expect(page.getByRole('alert')).toContainText("didn't pass the checks");
  await page.getByText('What went wrong').click();
  await expect(page.locator('.ai-why .ed-checks')).toBeVisible();

  await page.route('**/api/assist/jobs/*', async (r) => {
    const res = await r.fetch();
    const { id, seq } = await res.json();
    await r.fulfill({ json: { id, seq, status: 'thinking' } });
  });
  await ask(page, 'Later');
  await expect(page.getByText('Working on a change…')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByLabel('Ask AI for a change')).toHaveValue('Later');
});

test('stays off without a model and pauses when the budget is spent', async ({ page, baseURL }) => {
  let status: { enabled: boolean; spent: boolean; share?: true; renewsAt: number } = {
    enabled: false,
    spent: false,
    renewsAt: Date.now() + 3600_000,
  };
  await page.route('**/api/assist', (r) => r.fulfill({ json: status }));
  const asked = page.waitForResponse('**/api/assist');
  await open(page, baseURL!);
  await asked;
  await expect(page.getByLabel('Ask AI for a change')).toHaveCount(0);
  status = { ...status, enabled: true, spent: true };
  await page.reload();
  await expect(page.getByText("Today's AI budget is used up.")).toBeVisible();
  await expect(page.getByLabel('Ask AI for a change')).toHaveCount(0);
  status = { ...status, share: true };
  await page.reload();
  await expect(page.getByText("You've used your share of today's AI budget.")).toBeVisible();
});

test('moderators see and set the AI cap', async ({ page }) => {
  await signIn(page.request, 'e2e-mod');
  await page.goto('/moderation');
  const cap = page.getByLabel('Daily cap in dollars');
  await expect(cap).toHaveValue('2.00');
  await cap.fill('5');
  await page.getByRole('button', { name: 'Set cap' }).click();
  await expect(page.getByRole('alert')).toContainText('from $0 to $2');
  await cap.fill('1.5');
  await page.getByRole('button', { name: 'Set cap' }).click();
  await expect(page.getByText('Cap updated')).toBeVisible();
  await expect(page.locator('.kv', { hasText: 'Spent today' })).toContainText('of $1.50');
  await expect(page.locator('.kv', { hasText: 'Most per maker' })).toContainText('$0.75');
  expect(await fits(page)).toBe(true);
  await cap.fill('2');
  await page.getByRole('button', { name: 'Set cap' }).click();
  await expect(page.getByText('Cap updated')).toBeVisible();
});
