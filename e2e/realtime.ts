// Shared steps for browser tests of real-time games for several seats.
import { type Browser, expect, type Locator, type Page } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { gameAction, signIn, unique } from './people';

export const frameOf = (page: Page) => page.frameLocator('iframe');
export const field = (page: Page) => frameOf(page).locator('.z-arena-svg');

/** Collects errors the page reports. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

/** Waits until the countdown is over and play runs. */
export const playing = (page: Page) =>
  expect(frameOf(page).locator('.z-arena[data-live]')).toBeVisible({ timeout: 25_000 });

/** Starts a match against the computer. */
export async function begin(page: Page) {
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frameOf(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await frameOf(page).getByRole('button', { name: 'Start' }).click();
  await playing(page);
}

export async function middle(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

/** A place on the field, given as fractions of its width and height on screen. */
export async function spot(page: Page, fx: number, fy: number) {
  const b = (await field(page).boundingBox())!;
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}

type Spot = { x: number; y: number };

/** Presses and drags with a finger on touch screens and with the mouse elsewhere. */
export async function press(page: Page, at: Spot) {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    return {
      to: (p: Spot) =>
        touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }),
      async up() {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await touch.detach();
      },
    };
  }
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return {
    to: (p: Spot) => page.mouse.move(p.x, p.y, { steps: 4 }),
    up: () => page.mouse.up(),
  };
}

/**
 * Presses and drags a made-up finger numbered `id`. Browsers on iPhone and
 * iPad often number touches below zero, which desktop browsers never do.
 */
export async function pressAs(page: Page, id: number, at: Spot) {
  const box = (await page.locator('iframe').boundingBox())!;
  let last = at;
  const send = (type: string, p: Spot) => {
    last = p;
    return frameOf(page)
      .locator('body')
      .evaluate(
        (_, [type, id, x, y]) => {
          const w = window as Window & { finger?: Element | null };
          if (type === 'pointerdown') w.finger = document.elementFromPoint(x, y);
          w.finger!.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              composed: true,
              pointerId: id,
              pointerType: 'touch',
              isPrimary: true,
              buttons: type === 'pointerup' ? 0 : 1,
              clientX: x,
              clientY: y,
            }),
          );
        },
        [type, id, p.x - box.x, p.y - box.y] as [string, number, number, number],
      );
  };
  await send('pointerdown', at);
  return {
    to: (p: Spot) => send('pointermove', p),
    up: () => send('pointerup', last),
  };
}

/** Holds back everything this page sends to other devices, in order. */
export const lag = (page: Page, ms: number, jitter = 0) =>
  page.addInitScript(
    ([ms, jitter]) => {
      const later = () => {
        let last = 0;
        return (go: () => void) => {
          last = Math.max(last, performance.now() + ms + Math.random() * jitter);
          setTimeout(go, last - performance.now());
        };
      };
      const direct = RTCDataChannel.prototype.send as (d: unknown) => void;
      const a = later();
      RTCDataChannel.prototype.send = function (this: RTCDataChannel, d: any) {
        a(() => this.readyState === 'open' && direct.call(this, d));
      } as any;
      const socket = WebSocket.prototype.send as (d: unknown) => void;
      const b = later();
      WebSocket.prototype.send = function (this: WebSocket, d: any) {
        b(() => this.readyState === WebSocket.OPEN && socket.call(this, d));
      };
    },
    [ms, jitter],
  );

/**
 * Hides the host's game, or shows it again. While it is hidden the other
 * player waits, and showing it counts down to play.
 */
export const hideHost = (page: Page, hidden: boolean) =>
  frameOf(page)
    .locator('body')
    .evaluate((_, hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);

/** Seats two players at a table of a real-time game and waits for play to begin. */
export async function seatLive(
  page: Page,
  browser: Browser,
  baseURL: string,
  game: string,
  o: { settings?: object; lag?: number; relay?: boolean; start?: boolean } = {},
) {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  if (o.relay)
    await guest.addInitScript(() => {
      (window as any).RTCPeerConnection = undefined;
    });
  if (o.lag) for (const p of [page, guest]) await lag(p, o.lag, o.lag / 4);
  const r = await page.request.post('/api/tables', { data: { game, settings: o.settings } });
  expect(r.ok()).toBe(true);
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  if (o.start) await page.getByRole('button', { name: /^Start (with 2 players|game)$/ }).click();
  await expect(guest.locator('.play-top')).toHaveAttribute(
    'data-direct',
    o.relay ? 'relayed' : 'direct',
    { timeout: 25_000 },
  );
  await Promise.all([playing(page), playing(guest)]);
  return {
    guest,
    table: async () => (await page.request.get(`/api/tables/${id}`)).json(),
    close: () => other.close(),
  };
}

export async function forfeit(page: Page) {
  await (await gameAction(page, 'Forfeit')).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
}
