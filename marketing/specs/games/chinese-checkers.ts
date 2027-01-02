import { video, type Cap } from 'kit';
import { paced, pick, at, type M } from './shared/paced';
import { CORNER, home, left } from 'repo/games/chinese-checkers/board';

const hops = (m: any) => m.b.recent.at(-1).path.length - 1;
const gain = (m: any) => left(m.a, m.seat) - left(m.b, m.seat);
const mine = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'move');
/** How many players have marbles in the middle of the star. */
const mixed = (s: any) => new Set(s.board.filter((v: number, i: number) => v && CORNER[i] < 0)).size;

const GAME = {
  open: { count: 4, css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 500,
  w: (m: any) => (m.seat ? 0.8 : 1.3) + hops(m) * 0.25,
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to, 0.45),
};
const { shot, search } = paced(GAME as any);

/** Films close around one stretch of moves, where the marks on the marbles are easy to see. */
const close = {
  open: { dpr: 3.5 },
  async setup(c: Cap, ms: M[]) {
    const b = await c.bounds(ms.flatMap((m) => m.b.recent.at(-1).path.map(at)), 0), all = c.clip, board = await c.box('.z-cells');
    // The same shape as the other takes, so the panel stays put.
    const k = Math.min(1, Math.max((b.width + 60) / all.width, (b.height + 60) / all.height, 0.55)), width = all.width * k, height = all.height * k;
    const keep = (v: number, lo: number, len: number, size: number) => Math.max(lo, Math.min(lo + len - size, v - size / 2));
    c.setClip({ x: keep(b.x + b.width / 2, all.x, all.width, width), y: keep(b.y + b.height / 2, board.y - 6, all.y + all.height - board.y + 6, height), width, height });
  },
};

export default video({
  hook: 'Hop across the board in one chain of jumps',
  caption: "Two to six players race across the star. Each player's marbles carry a shape, so color-blind friends can join in.",
  takes: { a: shot(22, 60, 2, { len: 5 }), b: shot(7, 56, 3, close), c: shot(13, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Chain as many jumps as you can find' },
    { take: 'b', from: 0, to: 'end', gray: true, cap: "Spot your marbles by their shape" },
    { take: 'c', from: 0, to: 'end', cap: 'Fill the far corner with all ten' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => mine(ms) && ms[0].i >= 24 && ms[0].i <= 70 && mixed(ms[0].a) === 4 && hops(ms[0]) >= 2 && hops(ms[0]) <= 3 && ms.every((m) => m.b.recent.at(-1).path.every((i: number) => CORNER[i] < 0)) && ms.reduce((n, m) => n + gain(m) + hops(m), 0)],
      b: [2, (ms) => mine(ms) && hops(ms[0]) >= 5 && hops(ms[0]) * 3 + gain(ms[0]) - hops(ms[1])],
      end: [3, (ms) => ms[2].seat === 0 && ms[2].b.over === 'home' && gain(ms[2]) >= 2 && gain(ms[2]) + gain(ms[0]) + [1, 2, 3].reduce((n, k) => n + home(ms[2].b, k), 0) / 4],
    }, 40),
  },
});
