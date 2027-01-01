import { video, type Take } from 'kit';
import * as F from 'repo/games/slow-harvest/field';

/** Plays the first six moves of `path`, then taps the last two. */
function field(seed: number, path: number[]): Take {
  return {
    open: { seed, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal', replay: path.slice(0, 6).map((to) => ({ seat: 0, move: ['go', to] })) },
    async setup(c) { await c.skip(500); await c.around(['.s-head', '.s-field'], 10); },
    async play(c) {
      await c.rec(0.25);
      for (const to of path.slice(6)) {
        await c.click(c.loc(`[data-cell="${to}"]`));
        await c.rec(1.1);
      }
      await c.move(['bank']);
      await c.rec(1.1);
    },
  };
}

export default video({
  hook: 'Every crop you pass doubles in value',
  caption: 'Slide your basket to pick one crop a move. Every crop you pass on the way doubles in value.',
  takes: { a: field(16, [23, 3, 18, 13, 10, 14, 11, 12]), b: field(62, [15, 0, 20, 5, 10, 12, 22, 17]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Best two moves from here?', cap: 'Pass the 8 to double it, then take 16' },
    { take: 'b', from: 0, to: 'end', head: 'Crops double as you pass. Score 13 more', say: 'Which crop do you pick first?', cap: 'The bottom 1, so the 6 doubles to 12' },
  ],
  find: {
    // Endings where passing a crop and coming back for it clearly wins.
    async ends(s) {
      for (let seed = 1; seed <= 100; seed++) {
        const st = (await s.start({ seed })).state;
        const pre: number[] = [];
        for (let k = 0; k < 6; k++) pre.push(F.plan(F.walk(st, pre), 8 - k, 8).first);
        const w = F.walk(st, pre);
        const lines = F.targets(w).flatMap((a) => {
          const w1 = F.walk(st, [...pre, a]);
          return F.targets(w1).map((b) => ({ a, b, v1: w.crops[a], v2: w1.crops[b], sum: w.crops[a] + w1.crops[b] }));
        }).sort((x, y) => y.sum - x.sum);
        const [best, next] = lines;
        if (!next || best.sum - next.sum < 3 || w.score + best.sum <= st.par) continue;
        if (!F.way(w.at, best.a)!.includes(best.b) || w.crops[best.b] >= 16) continue;
        const greedy = Math.max(...F.targets(w).map((i) => w.crops[i]));
        if (best.v1 >= greedy) continue;
        console.log(seed, `[${[...pre, best.a, best.b].join(', ')}]`, 'pick', best.v1, 'then', best.v2, 'greedy', greedy, 'margin', best.sum - next.sum, 'score', w.score, 'par', st.par, 'opts', F.targets(w).length);
      }
    },
  },
});
