import { video, type Cap } from 'kit';
import { paced, type M, tap, press } from './shared/paced';
import { homeCount, placeOf, tableOf } from 'repo/games/cards-and-marbles/board';
import { layout } from 'repo/games/cards-and-marbles/layout';
import { choice, NONE } from 'repo/games/cards-and-marbles/pick';

const done = (m: any) => m.b.done[m.seat];
const rank = (m: any) => (m.mv[0] === 'play' ? m.mv[1].card[0] : '');
const from = (m: any) => m.a.at[m.mv[1].path[0]];
const to = (m: any) => m.mv[1].path[1];
const steps = (p: number) => `${71 - p} step${p === 70 ? '' : 's'} from home`;
const live = (ms: any[]) => ms.every((m) => m.mv[0] === 'play' && done(m).kind !== 'fold');
const busy = (s: any) => s.at.filter((p: number) => p >= 0 && p <= 70).length;

async function choose(c: Cap, m: any, seen = true) {
  const { card, swap } = m.mv[1];
  const hand = c.loc(`.c-hand [data-card="${card}"]`).first();
  if (seen) await press(c, hand, 0.5); else { await c.click(hand, { mark: false, dom: true }); await c.rec(0.3); }
  const src = c.loc(`.c-hit[data-kind="source"][aria-label="Your marble ${steps(from(m))}"]`);
  if (await src.count()) await press(c, src, 0.35);
  const goal = to(m) > 70 ? `Move to home spot ${to(m) - 70}` : `Move to ${steps(to(m))}`;
  await tap(c, swap !== undefined ? `.c-hit[aria-label$=", ${steps(to(m))}"]` : `.c-hit[aria-label^="${goal}"]`);
}

const GAME = {
  open: { settings: { marbles: '3' }, w: 460, h: 640, css: '.c-bar,.z-seats{display:none!important}' },
  crop: ['.c-table', '.c-hand'],
  max: 300,
  len: 5.2,
  w: (m: any) => (m.seat ? 0.6 : 2.2),
  act: (c: Cap, m: any) => choose(c, m),
};
const { shot, search } = paced(GAME as any);

const board = { open: { css: '.c-bar{display:none!important}.c-hand{visibility:hidden!important}' }, crop: ['.z-seats', '.c-table'], act: (c: Cap, m: M) => choose(c, m, false) };

/** One jack swap on its own: pick the jack, look at the options, swap, and hold. */
const swap = {
  open: { speed: 'relaxed' },
  lead: 0.6,
  len: 4.4,
  async act(c: Cap, m: M) {
    await press(c, c.loc(`.c-hand [data-card="${m.mv[1].card}"]`), 1.4);
    await tap(c, `.c-hit[aria-label$=" ${steps(to(m))}"]`, 0.15);
  },
};

export default video({
  hook: 'Play a jack to swap marbles with a rival',
  caption: 'Four to six players race marbles home with a deck of cards. A four even moves you backward.',
  takes: { a: shot(30, 125, 4), b: shot(114, 106, 1, swap), c: shot(60, -3, 3, board) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Each card moves a marble that far' },
    { take: 'b', from: 0, to: 'end', cap: 'Swap with a rival to jump ahead' },
    { take: 'c', from: 0, to: 'end', cap: 'Get all three marbles home first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && live(ms) && ms[0].i > 15 && '689T'.includes(rank(ms[0])) && from(ms[0]) > 0 && to(ms[0]) > 0 && to(ms[0]) < 70 && ms[0].a.hands[0].length >= 3 && ms.slice(1).every((m) => !done(m).hit.length) && busy(ms[0].a) + done(ms[0]).hit.length * 4],
      b: [1, (ms) => {
        const m = ms[0];
        if (m.seat || m.mv[0] !== 'play' || done(m).kind !== 'swap' || from(m) < 4 || from(m) > 30 || to(m) > 64 || to(m) - from(m) < 25 || m.a.hands[0].length < 3) return 0;
        const L = layout(m.a, 0), [p, q] = [L.at[placeOf(m.a, 0, from(m))], L.at[placeOf(m.a, 0, to(m))]];
        const c = choice(tableOf(m.a), 0, 'J', { ...NONE, card: m.mv[1].card, from: m.mv[1].path[0] });
        return c.sources.length === 1 && Math.hypot(p.x - q.x, p.y - q.y) * 3 + (to(m) - from(m)) / 3 - c.shown.length * 5;
      }],
      end: [3, (ms) => ms[2].seat === 0 && live(ms) && homeCount(ms[2].b, 0) === 3 && from(ms[2]) > 0 && from(ms[2]) <= 70 && '235689T'.includes(rank(ms[2])) && homeCount(ms[0].a, 1) + homeCount(ms[0].a, 2) + homeCount(ms[0].a, 3) + 1],
    }, 150),
  },
});
