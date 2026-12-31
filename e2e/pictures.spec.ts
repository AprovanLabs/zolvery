import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { PICTURE } from 'zolvery/platform';
import { decodeSquare, encodePng, encodeSquare } from '../apps/server/src/core/png';
import { fits, idOf, moderator, signIn, unique } from './people';

/** A wide picture, red on the left and blue on the right. */
function halves() {
  const [w, h] = [600, 300];
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) rows[y * (w * 3 + 1) + 1 + x * 3 + (x < w / 2 ? 0 : 2)] = 255;
  return { name: 'me.png', mimeType: 'image/png', buffer: encodePng(w, h, rows) };
}

async function give(api: APIRequestContext) {
  const side = PICTURE.side;
  const image = encodeSquare(Buffer.alloc(side * side * 3, 120), side).toString('base64');
  const r = await api.post('/api/account/picture', { data: { image } });
  expect(r.ok()).toBe(true);
}

const shown = (page: Page, where: string) => page.locator(`${where} .avatar img`);
const choose = (page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) =>
  page.getByLabel('Choose a picture').setInputFiles(file);

/** The color in the middle of the stored picture. */
async function middle(page: Page) {
  const src = (await shown(page, '.acct-id').getAttribute('src'))!;
  const px = decodeSquare(await (await page.request.get(src)).body(), PICTURE.side)!;
  const i = (PICTURE.side / 2) * (PICTURE.side + 1) * 3;
  return [...px.subarray(i, i + 3)];
}

test('players add, crop, replace, and remove a profile picture @phone', async ({ page }) => {
  await signIn(page.request, unique('pic'));
  await page.goto('/account');
  await expect(page.locator('.acct-id .avatar')).toHaveText('P');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Add picture' }).click(),
  ]);
  await chooser.setFiles(halves());
  const dialog = page.getByRole('dialog', { name: 'Crop your picture' });
  const crop = dialog.getByLabel(/Picture position/);
  await expect(crop).toBeVisible();
  expect(await fits(page)).toBe(true);

  // Zoomed in and dragged right, only the red half is left.
  await dialog.getByRole('slider', { name: 'Zoom' }).fill('2');
  const box = (await crop.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Save picture' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(shown(page, '.topbar')).toBeVisible();
  expect(await middle(page)).toEqual([255, 0, 0]);
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'View public profile' }).click();
  await expect(page).toHaveURL(/\/players\//);
  await expect(shown(page, '.acct-id')).toBeVisible();
  await page.reload();
  await expect(shown(page, '.acct-id')).toBeVisible();

  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Change picture' })).toBeVisible();
  const before = await shown(page, '.acct-id').getAttribute('src');
  await choose(page, halves());
  await dialog.getByRole('slider', { name: 'Zoom' }).fill('2');
  await crop.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
  await dialog.getByRole('button', { name: 'Save picture' }).click();
  await expect(shown(page, '.acct-id')).not.toHaveAttribute('src', before!);
  expect(await middle(page)).toEqual([0, 0, 255]);

  await page.getByRole('button', { name: 'Remove picture' }).click();
  await page.getByRole('button', { name: 'Keep picture' }).click();
  await expect(shown(page, '.acct-id')).toBeVisible();
  await page.getByRole('button', { name: 'Remove picture' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.avatar img')).toHaveCount(0);
  await expect(page.locator('.acct-id .avatar')).toHaveText('P');
  await expect(page.getByRole('button', { name: 'Add picture' })).toBeVisible();
});

test('explains files and uploads that fail @phone', async ({ page }) => {
  await signIn(page.request, unique('pic'));
  await page.goto('/account');
  await choose(page, { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText("couldn't be opened");
  await choose(page, { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText("couldn't be opened");
  await choose(page, {
    name: 'a.png',
    mimeType: 'image/png',
    buffer: encodeSquare(Buffer.alloc(20 * 20 * 3), 20),
  });
  await expect(page.getByRole('alert')).toContainText('too small');

  await choose(page, halves());
  await page.route('**/api/account/picture', (r) =>
    r.fulfill({ status: 429, json: { error: 'Try again later.' } }),
  );
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save picture' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Try again later.');
  expect(await fits(page)).toBe(true);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Your picture settings didn't load.")).toBeVisible();
  await page.unroute('**/api/account/picture');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Add picture' })).toBeVisible();

  // A picture that can't load leaves the initial.
  await give(page.request);
  await page.route('**/api/pictures/*.png', (r) => r.fulfill({ status: 404 }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Change picture' })).toBeVisible();
  await expect(page.locator('.acct-id .avatar')).toHaveText('P');
});

test('asks for the terms before saving a picture', async ({ page }) => {
  await signIn(page.request, unique('pic'), false);
  await page.goto('/account');
  await choose(page, halves());
  await page.getByRole('button', { name: 'Save picture' }).click();
  const terms = page.getByRole('dialog', { name: 'Terms of use' });
  await terms.getByRole('button', { name: 'Accept terms' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(shown(page, '.acct-id')).toBeVisible();
});

test('pictures show at tables, can be reported, and moderators remove them @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  const viewport = page.viewportSize();
  const host = await (await browser.newContext({ baseURL, viewport })).newPage();
  const name = unique('host');
  await signIn(host.request, name);
  await give(host.request);
  await host.goto('/play/tic-tac-toe?mode=online');
  await host.getByRole('button', { name: 'Open a table' }).click();
  await expect(shown(host, '.table-players')).toBeVisible();

  await signIn(page.request, unique('rep'));
  await page.goto(await host.getByLabel('Invite link').inputValue());
  await expect(shown(page, '.table-room header')).toBeVisible();
  await page.getByRole('button', { name: `Options for ${name}` }).click();
  await page.getByRole('button', { name: /Report picture/ }).click();
  const dialog = page.getByRole('dialog', { name: `Report ${name}'s picture` });
  await expect(dialog.getByRole('img')).toBeVisible();
  await dialog.getByLabel('Spam or scam').check();
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await page.getByRole('button', { name: 'Done' }).click();

  const mod = await (await browser.newContext({ baseURL, viewport })).newPage();
  await signIn(mod.request, 'e2e-mod');
  await mod.goto('/moderation');
  const c = mod.getByRole('listitem', { name: `Profile picture: ${name}` });
  await expect(c.getByRole('img')).toBeVisible();
  expect(await fits(mod)).toBe(true);
  await c.getByRole('button', { name: 'Remove picture' }).click();
  await c.getByRole('button', { name: 'Confirm remove' }).click();
  await expect(c).toHaveCount(0);

  await host.goto('/account');
  await expect(host.getByText('A moderator removed your profile picture.')).toBeVisible();
  await expect(host.getByRole('button', { name: 'Add picture' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.table-room header .avatar')).toHaveText('H');

  await mod.getByRole('button', { name: /^Hidden/ }).click();
  await c.getByRole('button', { name: 'Restore' }).click();
  await expect(c).toHaveCount(0);

  await mod.goto(`/players/${await idOf(host.request)}`);
  await expect(shown(mod, '.acct-id')).toBeVisible();
  await mod.getByRole('button', { name: `Options for ${name}` }).click();
  await mod.getByRole('button', { name: /Remove picture/ }).click();
  await mod.getByRole('button', { name: 'Remove picture', exact: true }).click();
  await expect(shown(mod, '.acct-id')).toHaveCount(0);

  // Blocking hides it at once.
  const api = await moderator(baseURL!);
  const { hidden } = await (await api.get('/api/moderation')).json();
  const key = hidden.find((h: any) => h.subject.title === name).subject.key;
  await api.post(`/api/moderation/${key}`, { data: { action: 'restore' } });
  await api.dispose();
  await page.goto(`/players/${await idOf(host.request)}`);
  await expect(shown(page, '.acct-id')).toBeVisible();
  await page.getByRole('button', { name: `Options for ${name}` }).click();
  await page.getByRole('button', { name: new RegExp(`Block ${name}`) }).click();
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(shown(page, '.acct-id')).toHaveCount(0);
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(shown(page, '.acct-id')).toBeVisible();
  await host.context().close();
  await mod.context().close();
});
