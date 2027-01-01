import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { home, left } from 'repo/games/chinese-checkers/board';

const hops = (m: any) => m.b.recent.at(-1).path.length - 1;
const gain = (m: any) => left(m.a, m.seat) - left(m.b, m.seat);
const mine = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'move');

const GAME = {
  open: { css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  w: (m: any) => (m.seat ? 0.8 : 1.3) + hops(m) * 0.25,
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to, 0.45),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Hop across the board in one chain of jumps',
  caption: 'Two to six players can race. Jump over any marble and keep going as long as you can.',
  takes: { a: shot(17, 18, 4, { len: 5.2 }), b: shot(27, 38, 2, { len: 5 }), c: shot(107, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Hop over marbles to move faster' },
    { take: 'b', from: 0, to: 'end', cap: 'Chain as many jumps as you can find' },
    { take: 'c', from: 0, to: 'end', cap: 'Fill the far corner with all ten' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => mine(ms) && ms[0].i >= 16 && ms[0].i <= 36 && hops(ms[0]) >= 2 && hops(ms[0]) <= 3 && hops(ms[2]) >= 2 && hops(ms[2]) <= 3 && ms.reduce((n, m) => n + gain(m), 0)],
      b: [2, (ms) => mine(ms) && hops(ms[0]) >= 5 && hops(ms[0]) * 3 + gain(ms[0]) - hops(ms[1])],
      end: [3, (ms) => mine(ms) && ms[2].b.over === 'home' && gain(ms[2]) >= 2 && gain(ms[2]) + gain(ms[0]) + home(ms[2].b, 1) / 2],
    }, 120),
  },
});
