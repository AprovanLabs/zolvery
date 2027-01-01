import { video, type Cap, type Take } from 'kit';

const at = (r: number, c: number) => r * 7 + c;
const beacons = [at(1, 1), at(1, 5), at(5, 2), at(4, 6)];
const S = (r: number, c: number, fake?: number) => ['search', fake ? { cell: at(r, c), fake } : { cell: at(r, c) }];
const cell = (i: number) => `.cb-grid [data-cell="${i}"]`;
const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.z-roster,.cb-act:not(:has(.cb-fake)){display:none!important}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}.z-council-cols>div:empty{display:none}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}';

// You search first. The vote falls after the eighth.
function log(plan: any[], jammer: number) {
  const out = plan.map((move, i) => ({ seat: i % 4, move }));
  const votes = [1, 2, 3, 0].map((seat) => ({ seat, move: ['vote', seat === jammer ? (jammer === 0 ? 1 : 0) : jammer] }));
  return [...out.slice(0, 8), ...votes, ...out.slice(8)];
}
const SEEK = log([S(3, 3), S(0, 2), S(6, 6, 3), S(1, 1), S(2, 4), S(4, 0), S(1, 5), S(6, 0), S(4, 1), S(5, 2), S(3, 5), S(5, 6), S(4, 6)], 2);
const JAM = log([S(3, 3), S(0, 2), S(1, 1), S(6, 6), S(4, 2, 3), S(2, 4), S(1, 5), S(6, 0)], 0);

type L = { seat: number; move: any }[];
function take(jammer: number, all: L, i: number, clip: string[], play: (c: Cap, go: (k: number, wait: number) => Promise<void>) => Promise<void>, extra = 0): Take {
  return {
    open: { count: 4, settings: { talk: 'aloud', record: true }, w: 440, h: 960, dpr: 2.3, speed: 'brisk', hold: true, css },
    async prepare(s, o) {
      for (let seed = 1; seed < 50; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.first !== 0) continue;
        return { seed, patch: { beacons, roles: [0, 1, 2, 3].map((k) => (k === jammer ? 'jammer' : 'seeker')) }, replay: all.slice(0, i) };
      }
      throw new Error('no seed');
    },
    async setup(c) { await c.skip(2500, 100); await c.around(['.z-rolehead-text', ...clip], 10, extra, true); },
    async play(c) {
      await c.rec(0.5);
      await play(c, async (k, wait) => {
        const { seat, move } = all[i + k];
        if (seat === 0) { const p = await c.mid(cell(move[1].cell)); c.tap(p.x, p.y); await c.move(move); } else await c.bot(move);
        await c.rec(wait);
      });
    },
  };
}

export default video({
  hook: 'Someone at the table is faking clues',
  caption: "You have 14 searches to find four hidden beacons, and one of you is reporting false distances.",
  takes: {
    a: take(2, SEEK, 4, ['.cb-map'], async (_, go) => { await go(0, 1.2); await go(1, 1.2); await go(2, 1.8); }),
    b: take(0, JAM, 4, ['.cb-map'], async (c) => {
      await c.click(cell(at(4, 2)));
      await c.rec(1.1);
      await c.click(c.loc('.cb-fake-row .z-choice button').nth(2));
      await c.rec(0.8);
      await c.click(c.btn(/^Fake/));
      await c.rec(2.0);
    }, 100),
    c: take(2, SEEK, 14, ['.cb-map'], async (_, go) => { await go(0, 0.9); await go(1, 1.0); await go(2, 3.0); }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Each miss tells how near a beacon is' },
    { take: 'b', from: 0.2, to: 'end', cap: 'As the jammer, report a false distance' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Find all four beacons to win' },
  ],
});
