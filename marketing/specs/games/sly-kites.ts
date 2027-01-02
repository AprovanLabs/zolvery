import { video, type Cap, type Take } from 'kit';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-beat-time,.z-reference,.sk-key,.sk-past,.sk-mine{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}';
const F = (hand: string[], height: number, lost: string[] = []) => ({ hand, lost, height });
const act = (a: string, target?: number) => ['act', target === undefined ? { act: a } : { act: a, target }];

function take(first: number, round: number, flyers: any[], replay: any[], play: (c: Cap) => Promise<void>, stage = true): Take {
  const before = { by: (first + 2) % 3, act: 'climb', target: null, round: round - 1, judge: null, block: null, caller: null, proved: false, done: true, lie: null, blockLie: null, losses: [], won: 0, heights: flyers.map((f) => f.height), gust: 2 };
  const patch = { flyers, round, gust: 2, log: [before], deck: ['crane', 'hawk', 'turtle', 'octopus', 'crane', 'hawk'] };
  return {
    open: { count: 3, w: 440, h: 900, dpr: 2.3, speed: 'brisk', hold: true, css: css + (stage ? '' : '.sk-stage{display:none!important}') },
    async prepare(s, o) {
      for (let seed = 1; seed < 60; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.first === first) return { seed, patch, replay };
      }
      throw new Error('no seed');
    },
    async setup(c) { await c.skip(3000, 100); await c.around(['.z-rolehead-text', stage ? '.sk-stage' : '.sk-sky'], 10, 0, true); },
    async play(c) { await c.rec(0.5); await play(c); },
  };
}
const allow = ['answer', 'allow'];

export default video({
  hook: 'Bluff about which kites you hold',
  caption: "Claim a kite you don't hold and hope nobody calls it. The last player still flying wins.",
  takes: {
    a: take(0, 3, [F(['crane', 'hawk'], 1), F(['turtle', 'octopus'], 3), F(['hawk', 'crane'], 2)], [], async (c) => {
      await c.click(c.loc('.sk-moves > *').nth(2));
      await c.rec(0.7);
      await c.click(c.btn(/^Claim/));
      await c.rec(0.9);
      await c.bot(allow);
      await c.rec(1.2);
      await c.bot(act('octopus', 2));
      await c.rec(0.9);
      await c.bot(allow);
      await c.rec(1.3);
    }),
    b: take(1, 4, [F(['crane', 'turtle'], 3), F(['turtle', 'turtle'], 2), F(['hawk'], 2, ['crane'])], [{ seat: 1, move: act('octopus', 0) }], async (c) => {
      await c.rec(1.1);
      await c.click(c.loc('.sk-answers > *').nth(1));
      await c.rec(2.4);
    }),
    c: take(1, 7, [F(['hawk'], 5, ['crane']), F(['octopus'], 2, ['turtle']), F([], 0, ['hawk', 'crane'])], [], async (c) => {
      await c.bot(act('climb'));
      await c.rec(1.4);
      const p = await c.mid(c.loc('.sk-flyer').nth(1)); c.tap(p.x, p.y);
      await c.move(act('cut', 1));
      await c.rec(2.8);
    }, false),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Claim a kite to climb or steal height' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Catch a bluff and they lose a kite' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Cut your last rival\'s string to win' },
  ],
});
