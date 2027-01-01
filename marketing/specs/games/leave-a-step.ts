import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { reachedTop } from 'repo/games/leave-a-step/rules';

const up = (m: any) => m.a.levels[m.mv[1].to] - m.a.levels[m.mv[1].from];
const steals = (x: any, y: any) => y.mv[1].to === x.mv[1].from && up(y) === 1;

const GAME = {
  open: { css: '.s-hint{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Every square you leave rises one level',
  caption: 'Climb to the fourth level first. The steps you build behind you are open to your rival too.',
  takes: { a: shot(34, 6, 4, { len: 5 }), b: shot(56, 17, 2, { lead: 0.5 }), c: shot(75, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Climb one level at a time' },
    { take: 'b', from: 0, to: 'end', cap: 'Climb onto the step they just made' },
    { take: 'c', from: 0, to: 'end', cap: 'Reach the fourth level to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && ms[0].i >= 4 && ms[0].i <= 10 && up(ms[0]) === 1 && up(ms[2]) === 1 && ms.filter((m) => up(m) === 1).length + (ms[0].mv[1].to === ms[2].mv[1].from ? 2 : 0)],
      b: [2, (ms) => ms[0].seat === 1 && steals(ms[0], ms[1]) && ms[1].a.levels[ms[1].mv[1].to] >= 2 && ms[1].a.levels[ms[1].mv[1].to] * 2 + up(ms[0])],
      end: [3, (ms) => ms[2].seat === 0 && reachedTop(ms[2].b) && 1 + (steals(ms[1], ms[2]) ? 5 : 0) + (up(ms[0]) === 1 ? 2 : 0) + (ms[2].a.levels.includes(4) ? 1 : 0)],
    }, 200),
  },
});
