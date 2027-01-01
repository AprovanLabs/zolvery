import { video, type Cap } from 'kit';
import { paced } from './shared/paced';
import { BAR, OFF, apply, see } from 'repo/games/backgammon/board';

const cell = (p: number) => (p === BAR ? 6 : p === OFF ? 27 : p <= 6 ? 27 - p : p <= 12 ? 26 - p : p <= 18 ? p - 13 : p - 12);
const hops = (m: any): number[][] => m.b.last.hops;
const dbl = (m: any) => m.a.dice[0] === m.a.dice[1];
const clean = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.a.passed.length && !m.b.passed.length);
/** Points where this move hits. */
function hits(m: any) {
  const pos = see(m.a.sides, m.seat);
  return hops(m).filter(([f, t]) => apply(pos, f, t)).map((h) => h[1]);
}
async function spot(c: Cap, p: number) {
  const i = cell(p), b = await c.box(`[data-cell="${i}"]`);
  return { x: b.x + b.width / 2, y: i < 14 ? b.y + 22 : b.y + b.height - 22 };
}
async function touch(c: Cap, p: number, wait: number) {
  const { x, y } = await spot(c, p);
  c.tap(x, y);
  await c.page.mouse.click(x, y);
  await c.page.mouse.move(1, 1);
  await c.settle();
  await c.rec(wait);
}

const GAME = {
  open: { w: 520, h: 600, speed: 'fast', css: '.z-controls,.z-auto{display:none!important}' },
  crop: ['.z-seats', '.b-board', '.z-dice'],
  len: 5,
  w: (m: any) => (m.seat ? 1 : 1 + hops(m).length * 0.7),
  async act(c: Cap, m: any) {
    const quick = hops(m).length > 2;
    for (const [f, t] of hops(m)) { await touch(c, f, quick ? 0.17 : 0.3); await touch(c, t, quick ? 0.3 : 0.5); }
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Race all 15 checkers home and off the board',
  caption: 'Play one game, or a match to 3 or 5 points with the doubling cube.',
  takes: { a: shot(62, 10, 2), b: shot(48, 17, 2), c: shot(9, -3, 3, { len: 5.8 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Each die moves one checker' },
    { take: 'b', from: 0, to: 'end', cap: 'Hit a lone checker to send it to the bar' },
    { take: 'c', from: 0, to: 'end', cap: 'Bear off every checker to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [2, (ms) => clean(ms) && ms[0].i >= 4 && ms[0].i < 16 && !dbl(ms[0]) && hops(ms[0]).length === 2 && hops(ms[0])[0][0] !== hops(ms[0])[1][0] && hops(ms[0])[0][1] !== hops(ms[0])[1][0] && !hits(ms[0]).length && !hits(ms[1]).length && !ms[0].a.sides[0][BAR] && !ms[0].a.sides[1][BAR] && !dbl(ms[1]) && ms[0].a.dice[0] + ms[0].a.dice[1]],
      b: [2, (ms) => !dbl(ms[1]) && ms[0].seat === 0 && ms[0].b.passed.length > 0 && ms[0].i >= 6 && ms[0].i < 30 && !dbl(ms[0]) && hops(ms[0]).length === 2 && hits(ms[0]).length === 1 && hops(ms[0])[0][1] === hits(ms[0])[0] && !ms[0].a.sides[0][BAR] && !ms[0].a.sides[1][BAR] && 20 - Math.abs(hits(ms[0])[0] - 12) + hops(ms[0])[0][2]],
      end: [3, (ms) => clean(ms) && ms[2].seat === 0 && dbl(ms[0]) && ms[0].b.sides[0][OFF] - ms[0].a.sides[0][OFF] === 4 && hops(ms[2]).length <= 2 && ms[0].a.sides[1][OFF] + hops(ms[2]).length * 3],
    }, 150),
  },
});
