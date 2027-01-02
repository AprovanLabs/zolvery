// Plays card, tile, and map games by voice, with every command read on the device.
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { cardName, type PlayingCard } from 'zolvery';
import { meldsIn } from '../games/rummy-500/rules';
import { billingServer } from './billing-server';
import { signIn, startGame, toSetup, unique } from './people';

const PEEK = 'zebra quantum';
const SLOW = { timeout: 20_000 };

test.describe('voice on tables and maps', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  let asked: string[];
  let offered: string[];

  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-voice', ZOLVERY_AI_FAKE: '1' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }, info) => {
    const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
    context = await browser.newContext({
      baseURL: s.url,
      viewport,
      isMobile,
      hasTouch,
      userAgent,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    });
    page = await context.newPage();
    errors = [];
    asked = [];
    offered = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page.request, unique('vt'));
    await page.route('**/api/voice/decide', (r) => {
      const { heard, choices } = r.request().postDataJSON() as {
        heard: string;
        choices: string[];
      };
      if (heard === PEEK) offered = choices;
      else asked.push(heard);
      return r.fulfill({ json: { kind: 'miss' } });
    });
    // Stands in for the browser's speech recognition. Moves wait for a yes.
    await page.addInitScript(() => {
      if (window !== top) return;
      localStorage.setItem('zolvery.voice', '{"wait":0}');
      const w = window as any;
      w.SpeechRecognition = class {
        onresult: ((e: unknown) => void) | null = null;
        start() {
          const done: unknown[] = [];
          w.__say = (transcript: string) => {
            done.push(Object.assign([{ transcript }], { isFinal: true }));
            this.onresult?.({ results: done });
          };
          w.__mic = true;
        }
        abort() {
          w.__mic = false;
        }
      };
    });
  });
  test.afterEach(async () => {
    expect(errors).toEqual([]);
    expect(asked, 'commands left to the model').toEqual([]);
    await context.close();
  });

  const game = () => page.frameLocator('iframe');
  const pill = () => page.locator('.voice-pill');
  const marks = () => page.locator('.voice-mark');
  const labels = () => page.locator('.voice-coord');
  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  const ready = () => expect(pill()).toHaveAttribute('data-kind', 'idle', SLOW);
  const myTurn = async () => {
    await ready();
    await expect(pill()).not.toContainText('Waiting', SLOW);
  };

  async function open(slug: string) {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toBeVisible();
    await myTurn();
  }

  /** The moves on offer, learned by asking the stand-in model. */
  async function peek(): Promise<string[]> {
    offered = [];
    await say(PEEK);
    await expect.poll(() => offered.length).toBeGreaterThan(0);
    await expect(pill()).not.toHaveAttribute('data-kind', 'hear');
    return offered;
  }
  const find = (list: string[], re: RegExp) => {
    for (const c of list) {
      const m = re.exec(c);
      if (m) return m;
    }
    return null;
  };

  /** Says a command and waits for the move it proposes. Returns the pill's words. */
  async function propose(text: string, shown = 0) {
    await say(text);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    if (shown) await expect(marks()).toHaveCount(shown);
    return (await pill().textContent())!;
  }
  async function play(text: string, shown = 0) {
    const said = await propose(text, shown);
    await say('yes');
    await expect(pill()).not.toHaveAttribute('data-kind', 'go');
    return said;
  }
  /** Says a command that changes a draft at once. */
  async function draft(text: string, news: string | RegExp) {
    await say(text);
    await expect(pill()).toContainText(news);
  }

  /** The number drawn nearest to a point of something on the board. */
  async function numberOf(l: Locator, fx = 0.5, fy = 0.5) {
    // Labels follow once the board has settled.
    await page.waitForTimeout(500);
    const box = (await l.boundingBox())!;
    const [x, y] = [box.x + box.width * fx, box.y + box.height * fy];
    const all = await labels().evaluateAll((els) =>
      els.map((e) => {
        const b = e.getBoundingClientRect();
        return { t: e.textContent!, x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }),
    );
    return all.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0].t;
  }

  test('matches mahjong tiles by number @phone', async () => {
    await open('mahjong-solitaire');
    const tiles = game().locator('.ms-spot');
    const free = game().locator('.ms-spot[data-free]');
    const total = await tiles.count();
    await expect(labels()).toHaveCount(await free.count());
    const [, a, b] = find(await peek(), /tiles (\d+) and (\d+)/)!;
    await say(a);
    await expect(pill()).toContainText('Which one matches it?');
    await play(b, 2);
    await expect(tiles).toHaveCount(total - 2);
    await expect(labels()).toHaveCount(await free.count());
    await play('undo');
    await expect(tiles).toHaveCount(total);
    await play('hint');
    await expect(pill()).toContainText(/Try the .+ tiles \d+ and \d+/);
    const [, c, d] = /tiles (\d+) and (\d+)/.exec((await pill().textContent())!)!;
    await play(`match ${c} and ${d}`, 2);
    await expect(tiles).toHaveCount(total - 2);
  });

  test('moves spider cards between columns', async () => {
    await open('spider-solitaire');
    await expect(labels()).toHaveCount(10);
    const re = /^Move the .+ in column (\d+) onto the .+ in column (\d+)/;
    let list = await peek();
    for (let i = 0; i < 2 && !find(list, re); i++) {
      await play('deal', 1);
      await ready();
      list = await peek();
    }
    const hit = find(list, re);
    if (hit) {
      const to = game().locator(
        `[aria-label^="Column ${hit[2]},"], [aria-label^="Column ${hit[2]}:"]`,
      );
      const before = (await to.getAttribute('aria-label'))!;
      await play(`column ${hit[1]} to column ${hit[2]}`, 2);
      await expect(to).not.toHaveAttribute('aria-label', before);
      await play('undo');
      await expect(to).toHaveAttribute('aria-label', before);
      await say(`column ${hit[1]}`);
      await expect(pill()).toContainText('Where to?');
      await play(`column ${hit[2]}`, 2);
      await expect(to).not.toHaveAttribute('aria-label', before);
    }
    const stock = game().getByRole('button', { name: /^Stock/ });
    if (await stock.isEnabled()) {
      const before = (await stock.getAttribute('aria-label'))!;
      await play('deal', 1);
      await expect(game().locator('[aria-label^="Stock"]')).not.toHaveAttribute(
        'aria-label',
        before,
      );
    }
  });

  test('draws, melds, and discards in Rummy 500', async () => {
    test.setTimeout(90_000);
    await open('rummy-500');
    const hand = game().locator('.z-hand [data-card]');
    const held = async () =>
      (await hand.evaluateAll((els) =>
        els.map((e) => e.getAttribute('data-card')),
      )) as PlayingCard[];
    const name = (c: PlayingCard) => cardName(c).toLowerCase();
    for (let turn = 0; turn < 6; turn++) {
      await myTurn();
      const n = await hand.count();
      await play('draw', 1);
      await expect(hand).toHaveCount(n + 1);
      await expect(pill()).toContainText('Name the cards');
      const cards = await held();
      const meld = meldsIn(cards).find((m) => m.length === 3);
      if (turn === 0) {
        await say(`meld ${name(cards[0])} and ${name(cards[0])}`);
        await expect(pill()).toContainText(/fit a meld|set or a run/);
      }
      if (meld) {
        await play(`meld ${meld.map(name).join(', ')}`, 3);
        await expect(hand).toHaveCount(n - 2);
        for (const c of meld)
          await expect(game().locator(`.r-melds [data-card="${c}"]`)).toBeVisible();
      }
      const [left] = await held();
      await play(`discard the ${name(left)}`, 1);
      await expect(game().locator(`.z-hand [data-card="${left}"]`)).toHaveCount(0);
      if (meld) break;
    }
  });

  test('builds a deck and plays Gate and Gorge', async () => {
    test.setTimeout(60_000);
    await open('gate-and-gorge');
    await draft('edit tinkers', 'Editing Tinkers');
    await expect(game().getByText('16/16')).toBeVisible();
    await draft('remove tin mouse', 'Removed Tin Mouse');
    await expect(game().getByText('15/16')).toBeVisible();
    // A change by hand carries over to voice.
    await game().getByRole('button', { name: 'Add Tin Mouse' }).click();
    await expect(game().getByText('16/16')).toBeVisible();
    await page.waitForTimeout(300);
    await draft('remove tin mouse', 'Removed Tin Mouse');
    await draft('add pack mule', 'Added Pack Mule');
    await play('play this deck');
    const cards = game().getByRole('group', { name: 'Your hand' }).getByRole('button');
    await expect(cards).toHaveCount(4);
    const re = /^Play (.+?) on the (left|middle|right) bridge/;
    let hit: RegExpExecArray | null = null;
    for (let i = 0; i < 5 && !hit; i++) {
      await myTurn();
      hit = find(await peek(), re);
      if (!hit) await play('end turn');
    }
    expect(hit).not.toBeNull();
    const n = await cards.count();
    await play(`play ${hit![1]} on the ${hit![2]} bridge`, 2);
    await expect(cards).not.toHaveCount(n);
    await myTurn();
    await play('end turn');
    await expect(game().getByText(/Round [2-9]\/10/)).toBeVisible(SLOW);
  });

  test('places and marches troops in Gullmarch @phone', async () => {
    test.setTimeout(60_000);
    await open('gullmarch');
    const cells = game().getByRole('group', { name: 'Map' }).getByRole('button');
    const mine = game()
      .getByRole('group', { name: 'Map' })
      .getByRole('button', { name: /, Your,/ });
    await expect(labels()).toHaveCount(await cells.count());
    const before = await mine.count();
    const at = await numberOf(mine.first(), 0.5, 0.94);
    expect(await propose(`place troops on ${at}`, 1)).toContain(`on ${at}`);
    await say('yes');
    const end = game().getByRole('button', { name: 'End turn' });
    await expect(end).toBeVisible();
    await ready();
    const list = await peek();
    const hit = find(list, /^Attack (\d+) from (\d+)/);
    if (hit) {
      await play(`${hit[2]} to ${hit[1]}`, 2);
      await expect(mine).toHaveCount(before + 1);
    } else {
      const go = find(list, /^Move .+ from (\d+) to (\d+)/)!;
      await play(`${go[1]} to ${go[2]}`, 2);
    }
    await ready();
    if (await end.isVisible()) {
      await say('1 to 1');
      await expect(pill()).toContainText(/can't reach|isn't yours/);
      await play('end turn');
    }
    await expect(game().getByText(/Round 2 of 8/)).toBeVisible(SLOW);
  });

  test('swaps sides in Gullmarch', async () => {
    test.setTimeout(90_000);
    await page.goto('/play/gullmarch?mode=local');
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await toSetup(page);
    await page.getByRole('switch', { name: 'Win from both sides' }).check();
    await startGame(page);
    const arrive = game().getByText(/Place \d+ troops on your land/);
    const swap = game().getByRole('button', { name: 'Swap sides and play' });
    const end = game().getByRole('button', { name: 'End turn' });
    const mine = game().getByRole('button', { name: /, Your,/ });
    for (let k = 0; k < 8; k++) {
      await expect(arrive.or(swap)).toBeVisible(SLOW);
      if (await swap.isVisible()) break;
      await mine.first().click({ force: true });
      await end.click();
      await expect(end).toBeHidden();
    }
    await expect(swap).toBeVisible(SLOW);
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toHaveText('Listening', SLOW);
    await page.waitForTimeout(500);
    expect(await play('next')).toMatch(/Swap sides/);
    await expect(swap).toHaveCount(0);
    await expect(arrive).toBeVisible(SLOW);
    await myTurn();
    const at = await numberOf(mine.first(), 0.5, 0.94);
    expect(await propose(`place troops on ${at}`)).toContain(`on ${at}`);
  });

  test('shares parcels in Least Pleased @phone', async () => {
    await open('least-pleased');
    const cast = game().locator('.lp-cast > *');
    const parcels = game().locator('[data-parcel]:not([data-home])');
    await expect(labels()).toHaveCount(await parcels.count());
    const free = game().locator('[data-open]:not([data-own])');
    const id = await free.first().getAttribute('data-parcel');
    const parcel = game().locator(`[data-parcel="${id}"]`);
    const n = await numberOf(parcel, 0.18, 0.2);
    await play(`give ${n}`, 1);
    await expect(parcel).toHaveAttribute('data-own', '0');
    await play(`free ${n}`, 1);
    await expect(parcel).not.toHaveAttribute('data-own');
    await ready();
    const [, who, k] = find(
      await peek(),
      /^Give the (\w+) parcel (\d+) \((?:hill|pond|woods) worth \d+ to the /,
    )!;
    await play(`give ${k} to the ${who}`, 2);
    await expect(game().locator('[data-parcel]:not([data-home])[data-own]')).toHaveAccessibleName(
      new RegExp(`${who}'s`, 'i'),
    );
    const other = (await cast.nth(2).getAttribute('aria-label'))!.split(',')[0];
    await draft(`pick the ${other}`, `Giving land to the ${other.toLowerCase()}`);
    await expect(cast.nth(2)).toHaveAttribute('aria-pressed', 'true');
  });

  test('builds and names a Muddlebeast', async () => {
    await open('muddlebeast');
    const part = async (l: Locator) => (await l.getAttribute('aria-label'))!.split(',')[0];
    const other = await part(game().locator('.m-part[aria-pressed="false"]').first());
    await draft(`use the ${other}`, /^.*It /);
    await expect(game().locator(`.m-part[aria-label^="${other},"]`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const extras = game().getByRole('button', { name: 'Extras', exact: true });
    await extras.click();
    const extra = await part(game().locator('.m-part[aria-pressed="false"]').first());
    await game().getByRole('button', { name: 'Body', exact: true }).click();
    await draft(`add the ${extra}`, /^.*It /);
    await expect(extras).toHaveAttribute('aria-pressed', 'true');
    const worn = game().locator(`.m-part[aria-label^="${extra},"]`);
    await expect(worn).toHaveAttribute('aria-pressed', 'true');
    await draft(`take off the ${extra}`, 'taken off');
    await expect(worn).toHaveAttribute('aria-pressed', 'false');
    await draft('name it', 'Now called');
    const word = (g: string) =>
      game().getByRole('group', { name: g }).locator('button[aria-pressed="false"]').first();
    const [a, b] = [
      (await word('First word').textContent())!,
      (await word('Second word').textContent())!,
    ];
    await draft(`call it ${a} ${b}`, `${a} ${b}`);
    await play('finish');
    await expect(game().locator('.m-card')).toContainText(`${a} ${b}`);
  });

  test('claims roads by town in Sealed Routes', async () => {
    test.setTimeout(60_000);
    await open('sealed-routes');
    const road = async (kind: string, i = 0) => {
      const l = game().locator(`.z-edge:not([aria-disabled])[aria-label*="${kind}"]`).nth(i);
      return {
        at: game().locator(`[data-line="${await l.getAttribute('data-line')}"]`),
        name: (await l.getAttribute('aria-label'))!.split(',')[0],
      };
    };
    const [a, b] = [await road('short', 0), await road('short', 3)];
    await draft(a.name, 'Pick a second short road');
    await expect(game().getByRole('status')).toHaveText('Pick a second short road.');
    await play(`claim ${b.name}`, 1);
    await expect(a.at).toHaveAccessibleName(/Your/);
    await expect(b.at).toHaveAccessibleName(/Your/);
    await expect(game().getByText('Turn 2 of 6')).toBeVisible(SLOW);
    await myTurn();
    const [c, d] = [await road('short', 0), await road('short', 2)];
    // Two roads in one breath.
    await play(`${c.name} and ${d.name}`);
    await expect(c.at).toHaveAccessibleName(/Your/);
    await expect(d.at).toHaveAccessibleName(/Your/);
    await expect(game().getByText('Turn 3 of 6')).toBeVisible(SLOW);
    await myTurn();
    await propose('take on spare', 1);
    await expect(pill()).toContainText('Spends your turn');
    await say('yes');
    await expect(game().getByRole('button', { name: /^Route / })).toHaveCount(4);
  });
});
