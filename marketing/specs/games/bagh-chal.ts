import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';

const took = (m: any) => m.b.last.took >= 0;
const catches = (ms: any[]) => ms.filter(took).length;

const GAME = {
  open: { level: 'medium', css: '.z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 200,
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'This hunt from Nepal pits tigers against goats',
  caption: 'A traditional board game from Nepal. Tigers try to catch five goats while the goats try to trap them.',
  takes: { a: shot(6, 28, 4), b: shot(6, 41, 3), c: shot(6, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Goats fill the board one at a time' },
    { take: 'b', from: 0, to: 'end', cap: 'Jump over a goat to catch it' },
    { take: 'c', from: 0, to: 'end', cap: 'Catch five goats to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 1 && ms[0].a.hand <= 12 && ms[0].a.hand >= 6 && !catches(ms) && ms[0].a.caught <= 1 && 20 - ms[0].a.hand],
      b: [3, (ms) => ms[0].seat === 0 && took(ms[0]) && took(ms[2]) && ms[0].a.caught <= 2 && 20 - ms[0].a.hand],
      end: [3, (ms) => ms[0].seat === 0 && ms[2].b.over === 'caught' && took(ms[2]) && 20 - ms[0].a.hand + (took(ms[0]) ? 8 : 0)],
    }, 40),
  },
});
