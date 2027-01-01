import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';
import { scores } from 'repo/games/five-scales/rules';

const wt = (m: any) => m.b.last.weight;
const won = (m: any) => scores(m.b)[m.seat] - scores(m.a)[m.seat];

const GAME = {
  open: { w: 560, h: 700, css: '.f-hint{display:none!important}' },
  crop: ['.z-seats', '.f-board'],
  act: (c: Cap, m: any) => tap(c, c.loc('.f-row').nth(m.mv[1]).locator('.f-next')),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Let them take a light weight, then grab the 9',
  caption: 'The heavier side of each scale wins its prize. Every weight you take uncovers the next one in line.',
  takes: { a: shot(57, 4, 4), b: shot(48, 9, 3, { w: (m) => (m.k === 1 ? 1.8 : 1) }), c: shot(62, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Take the first weight in any line' },
    { take: 'b', from: 0, to: 'end', cap: 'Their pick uncovers a heavier one' },
    { take: 'c', from: 0, to: 'end', cap: 'Tip the last scale to take the lead' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && ms[0].i >= 2 && ms[0].i <= 6 && wt(ms[0]) >= 6 && wt(ms[2]) >= 6 && new Set(ms.map((m) => m.mv[1])).size * 3 + wt(ms[0]) + wt(ms[2])],
      b: [3, (ms) => ms[0].seat === 1 && ms[0].i >= 3 && ms[0].mv[1] === ms[1].mv[1] && wt(ms[0]) <= 4 && wt(ms[1]) === 9 && won(ms[1]) * 3 + (wt(ms[1]) - wt(ms[0])) + ms[1].mv[1]],
      end: [3, (ms) => ms[2].seat === 0 && won(ms[2]) >= 3 && won(ms[2]) * 2 + scores(ms[2].b)[1] + (scores(ms[2].a)[0] <= scores(ms[2].a)[1] ? 6 : 0)],
    }, 150),
  },
});
