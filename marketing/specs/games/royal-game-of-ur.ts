import { video, moment } from 'kit';
import * as U from 'repo/games/royal-game-of-ur/track';

const cell = (to: number) => {
  const { along, lane } = to === 15 ? { along: 5, lane: 0 } : U.cellOf(to);
  return (lane ? 1 : 2) * 8 + along;
};

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find royal-game-of-ur` lists good ones. */
const play = (seed: number, at: number, n: number, gap = 1.1, tail = 0.8) => moment({
  open: { seed, w: 480, h: 520, dpr: 2.5, css: '.ur{row-gap:26px!important;justify-content:flex-start!important}.z-dice-foot{visibility:hidden}' },
  at, n, gap, tail, lead: 0.6, pad: 12,
  crop: ['.z-seats', '.u-board', '.z-dice-row'],
  tap: (_, __, after, c) => c.loc('.u-board [data-cell]').nth(cell(after.last.to)),
});

export default video({
  hook: 'This board game is 4,500 years old',
  caption: 'People were playing this race game in Mesopotamia 4,500 years ago.',
  mood: 'ancient',
  takes: {
    chain: play(10, 49, 3),
    hit: play(10, 52, 3, 1.3),
    win: play(24, -3, 3, 1.2, 1.4),
  },
  parts: [
    { take: 'chain', from: 0.2, to: 'end', cap: 'Land on a rosette to roll again' },
    { take: 'hit', from: 0.2, to: 'end', cap: 'Land on a rival to send them back' },
    { take: 'win', from: 0.2, to: 'end', cap: 'First to get all seven home wins' },
  ],
  find: {
    async moments(s) {
      const on = (st: any) => st.sides.reduce((n: number, side: number[]) => n + side.slice(1, 15).reduce((a, b) => a + b, 0), 0);
      const out: any[] = [];
      for (let seed = 1; seed <= 40; seed++) {
        const r = await s.play(await s.start({ seed, level: 'easy' }), undefined, 160);
        const tag = (i: number) => { const L = r.hist[i + 1].state.last; return (r.log[i].seat ? 'b' : 'a') + (L.captured ? 'X' : U.isRosette(L.to) ? 'R' : L.to === 15 ? 'H' : '.'); };
        r.log.forEach((l: any, i: number) => {
          if (l.seat !== 0 || i < 14 || i + 8 > r.log.length) return;
          const seq = r.log.slice(i, i + 8).map((_: any, k: number) => tag(i + k));
          const w = seq.join(' ');
          // Wants a rosette chain early, then a capture.
          const sc = on(r.hist[i].state) + (/^aR a/.test(w) ? 6 : 0) + (/^aR aR/.test(w) ? 4 : 0) + (/aX/.test(seq.slice(3).join()) ? 6 : 0) + (/aH/.test(w) ? 2 : 0) + (w.match(/bX/g) ? -2 : 0);
          out.push([sc, seed, i, on(r.hist[i].state), w]);
        });
        if (r.match.result?.winners?.[0] === 0) console.log('win', seed, r.log.length, r.log.slice(-6).map((_: any, k: number) => tag(r.log.length - 6 + k)).join(' '));
      }
      out.sort((a, b) => b[0] - a[0]);
      for (const o of out.slice(0, 12)) console.log(o.join(' | '));
    },
  },
});
