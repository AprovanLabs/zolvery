import { video, WHERE, type Take, scripted, follow } from 'kit';
import { cellOf } from 'repo/games/royal-game-of-ur/track';

const cell = (to: number) => {
  const { along, lane } = to === 15 ? { along: 5, lane: 0 } : cellOf(to);
  return (lane ? 1 : 2) * 8 + along;
};

/** Plays `n` moves of a seeded match, starting at move `at`. */
function moment(seed: number, at: number, n: number, gap = 0.9, tail = 0.6): Take {
  let r: any, i = 0;
  return {
    open: { seed, level: 'easy', w: 480, h: 520, dpr: 2.5, botDelay: gap * 1000, speed: 'normal', css: '.ur{row-gap:26px!important;justify-content:flex-start!important}.z-dice-foot{visibility:hidden}' },
    async prepare(s, o) { const m = await scripted(s, o, at); ({ r, i } = m); return m.open; },
    async setup(c) {
      await c.skip(1200);
      await c.around(['.z-seats', '.u-board', '.z-dice-row'], 12);
    },
    async play(c) {
      await c.rec(0.5);
      await follow(c, n, gap, {
        think: 0.25,
        async before(k) { if (k === n - 1) await c.delay(60000); const p = await c.mid(c.loc('.u-board [data-cell]').nth(cell(r.hist[i + k + 1].state.last.to))); c.tap(p.x, p.y); },
      });
      await c.rec(tail);
    },
  };
}

export default video({
  format: 'walkthrough',
  hook: 'This board game is 4,500 years old',
  music: { style: 'caravan', key: 'D', bpm: 104 },
  caption: `The Royal Game of Ur is about 4,500 years old and you can play it ${WHERE}. Free at zolvery.com #boardgames #history #ancienthistory #freegames`,
  end: 'Play a friend with a link.',
  takes: {
    chain: moment(10, 49, 3, 1.1),
    hit: moment(10, 53, 1, 1.6, 1.0),
    win: moment(24, -1, 1, 1.6, 1.2),
  },
  shots: [
    { take: 'chain', from: 0, to: 'end', dur: 5.2, cap: 'Land on a rosette to roll again' },
    { take: 'hit', from: 0, to: 'end', dur: 3.5, cap: 'Land on a rival to send them back' },
    { take: 'win', from: 0, to: 'end', dur: 3.5, cap: 'First to get all seven home wins' },
  ],
});
