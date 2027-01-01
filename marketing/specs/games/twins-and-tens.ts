import { video, type Take } from 'kit';
import * as P from 'repo/games/twins-and-tens/pairs';

/** Clears the first `k` pairs of the solution, then taps out `pairs`. `held` starts with the first number chosen. */
function grid(seed: number, k: number, pairs: P.Pair[], held = false): Take {
  const cell = (i: number) => `[data-cell="${i}"]`;
  return {
    open: { seed, settings: { level: 'medium' }, w: 460, h: 800, room: 500, dpr: 2.4, speed: 'normal', css: '.t-clear { padding: 0; min-height: 460px; align-content: center }' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, k)]]] }] };
    },
    async setup(c) {
      await c.skip(400);
      if (held) await c.click(c.loc(`[data-cell="${pairs[0][0]}"]`), { mark: false });
      await c.skip(300);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.3);
      for (const [a, b] of pairs) {
        if (!held) {
          await c.click(c.loc(cell(a)));
          c.cue('tap', 0.6);
          await c.rec(0.45);
        }
        await c.click(c.loc(cell(b)));
        c.cue('take', 0.7);
        await c.rec(0.7);
      }
      await c.rec(pairs.length > 1 ? 1.2 : 2.2);
    },
  };
}

export default video({
  hook: 'Pair twins or sums of 10 in a clear line',
  caption: 'Clear the grid by pairing equal numbers or two that add to 10. Each pair you clear can open up another.',
  takes: { a: grid(11, 6, [[1, 22]], true), b: grid(413, 16, [[19, 1], [0, 5]]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'What can this 3 pair with?', cap: 'The 7 makes 10 along a clear diagonal' },
    { take: 'b', from: 0, to: 'end', head: 'Pair twins or sums of 10 to clear the grid', say: 'Which 4 pairs with the 6?', cap: 'The middle 4, so the outer 4s can meet' },
  ],
  find: {
    // A number with one partner in reach across a gap, and endings where the wrong pair strands the rest.
    async pairs(s) {
      for (let seed = 1; seed <= 450; seed++) {
        const st = (await s.start({ seed, settings: { level: 'medium' } })).state;
        const sol: P.Pair[] = st.solution;
        const far = (a: number, b: number) => Math.max(Math.abs(Math.floor(a / st.cols) - Math.floor(b / st.cols)), Math.abs((a % st.cols) - (b % st.cols)));
        const say = ([a, b]: P.Pair) => `${st.nums[a]}&${st.nums[b]}/${far(a, b)}`;
        const k = 6, board = P.after(st, sol.slice(0, k));
        board.forEach((v, a) => {
          if (!v) return;
          const to = P.reach(st, board, a).filter((b) => P.match(v, board[b]));
          const decoys = board.filter((w, b) => b !== a && P.match(v, w)).length;
          if (to.length === 1 && board[to[0]] !== v && far(a, to[0]) >= 2 && decoys >= 3) console.log('one', seed, k, JSON.stringify([[a, to[0]]]), say([a, to[0]]));
        });
        const e = sol.length - 2;
        const end = P.after(st, sol.slice(0, e)), ms = P.moves(st, end);
        const works = ms.filter((m) => P.moves(st, P.after(st, [...sol.slice(0, e), m])).length);
        if (ms.length > 1 && works.length === 1) console.log('end', seed, e, JSON.stringify(sol.slice(e)), say(sol[e]), 'then', say(sol[e + 1]));
      }
    },
  },
});
