import { video } from 'kit';
import { steady, type Step, type Game, aim, press } from './shared/steady';
import { score } from 'repo/games/you-pick-first/rules';

const OPEN = { w: 440, h: 800, dpr: 2.4, css: '.z-board{padding-inline:10px!important}.y-empty{visibility:hidden}.y-controls,.y-bar{display:none!important}' };

const pile = (p: number) => `[data-pile="${p}"]`;
const G: Game = {
  crop: ['.z-seats', '.y-table'],
  async mine(c, m, o) {
    const [kind, v] = m.move;
    if (kind === 'take') {
      // Weigh the other pile first.
      const p = await c.mid(pile(1 - v));
      await c.page.mouse.move(p.x, p.y);
      await c.settle();
      await c.rec(0.7);
      return aim(c, pile(v), o.aim ?? 1);
    }
    // The board moves picked shapes to the right pile, which the rules keep second.
    for (const i of [0, 1, 2, 3]) if (!v.includes(i)) await press(c, `[data-grab="${i}"]`, 0.5);
    await c.rec(0.4);
  },
  gap: (m) => (m.move[0] === 'split' ? 0.7 : 2.2),
};
const { play, search } = steady(OPEN, G);
const gain = (m: Step, s = 0) => score(m.after.held[s]) - score(m.before.held[s]);
const tag = (m: Step) => (m.move[0] === 'split' ? JSON.stringify(m.after.piles) : `${gain(m)}/${gain(m, 1)}`);

export default video({
  hook: 'Split four shapes and let your rival pick',
  caption: 'You take turns dividing shapes into two piles. Whoever splits keeps the pile the other player leaves behind.',
  takes: {
    a: play(378, 4, 2, { gap: (m) => (m.seat ? 1.8 : 0.7), tail: 0.1 }),
    b: play(60, 10, 2, { aim: 1.1, gap: (m) => (m.seat ? 0.5 : 1.8), tail: 0.1 }),
    c: play(249, 14, 2, { aim: 1.1, gap: (m) => (m.seat ? 0.5 : 1.8), tail: 0.2 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'They pick one pile, you keep the other' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Your fifth star is worth 12 points' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Fill two sets on the last split to win' },
  ],
  find: {
    big: (s) => search(s, 100, tag, ([x, y]) => (y.seat === 0 && x.k < 14 ? gain(y) : 0), 2),
    comeback: (s) => search(s, 300, tag, ([, y]) => (y.last && score(y.before.held[0]) < score(y.before.held[1]) ? gain(y) : 0), 2),
  },
});
