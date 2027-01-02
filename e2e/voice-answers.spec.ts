import { readdirSync, readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const bank = (dir: string): any[] => readdirSync(dir).flatMap((f) => read(`${dir}/${f}`));

test.describe('answers by voice', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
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
    });
    page = await context.newPage();
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page.request, unique('va'));
    await page.addInitScript(() => {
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
    await context.close();
  });

  const pill = () => page.locator('.voice-pill');
  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  /** Says a command and confirms it. */
  const play = async (text: string, label?: string | RegExp) => {
    await say(text);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    if (label) await expect(pill()).toContainText(label);
    await say('yes');
    await expect(pill()).not.toHaveAttribute('data-kind', 'go');
  };
  const open = async (slug: string, hint: string) => {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toContainText(hint);
    const game = page.frameLocator('iframe');
    const heading = game.locator('.z-heading h2');
    return { game, heading, status: game.getByRole('status') };
  };

  test('Name the Flag @phone', async () => {
    const dir = 'games/name-the-flag/data';
    const names = new Map<string, string>(
      bank(`${dir}/continents`).map((f) => [read(`${dir}/art/${f.art}.json`), f.name]),
    );
    const { game, status } = await open('name-the-flag', 'Say a country');
    const name = names.get((await game.getByAltText('Mystery flag 1').getAttribute('src'))!)!;
    const wrong = name === 'Peru' ? 'Chile' : 'Peru';
    await play(`Is it ${wrong}?`, `Guess ${wrong}`);
    await expect(pill()).toContainText(`Not ${wrong}`);
    await expect(game.getByRole('img', { name: 'Tries left: 2 of 3' })).toBeVisible();
    await play('hint');
    await expect(pill()).toContainText('Region:');
    await play(name);
    await expect(status).toContainText('Correct! +40');
    await play('next');
    await expect(game.getByAltText('Mystery flag 2')).toBeVisible();
  });

  test('Past the Obvious', async () => {
    const all = bank('games/past-the-obvious/data/days');
    const { heading, status } = await open('past-the-obvious', 'Say an answer');
    const ask = await heading.textContent();
    const list: string[] = all
      .find((p) => p.ask === ask)
      .answers.map((a: string) => a.split('|')[0]);
    await play(`my answer is ${list[0]}`);
    await expect(pill()).toContainText('Now go bolder');
    await play(`my answer is ${list[list.length - 1]}`);
    await expect(status).toContainText('Bolder paid off! +100');
    await play('next');
    await expect(heading).not.toHaveText(ask!);
  });

  test('Rough Guess', async () => {
    const all = bank('games/rough-guess/data/days');
    const { game, heading, status } = await open('rough-guess', 'Say a range');
    const ask = await heading.textContent();
    const a: number = all.find((q) => q.ask === ask).answer;
    const n = (x: number) => String(Number(x.toPrecision(3)));
    await say(n(a * 0.8));
    await expect(game.getByLabel('At least', { exact: true })).toHaveValue(n(a * 0.8));
    await expect(pill()).toContainText('Now say the high end');
    await play(n(a * 1.2));
    await expect(status).toContainText('Inside your range! +100');
    await play('next');
    await expect(heading).not.toHaveText(ask!);
    await play('between 2 and 5 million', 'Guess 2 million to 5 million');
    await expect(game.getByText('Your range: 2 million to 5 million')).toBeVisible();
  });

  test('Fib Almanac', async () => {
    const all = bank('games/fib-almanac/data/days');
    const { game, heading, status } = await open('fib-almanac', 'Listening');
    const asked = async () => {
      const ask = await heading.textContent();
      return all.find((q) => q.ask === ask);
    };
    let q = await asked();
    const options = await game.locator('.f-words').allTextContents();
    await play(`I think ${'ABCD'[options.indexOf(q.answer)]}`, q.answer);
    await expect(status).toContainText("That's the truth!");
    await play('next');
    await expect(heading).not.toHaveText(q.ask);
    await play('show me');
    await expect(status).toContainText("Here's the truth.");
    await play('next');
    await expect(status).toContainText('One answer is true');
    await play('show me');
    await play('next', 'Write your fib');
    await expect(pill()).toContainText('Say a believable fake answer');
    q = await asked();
    await say(`my fib is ${q.answer}`);
    await expect(pill()).toContainText('too close to the truth');
    await play(`my fib is ${q.fibs[0]}`);
    await expect(page.getByText('Found 1 of 3 truths')).toBeVisible();
  });

  test('Riddlewright', async () => {
    const clues = readFileSync('games/riddlewright/clues.txt', 'utf8')
      .trim()
      .split('\n')
      .map((l) => {
        const [word, , , sly, plain] = l.split('|');
        return { word, sly, plain };
      });
    const { game, status } = await open('riddlewright', 'Say a word');
    const fold = game.getByRole('button', { name: /Open for a hint/ });
    const current = async () => {
      await expect(fold).toBeVisible();
      const sly = await game.locator('.r-clue').first().textContent();
      return clues.find((c) => c.sly === sly)!;
    };
    let c = await current();
    await play(`guess ${c.word}`);
    await expect(status).toContainText('Cracked it on the sly half! +2');
    await play('brilliant');
    c = await current();
    await play('hint');
    await expect(game.getByText(c.plain)).toBeVisible();
    await play(`guess ${c.word}`);
    await expect(status).toContainText('Solved with both halves.');
    await play('fine');
    await current();
    await play('open');
    await play('give up');
    await play('flat');

    const other = (await game.locator('.r-words button').nth(1).textContent())!.toLowerCase();
    const mine = clues.find((x) => x.word === other)!;
    await say(`switch to ${other}`);
    await expect(game.locator('.r-words [aria-pressed="true"]')).toHaveText(new RegExp(other, 'i'));
    await play(`sly half ${mine.sly}`);
    await expect(game.getByRole('textbox', { name: 'Sly half' })).toHaveValue(
      new RegExp(mine.sly.slice(1, 10).replace(/[^\w ]/g, '.')),
    );
    await play(`plain half ${mine.plain}`);
    await expect(game.getByRole('button', { name: /^(Submit|Finish) clue$/ })).toBeEnabled();
    await play('finish clue');
    await expect(page.getByText('Solved 2 of 3')).toBeVisible();
  });
});
