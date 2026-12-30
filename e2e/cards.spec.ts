import { expect, type Locator, type Page, test } from '@playwright/test';
import { cleanUp, maker, publish, unique } from './people';

const fixture = (name: string) => `
import { useState } from 'react';
import { Board, CardChip, CardTable, defineGame, findMelds, Hand, parseCards, Pile, Piles, Seats, SeatTag, Status, TableBar, Trick, trickWinner, useKeepFocus, useMove, usePick, useReveal, useSend, useTrick, without } from 'zolvery';

export const game = defineGame({
  name: '${name}',
  seats: 2,
  shared: false,
  setup: () => ({
    hand: parseCards('AS 2S 3S 7H 7D 7C 9C KD'),
    trick: [],
    done: [],
    piles: [['5H', '6H'], ['8C'], []],
    shown: 1,
  }),
  view: (s) => s,
  turn: () => 0,
  moves: {
    // The other seat answers in the same move.
    play(s, card) {
      s.hand = without(s.hand, card);
      const plays = [{ seat: 0, card }, { seat: 1, card: '4C' }];
      s.done.push({ plays, winner: trickWinner(plays).seat });
      s.shown = 3;
    },
    go(s, m) { s.piles[m.to].push(s.piles[m.from].pop()); },
  },
  end: (s) => (s.done.length >= 8 ? { winners: [0] } : null),
  bot: (v) => ['play', v.hand[0]],
});

export default function View({ state, move }) {
  const send = useSend();
  const [aim, setAim] = useState(null);
  const [no, setNo] = useState('');
  const last = state.done[state.done.length - 1];
  const t = useTrick(state.trick, last, last ? state.done.length : null, { hold: 1500 });
  const up = useReveal(state.shown, 0, 200);
  const moves = state.piles.flatMap((p, from) => p.length ? state.piles.flatMap((_, to) => to === from ? [] : [{ from, to }]) : []);
  const sel = useMove(moves, (m) => move('go', m));
  const crib = parseCards('5S 5H JD');
  const pick = usePick(crib, 2);
  const { melds, points } = findMelds(state.hand);
  useKeepFocus(!t.busy && state.done.length + 1);
  return <Board>
    <Seats scores={[state.done.length, 0]} notes={['you', 'them']} turn={t.lit} />
    <TableBar><span><SeatTag seat={1} /> <CardChip card="4C" /></span><span>Deadwood {points}</span></TableBar>
    <CardTable><Trick {...t.trick}><b>Pot</b></Trick></CardTable>
    <Status turn={!t.busy && 0}>{t.busy ? (t.taken ? 'Taken' : t.waiting) : no || (aim ? 'Aim ' + aim : 'Shown ' + up)}</Status>
    <Hand cards={state.hand} group={(c) => melds.findIndex((m) => m.includes(c))} mark={(c) => c === 'KD' && 'new'}
      onAim={setAim} onRefuse={(c) => setNo('Not ' + c)}
      onPlay={t.busy ? undefined : (c) => { setNo(''); send(() => move('play', c)); }}
      playable={t.busy ? undefined : (c) => c !== '9C'} />
    <Hand cards={crib} label="Crib" layout="row" small {...pick.hand} />
    <Piles>{state.piles.map((p, i) => <Pile key={i} cards={p} spread="down" label={'Pile ' + i} {...sel.pile(i)} />)}
      <Pile count={20} label="Stock" note="20" /></Piles>
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

async function drag(page: Page, from: Locator, dx: number, dy: number) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const x = a.x + 12;
  const y = a.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test('hands, paced tricks, choices, and piles work @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': fixture(unique('Cards')) });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const hand = game.getByRole('group', { name: 'Your hand' });
  const card = (name: string) => hand.getByRole('button', { name });
  await expect(hand.getByRole('button')).toHaveCount(8);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(game.getByRole('img', { name: 'Four of clubs' })).toBeVisible();
  await expect(game.locator('.z-play[data-wait]')).toHaveCount(1);

  // One tab stop, with arrows, Home, and End inside.
  await expect(hand.locator('button[tabindex="0"]')).toHaveCount(1);
  await card('Ace of spades').focus();
  await page.keyboard.press('End');
  await expect(card('King of diamonds, new')).toBeFocused();
  await expect(status).toHaveText('Aim KD');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');

  // Both cards arrive at once and land in turn.
  await expect(status).toHaveText('Taken');
  await expect(game.getByRole('group', { name: 'Last trick' })).toBeVisible();
  await expect(status).toHaveText('Shown 3');
  await expect(card('Ace of spades')).toHaveCount(0);
  await expect(card('Two of spades')).toBeFocused();

  const refused = (await card('Nine of clubs').boundingBox())!;
  await page.mouse.click(refused.x + 12, refused.y + 30);
  await expect(status).toHaveText('Not 9C');

  await drag(page, card('Two of spades'), 0, -20);
  await expect(hand.locator('.z-card')).toHaveCount(7);
  await drag(page, card('Two of spades'), 0, -100);
  await expect(hand.locator('.z-card')).toHaveCount(6);
  await game.locator('.z-trick[data-skip]').click();
  await expect(status).toHaveText('Shown 3');

  const crib = game.getByRole('group', { name: 'Crib' }).getByRole('button');
  await crib.nth(0).click();
  await crib.nth(1).click();
  await expect(crib.nth(2)).toBeDisabled();
  await crib.nth(0).click();
  await expect(crib.nth(2)).toBeEnabled();

  const pile = (i: number) => game.getByRole('button', { name: new RegExp(`^Pile ${i}:`) });
  await expect(game.getByRole('img', { name: 'Stock: 20 cards' })).toBeVisible();
  await pile(0).click();
  await expect(pile(2)).toHaveAccessibleName('Pile 2: empty, move here');
  await pile(2).click();
  await expect(pile(2)).toHaveAccessibleName('Pile 2: Six of hearts');
  await pile(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  await expect(pile(0)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pile(0)).toHaveAccessibleName('Pile 0: Five of hearts, Eight of clubs');
  await pile(0).scrollIntoViewIfNeeded();
  await pile(0).evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  const a = (await pile(0).locator('.z-card').last().boundingBox())!;
  const b = (await pile(1).boundingBox())!;
  await drag(page, pile(0).locator('.z-card').last(), b.x - a.x, b.y - a.y);
  await expect(pile(1)).toHaveAccessibleName('Pile 1: Eight of clubs');
  expect(errors).toEqual([]);
});
