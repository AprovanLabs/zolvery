import { video, type Cap, type Take } from 'kit';
import { favors, sumOf, type Round } from 'repo/games/on-balance/rules';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.z-roster,.ob-look,.ob-verdict,.ob-past,.z-controls,.ob-balance small,.ob-kept,.ob-said small,.ob-votes span{display:none!important}.z-rolehead-text{min-height:0!important;height:112px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}.ob-table{min-height:0!important}.ob-head{flex-direction:row!important;flex-wrap:wrap!important;justify-content:center!important;gap:2px 6px!important;padding:6px 4px!important}.ob-scene{width:52px!important}.ob-head h3{font-size:16px!important}';

/** Each hand holds one report for each route. */
function round(routes: number[], vals: number[][], show?: number[], votes?: number[]): Round {
  const hands = vals.map((v, i) => v.map((value, on) => ({ on, value, text: i % 4 })));
  const totals = sumOf(hands.flat());
  const taken = votes ? (votes.filter((x) => x === 0).length > 2 ? 0 : 1) : null;
  return { routes, leader: 1, hands, shown: show ? show.map((k, i) => hands[i][k]) : [], votes: votes ?? [], taken, safe: favors(totals), totals };
}
const GOOD = [[3, 1], [2, 1], [3, 2], [1, 2]];
const flip = (v: number[][]) => v.map(([a, b]) => [b, a]);
const W = [0, 0, 0, 1], L = [1, 1, 1, 0];
const p1 = round([3, 5], GOOD, W, W);
const p2 = round([6, 7], GOOD, W, W);
const p3 = round([8, 9], GOOD, L, L);

function take(wrecker: number, rounds: Round[], replay: any[], play: (c: Cap) => Promise<void>, extra = 0, more = ''): Take {
  const now = rounds[rounds.length - 1];
  const patch = { roles: [0, 1, 2, 3].map((i) => (i === wrecker ? 'wrecker' : 'driver')), rounds, phase: now.shown.length ? 'vote' : 'argue' };
  return {
    open: { seed: 2, count: 4, w: 440, h: 1000, dpr: 2.3, speed: 'brisk', hold: true, css: css + more, patch, replay: replay.map((move, i) => ({ seat: i + 1, move })) },
    async setup(c) { await c.skip(1200, 100); await c.around(['.z-rolehead-text', '.ob-routes'], 10, extra, true); },
    async play(c) { await c.rec(0.5); await play(c); },
  };
}
const vote = async (c: Cap, on: number) => { const p = await c.mid(c.loc('.ob-vote').nth(on)); c.tap(p.x, p.y); await c.move(['vote', on]); };

export default video({
  hook: 'Which route gets the convoy across?',
  caption: 'Weigh the reports your fellow drivers share and vote on a route. Someone at the table wants a wreck. For 4 to 7 players.',
  takes: {
    a: take(3, [p1, round([2, 0], flip(GOOD))], [1, 0, 0].map((k) => ['show', k]), async (c) => {
      await c.click(c.loc('.ob-card').nth(1));
      await c.rec(0.6);
      await c.move(['show', 1]);
      await c.rec(2.2);
      for (const k of [1, 1, 0]) await c.bot(['vote', k]);
      await vote(c, 1);
      await c.rec(1.8);
    }, 135, '.ob-score{display:none!important}'),
    b: take(0, [p1, round([4, 1], [[3, 2], [3, 1], [1, 2], [3, 1]], [1, 1, 1, 0])], [1, 1, 0].map((k) => ['vote', k]), async (c) => {
      await c.rec(0.4);
      await vote(c, 1);
      await c.rec(3.0);
    }),
    c: take(3, [p1, p3, p2, round([1, 2], [[3, 1], [2, 1], [2, 1], [3, 2]], [0, 0, 1, 1])], [0, 0, 1].map((k) => ['vote', k]), async (c) => {
      await c.rec(0.3);
      await vote(c, 0);
      await c.rec(3.6);
    }, 10),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Everyone shows one of their two reports' },
    { take: 'b', from: 0.2, to: 'end', cap: 'The wrecker steers them off course' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Three safe crossings and drivers win' },
  ],
});
