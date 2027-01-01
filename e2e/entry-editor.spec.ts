import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const open = async (page: Page, editor: string) => {
  const slug = await s.custom(`
  import { useState } from 'react';
  import { Board, Button, defineGame, endLine, EntryField, EntryForm, inkGap, refuse, SceneView, SketchPad, useSketchPad } from 'zolvery';
  const ENDS = ['moon', 'spoon'];
  export const game = defineGame({
    name: 'Editor',
    daily: {},
    setup: () => ({ out: null }),
    moves: {
      enter(s, t) {
        if (t.join(' ').includes('nope')) refuse('The server said no');
        s.out = t;
      },
    },
    end: (s) => (s.out ? { winners: [0], label: 'Sent' } : null),
  });
  export default function View({ state, move }) {
    const [id, setId] = useState(0);
    const [near, setNear] = useState(false);
    const pad = useSketchPad({ thick: true, onStroke: (k) => setNear(!!k && inkGap(k.points, 160, 160) < 30) });
    if (state.out) return <Board><p id="out">{state.out.join(' | ')}</p></Board>;
    return <Board width={480} accent="rose">${editor}</Board>;
  }`);
  await page.context().addCookies([await s.cookie('ann')]);
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  return page.frameLocator('iframe');
};

test('guides a pair of boxes and keeps a draft for each choice @phone', async ({ page }) => {
  const g = await open(
    page,
    `<Button onClick={() => setId(1 - id)}>Other word</Button>
    <EntryForm id={id} rows={2} meter limits={{ fewest: 2, words: 5, longest: 80 }}
      parts={[{ label: 'Sly', check: (t) => (t.includes('cat') ? 'No cats' : null) }, { label: 'Plain' }]}
      check={(t) => (t[0] === t[1] ? { at: 1, why: 'Make them differ' } : null)}
      advice={(t, at) => (t[0] && t[1] ? { text: 'Looks fine', tone: 'good' } : 'Box ' + at)}
      ideas={['Think small', 'Think big']}
      skip={{ onSkip: () => move('enter', ['skipped']), ask: 'Really skip?' }}
      onSend={(t) => move('enter', t)} />`,
  );
  const sly = g.getByRole('textbox', { name: 'Sly' });
  const plain = g.getByRole('textbox', { name: 'Plain' });
  const send = g.getByRole('button', { name: 'Submit' });
  await g.getByRole('button', { name: 'Idea' }).click();
  await expect(g.getByText('Think small')).toBeVisible();
  await g.getByRole('button', { name: 'Another' }).click();
  await expect(g.getByText('Think big')).toBeVisible();

  await sly.fill('cat');
  await expect(g.getByText('No cats')).toBeVisible();
  await expect(sly).toHaveAttribute('aria-invalid', 'true');
  await sly.fill('soft');
  await expect(g.getByRole('img', { name: '1 of 5 words' })).toBeVisible();
  await expect(g.getByText('Use at least 2 words')).toHaveCount(0);
  await expect(send).toBeDisabled();

  await g.getByRole('button', { name: 'Other word' }).click();
  await expect(sly).toHaveValue('');
  await g.getByRole('button', { name: 'Other word' }).click();
  await expect(sly).toHaveValue('soft');

  await sly.fill('soft paws');
  await sly.press('Enter');
  await expect(plain).toBeFocused();
  await plain.fill('soft paws');
  await expect(g.getByText('Make them differ')).toBeVisible();
  await plain.fill('a b c d e f');
  await expect(g.getByText('Use 5 words or fewer')).toBeVisible();
  await plain.fill('nope nope');
  await expect(g.getByText('Looks fine')).toBeVisible();
  await send.click();
  await expect(g.getByText('The server said no')).toBeVisible();

  await g.getByRole('button', { name: 'Skip' }).click();
  await expect(g.getByText('Really skip?')).toBeVisible();
  await g.getByRole('button', { name: 'Keep writing' }).click();
  await plain.fill('it purrs');
  await plain.press('Enter');
  await expect(g.locator('#out')).toHaveText('soft paws | it purrs');
});

test('writes verse up to fixed endings and reviews it @phone', async ({ page }) => {
  const g = await open(
    page,
    `<EntryForm marks advice={() => 'Lead up to each ending'}
      limits={{ longest: 80, words: 14 }}
      parts={ENDS.map((e, i) => ({ label: 'Line ' + (i + 1), ending: e, badge: 'A' }))}
      review={{ note: 'Poems are final' }} button="Enter poem"
      onSend={(t) => move('enter', t.map((x, i) => endLine(x, ENDS[i]).text))} />`,
  );
  const one = g.getByRole('textbox', { name: 'Line 1, ending in moon' });
  const two = g.getByRole('textbox', { name: 'Line 2, ending in spoon' });
  await one.fill('Have you ever in your life seen such a wide and silver moon?');
  await one.press('Enter');
  await expect(one).toHaveValue('Have you ever in your life seen such a wide and silver');
  await expect(two).toBeFocused();
  await two.fill('I stir the soup with my');
  await g.getByRole('button', { name: 'Exclamation mark' }).click();
  await expect(g.getByRole('button', { name: 'Exclamation mark' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The typed words and the copy under them line up.
  const [a, b] = await g
    .locator('.z-entry-flow')
    .first()
    .evaluate((el) => {
      const box = el.querySelector('textarea')!;
      const copy = el.firstElementChild!.getBoundingClientRect();
      const r = box.getBoundingClientRect();
      const c = getComputedStyle(box);
      return [
        [copy.left, copy.top, copy.width],
        [
          r.left + parseFloat(c.paddingLeft),
          r.top + parseFloat(c.paddingTop),
          r.width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight),
        ],
      ];
    });
  for (const i of [0, 1, 2]) expect(Math.abs(a[i] - b[i])).toBeLessThan(1);

  await g.getByRole('button', { name: 'Review' }).click();
  await expect(g.getByText('Poems are final')).toBeVisible();
  await expect(g.getByText('I stir the soup with my spoon!')).toBeVisible();
  await g.getByRole('button', { name: 'Keep writing' }).click();
  await g.getByRole('button', { name: 'Review' }).click();
  await g.getByRole('button', { name: 'Enter poem' }).click();
  await expect(g.locator('#out')).toContainText('silver moon? | I stir the soup with my spoon!');
});

test('sets choices side by side with tools of the game @phone', async ({ page }) => {
  const g = await open(
    page,
    `<EntryForm rows={3} columns={2} swap="or" clear enter="done" starters={['Fly forever']}
      parts={['A', 'B'].map((label) => ({ label,
        extra: (t, write) => t ? <button type="button" onClick={() => write(t + ' now')}>Now {label}</button> : null }))}
      below={<p>Which would you pick?</p>}
      onSend={(t) => move('enter', t)} />`,
  );
  const a = g.getByRole('textbox', { name: 'A' });
  const b = g.getByRole('textbox', { name: 'B' });
  const [ra, rb] = [(await a.boundingBox())!, (await b.boundingBox())!];
  expect(rb.x).toBeGreaterThan(ra.x + ra.width);
  await g.getByRole('button', { name: 'Idea' }).click();
  await expect(a).toHaveValue('Fly forever');
  await g.getByRole('button', { name: 'Now A' }).click();
  await b.fill('Swim');
  await g.getByRole('button', { name: 'Swap' }).click();
  await expect(a).toHaveValue('Swim');
  await g.getByRole('button', { name: 'Clear' }).click();
  await expect(a).toHaveValue('');
  await g.getByRole('button', { name: 'Undo' }).click();
  await expect(a).toHaveValue('Swim');
  await b.press('Enter');
  await expect(g.locator('#out')).toHaveCount(0);
  await g.getByRole('button', { name: 'Submit' }).click();
  await expect(g.locator('#out')).toHaveText('Swim | Fly forever now');
});

test('keeps line breaks in one longer box', async ({ page }) => {
  const g = await open(
    page,
    `<EntryField label="Your haiku" limits={{ lines: 3, longest: 100 }}
      onSend={(t) => move('enter', t.split('\\n'))} />`,
  );
  const box = g.getByRole('textbox', { name: 'Your haiku' });
  await box.fill('an old pond');
  await box.press('Enter');
  await box.pressSequentially('a frog jumps');
  await box.press('Control+Enter');
  await expect(g.locator('#out')).toHaveText('an old pond | a frog jumps');
});

test('follows a stroke on a bare pad and traces it again', async ({ page }) => {
  const g = await open(
    page,
    `<SketchPad pad={pad} tools={false} height={240} />
    <p>{near ? 'Near the middle' : 'Away'}</p>
    {!pad.empty && <SceneView scene={{ width: 320, height: 320, time: 1, label: 'Again',
      shapes: [{ drawing: pad.drawing, trace: [0, 1] }] }} />}`,
  );
  const pad = g.getByRole('application');
  await expect(g.getByText('Away')).toBeVisible();
  await expect(g.getByRole('group', { name: 'Drawing tools' })).toHaveCount(0);
  const b = (await pad.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.1, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.9, b.y + b.height / 2, { steps: 8 });
  await expect(g.getByText('Near the middle')).toBeVisible();
  await page.mouse.up();
  await expect(g.getByText('Away')).toBeVisible();
  await expect(g.getByRole('img', { name: 'Again' }).locator('path')).toHaveAttribute(
    'stroke-width',
    '10',
  );
  await expect(g.getByRole('button', { name: 'Play again' })).toBeVisible();
});
