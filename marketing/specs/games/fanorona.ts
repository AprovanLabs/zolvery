import { video, type Cap } from 'kit';
import { paced, at, press } from './shared/paced';

const took = (m: any) => m.a.board.filter((p: number, i: number) => p === 2 - m.seat && !m.b.board[i]).length;
const way = (m: any) => m.mv[1]?.take;
const ok = (ms: any[]) => ms[0].seat === 0 && !ms[0].a.chain && ms.every((m) => m.mv[0] === 'step');

const GAME = {
  open: { css: '.fn-foot{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  w: (m: any) => (m.seat ? 0.8 : 1.5),
  // A looser opening gives more varied captures.
  choose: (m: any, seat: number, i: number, s: any) => (seat === 0 && i < 6 ? s.bot(m, 0, 'easy') : undefined),
  async act(c: Cap, m: any) {
    if (!m.a.chain) await press(c, m.mv[1].from, 0.25);
    const p = await c.mid(at(m.mv[1].to));
    await c.page.mouse.move(p.x - 3, p.y); await c.page.mouse.move(p.x, p.y); await c.settle();
    await c.rec(0.4);
    c.tap(p.x, p.y);
    await c.page.mouse.move(1, 1);
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: "Madagascar's game of capturing whole lines",
  caption: 'Fanorona is a board game from Madagascar. Step toward a line of enemy pieces or straight away from it to take them all.',
  takes: { a: shot(35, 9, 2), b: shot(35, 11, 2), c: shot(56, -3, 3, { len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Step up to a line to take all of it' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Pull away from a line to take it too' },
    { take: 'c', from: 0, to: 'end', cap: 'Keep capturing with the same piece' },
  ],
  find: {
    best: (s) => search(s, {
      a: [2, (ms) => ok(ms) && ms[0].i >= 2 && way(ms[0]) === 'a' && took(ms[0]) >= 2 && ms[1].seat === 1 && took(ms[0]) * 2 + took(ms[1])],
      b: [2, (ms) => ok(ms) && ms[0].i >= 2 && way(ms[0]) === 'w' && took(ms[0]) >= 2 && ms[1].seat === 1 && took(ms[0]) * 2 + took(ms[1])],
      end: [3, (ms) => ok(ms) && ms.every((m) => m.seat === 0 && took(m)) && ms[2].b.over === 'taken' && ms[2].b.taken.length + ms[0].i / 10],
    }, 200),
  },
});
