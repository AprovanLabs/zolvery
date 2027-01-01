import { video, type Take } from 'kit';
import * as M from 'repo/games/tramplewise/meadow';

/** Sends every animal but the last two home, then sends those in the best order. */
function meadow(seed: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, -2)]]] }] };
    },
    async setup(c) { await c.skip(600); await c.around(['.tw-stats', '.tw-meadow'], 8); },
    async play(c) {
      await c.rec(0.2);
      for (const a of st.solution.slice(-2)) {
        const cell = c.loc(`[data-cell="${st.starts[a]}"]`);
        await c.click(cell);
        await c.rec(0.45);
        await c.click(cell);
        await c.rec(1.1);
      }
      await c.recUntil(c.over, 1);
      await c.rec(0.9);
    },
  };
}

export default video({
  hook: 'Animals prefer paths others have worn',
  caption: 'Choose who walks home first. Later animals follow the paths earlier ones wore through the grass.',
  takes: { a: meadow(96), b: meadow(15) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Who goes first to save grass?', cap: 'The rabbit, wearing a path for the mouse' },
    { take: 'b', from: 0, to: 'end', head: 'Animals walk around friends still waiting', say: 'Owl or fox first to save grass?', cap: "The owl, which is blocking the fox's way" },
  ],
  find: {
    // Last pairs where the order matters most.
    async last(s) {
      const names = ['fox', 'rabbit', 'mouse', 'owl', 'duck', 'bear'];
      for (let seed = 1; seed <= 100; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const pre = st.solution.slice(0, -2), [a, b] = st.solution.slice(-2);
        const base = M.walk(st, pre).left;
        const good = M.walk(st, [...pre, a, b]), bad = M.walk(st, [...pre, b, a]);
        const gap = good.left - bad.left;
        if (gap < 3) continue;
        const first = base - M.walk(st, [...pre, a]).left, second = base - first - good.left;
        const alone = base - M.walk(st, [...pre, b]).left;
        const blocks = good.ways[pre.length + 1].includes(st.starts[a]);
        console.log(seed, `${st.rows}x${st.cols}`, names[a], 'then', names[b], 'gap', gap, 'costs', first, second, 'alone', alone, blocks ? 'BLOCK' : '', 'len', good.ways.slice(-2).map((w) => w.length).join(','));
      }
    },
  },
});
