import { widgetVideo, type MiniStep } from 'kit';
import * as U from 'repo/games/royal-game-of-ur/track';

const cell = (to: number) => {
  const { along, lane } = to === 15 ? { along: 5, lane: 0 } : U.cellOf(to);
  return (lane ? 1 : 2) * 8 + along;
};
const on = (s: any) => s.sides.reduce((n: number, side: number[]) => n + side.slice(1, 15).reduce((a, b) => a + b, 0), 0);
const tag = (s: any) => (s.last.captured ? 'X' : U.isRosette(s.last.to) ? 'R' : s.last.to === 15 ? 'H' : '.');
const show = (e: MiniStep) => tag(e.mid) + '/' + e.replies!.map((r) => tag(r.match.state)).join('');

export default widgetVideo({
  concept: 'friends',
  hook: 'An ancient rivalry, one turn at a time',
  caption: 'This race game comes from Mesopotamia and is about 4,500 years old. Now you can play it with a friend all day.',
  caps: ['Hit a rosette, then send Theo back', 'Theo gets his revenge', 'Take another piece in the full app'],
  seed: 26, at: 31, n: [2, 0, 1],
  mood: 'ancient',
  sound: (e, reply) => (!reply && e.mid.last.captured ? 'hit' : 'clack'),
  tap: (e) => ['.u-board [data-cell]', cell(e.mid.last.to)],
  find: {
    best: (g) => g.search(3, ([a, b, c]) => (show(a) === 'R/' && show(b) === 'X/X' && c.replies!.length <= 1 && c.mid.last.to > 4 ? on(a.a) + (tag(c.mid) === '.' ? 0 : 5) : 0), { seeds: 60, show }),
  },
});
