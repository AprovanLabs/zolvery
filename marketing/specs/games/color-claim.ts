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

/** Points at a color first, which lights up the tiles it would take. */
async function aim(c: Cap, m: any) {
  const chip = c.loc('.c-chip').nth(m.mv[1]), p = await c.mid(chip);
  await c.page.mouse.move(p.x - 2, p.y);
  await c.page.mouse.move(p.x, p.y);
  await c.settle();
  await c.rec(0.6);
  await tap(c, chip);
  await c.page.mouse.move(1, 1);
  await c.settle();
}

export default video({
  hook: 'Wall off tiles and they all become yours',
  caption: 'Race a friend to 41 of the 81 tiles. Every color has a symbol, and most of our games are color-blind friendly.',
  takes: { a: shot(51, 8, 3, { lead: 0.7, act: aim }), b: shot(28, 19, 3), c: shot(30, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', gray: true, cap: 'Every color has a symbol of its own' },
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
