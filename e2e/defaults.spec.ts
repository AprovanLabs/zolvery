import { expect, type Locator, test } from '@playwright/test';
import { boardsServer } from './boards-server';

const rules = (name: string) => `
export const game = defineGame({
  name: '${name}',
  setup: () => ({ n: 0 }),
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 6 ? { winners: [0] } : null),
});`;

const PLAIN = `
import { Board, Button, Column, Controls, defineGame, Panel, Status, Text } from 'zolvery';
${rules('Defaults')}
export default function View({ state, move }) {
  const odd = state.n % 2 === 1;
  return <Board width={400}>
    <h2 data-title>Round {state.n}</h2>
    <Panel title="Market"><div style={{ height: odd ? 60 : 110 }} /></Panel>
    <div key={state.n} data-own style={{ height: odd ? 30 : 60, width: 100 }} />
    {!odd && <Text look="quiet" lines={2}>Comes and goes</Text>}
    <Column><Text look="number">12</Text><Text look="label">points</Text></Column>
    <Status>Move {state.n}</Status>
    <Controls>
      <Button primary onClick={() => move('go')}>Go</Button>
      {!odd && <Button onClick={() => move('go')}>A much longer second choice here</Button>}
    </Controls>
  </Board>;
}`;

const GROWN = `
import { Board, defineGame, Die, Row } from 'zolvery';
${rules('Grown')}
export default function View({ state, move }) {
  return <Board accent="sea" width={360}>
    <Row>
      <div data-follows style={{ '--z-die-size': 'calc(50px * var(--z-grow, 1))' }}><Die key={state.n} value={3} onClick={() => move('go')} /></div>
      <div data-plain style={{ '--z-die-size': '50px' }}><Die value={4} /></div>
    </Row>
  </Board>;
}`;

const top = (l: Locator) => l.evaluate((el: HTMLElement) => el.offsetTop);
const css = (l: Locator, prop: string) =>
  l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test('a board styles plain text and holds its parts still @phone', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(PLAIN);
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    await expect(status).toHaveText('Move 0');

    const title = game.locator('[data-title]');
    expect(await css(title, 'font-family')).toContain('Bricolage');
    expect(await css(title, 'margin-top')).toBe('0px');
    expect(await css(title, 'text-align')).toBe('center');
    const [ones, eights] = await game
      .locator('.z-text[data-look="number"]')
      .evaluate(async (el) => {
        await document.fonts.ready;
        const wide = (t: string) => {
          const s = document.createElement('span');
          s.textContent = t;
          s.style.display = 'inline-block';
          el.append(s);
          const w = s.getBoundingClientRect().width;
          s.remove();
          return w;
        };
        return [wide('1111'), wide('8888')];
      });
    expect(Math.abs(ones - eights)).toBeLessThan(1);

    await page.waitForTimeout(1200);
    const go = game.getByRole('button', { name: 'Go' });
    await go.click();
    await expect(status).toHaveText('Move 1');
    await go.click();
    await expect(status).toHaveText('Move 2');
    const y = await top(status);
    const tall = await game.locator('.z-board').evaluate((el: HTMLElement) => el.offsetHeight);
    await go.click();
    await expect(status).toHaveText('Move 3');
    expect(await top(status)).toBe(y);
    expect(await game.locator('.z-board').evaluate((el: HTMLElement) => el.offsetHeight)).toBe(
      tall,
    );
  } finally {
    await s.close();
  }
});

test('pieces that follow growth themselves grow once', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(GROWN);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = page.frameLocator('iframe');
    const grow = () =>
      game.locator('.z-board').evaluate((el: HTMLElement) => el.style.getPropertyValue('--z-grow'));
    await expect.poll(async () => Number(await grow())).toBeGreaterThan(1);
    const g = Number(await grow());
    const size = (sel: string) =>
      game.locator(`${sel} .z-die`).evaluate((el: HTMLElement) => el.offsetWidth);
    expect(Math.abs((await size('[data-follows]')) - 50 * g)).toBeLessThan(2);
    expect(Math.abs((await size('[data-plain]')) - 50 * Math.min(g, 1.4))).toBeLessThan(2);
    await game.locator('[data-follows] .z-die').click();
    await expect
      .poll(async () => Math.abs((await size('[data-follows]')) - 50 * g))
      .toBeLessThan(2);
  } finally {
    await s.close();
  }
});
