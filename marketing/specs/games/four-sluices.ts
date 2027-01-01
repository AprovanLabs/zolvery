import { video, type Cap, type Take } from 'kit';
import { resolve, SLUICES, type Round } from 'repo/games/four-sluices/rules';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.z-roster,.fs-look,.fs-log,.fs-told{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}.z-council-cols>*:empty{display:none}';
const boats = (b: number[]) => SLUICES.map((s) => b.includes(s));
const done = (b: number[], at: number[], to: number[], jam = -1): Round => ({ boats: boats(b), at, to, out: resolve(to, jam) });
const PAST = [done([0, 2], [0, 3, 2, 1], [0, 0, 2, 2]), done([1, 3], [0, 0, 3, 2], [1, 1, 3, 3]), done([1, 2], [0, 1, 2, 2], [1, 1, 2, 2]), done([0, 2], [0, 0, 2, 2], [0, 0, 2, 2])];
const spot = (s: number) => `.fs-spot[data-s="${s}"] .fs-sluice`;

type Plan = { pirate: number; past: Round[]; b: number[]; at: number[]; to: number[]; work?: boolean };
function take(p: Plan, clip: string, play: (c: Cap) => Promise<void>, extra = ''): Take {
  const now: Round = { boats: boats(p.b), at: p.work ? p.at : [], to: [], out: [] };
  const patch = { roles: [0, 1, 2, 3].map((i) => (i === p.pirate ? 'pirate' : 'keeper')), rounds: [...p.past, now], spots: [p.b[0], p.b[1], p.b[0], p.b[1]], phase: p.work ? 'work' : 'go' };
  const replay = [1, 2, 3].map((seat) => ({ seat, move: p.work ? ['work', { to: p.to[seat] }] : ['go', p.at[seat]] }));
  return {
    open: { seed: 3, count: 4, settings: { talk: 'aloud' }, w: 440, h: 900, dpr: 2.3, speed: 'brisk', hold: true, css: css + extra, patch, replay },
    async setup(c) { await c.skip(1200, 100); await c.around(['.z-rolehead-text', clip], 10, 0, true); },
    async play(c) { await c.rec(0.5); await play(c); },
  };
}

const A: Plan = { pirate: 3, past: PAST.slice(0, 2), b: [1, 3], at: [1, 0, 3, 2], to: [1, 1, 3, 3] };
const B: Plan = { pirate: 0, past: PAST.slice(0, 2), b: [1, 3], at: [0, 1, 3, 2], to: [1, 1, 3, 3], work: true };
const C: Plan = { pirate: 2, past: [PAST[0], done([1, 3], [0, 0, 3, 2], [1, 1, 3, 3], 3), PAST[2], PAST[3]], b: [1, 3], at: [0, 1, 3, 2], to: [1, 1, 3, 3], work: true };

export default video({
  hook: 'A pirate is hiding among the canal keepers',
  caption: 'Open sluices in pairs to let boats through while one hidden pirate jams them. For 4 to 6 players.',
  takes: {
    a: take(A, '.fs-ring', async (c) => {
      await c.click(spot(1));
      await c.rec(0.6);
      await c.move(['go', 1]);
      await c.rec(1.5);
      await c.click(spot(1));
      await c.rec(0.4);
      for (const s of [1, 2, 3]) await c.bot(['work', { to: A.to[s] }]);
      await c.move(['work', { to: 1 }]);
      await c.rec(1.9);
    }, '.z-controls{display:none!important}'),
    b: take(B, '.z-controls', async (c) => {
      await c.click(spot(1));
      await c.rec(0.8);
      await c.click(c.btn(/^Jam/));
      await c.rec(3.0);
    }, '.z-council-cols>div:has(.fs-spot[data-out]) .z-controls{visibility:hidden}'),
    c: take(C, '.fs-ring', async (c) => {
      await c.click(spot(1));
      await c.rec(0.7);
      await c.move(['work', { to: 1 }]);
      await c.rec(3.6);
    }, '.z-controls{display:none!important}'),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Two helpers open a sluice for its boat' },
    { take: 'b', from: 0.2, to: 'end', cap: 'The pirate can secretly jam a sluice' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Get 9 boats through to win' },
  ],
});
