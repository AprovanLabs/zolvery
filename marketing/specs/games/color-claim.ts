import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';

const took = (m: any) => m.b.last.took.length;
const fenced = (m: any) => m.b.last.fenced.length;

const GAME = {
  open: { css: '.c-hint{display:none!important}' },
  crop: ['.z-seats', '.c-palette'],
  act: (c: Cap, m: any) => tap(c, c.loc('.c-chip').nth(m.mv[1])),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Wall off tiles and they all become yours',
  caption: 'Two players spread out from opposite corners. Whoever holds 41 of the 81 tiles first wins.',
  takes: { a: shot(51, 8, 4), b: shot(28, 19, 3), c: shot(30, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Pick a color to spread your patch' },
    { take: 'b', from: 0, to: 'end', cap: 'Cut off tiles and they join your patch' },
    { take: 'c', from: 0, to: 'end', cap: 'Hold more than half the board to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && ms[0].i >= 4 && ms[0].i <= 9 && ms.every((m) => took(m) >= 3 && !fenced(m)) && ms.reduce((n, m) => n + took(m), 0)],
      b: [3, (ms) => ms[0].seat === 0 && fenced(ms[2]) >= 5 && !fenced(ms[0]) && !fenced(ms[1]) && fenced(ms[2]) + took(ms[0])],
      end: [3, (ms) => ms[2].seat === 0 && took(ms[2]) + fenced(ms[2]) + took(ms[0]) + ms[2].b.counts[1] / 3 - (ms[0].a.counts[0] < ms[0].a.counts[1] ? -6 : 0)],
    }, 60),
  },
});
