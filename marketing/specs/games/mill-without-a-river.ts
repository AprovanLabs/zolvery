import { video, type Take, type Cap, drag } from 'kit';
import * as V from 'repo/games/mill-without-a-river/valley';

const cell = (c: Cap, i: number) => c.loc(`[data-cell="${i}"]`);

/** Draws all but the last `left` squares of the river, then drags the rest to the sea. */
function valley(seed: number, left: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, -left)]]] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-cells', 10); },
    async play(c) {
      const path = st.solution.slice(-left - 1);
      await c.rec(0.2);
      await drag(c, await Promise.all(path.map((i: number) => c.mid(cell(c, i)))), 1.3, { hold: 0.1 });
      await c.recUntil(c.over, 1);
      c.mark('flow');
      await c.rec(2.2);
    },
  };
}

export default video({
  hook: 'The river has to flow past the mill wheel',
  caption: 'The river dried up long ago. Use the bridges, mills, and cottages it left behind to draw it back.',
  takes: { a: valley(12, 3), b: valley(9, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which way to the sea from here?', cap: 'Right, so it runs past the wheel' },
    { take: 'b', from: 0, to: 'end', head: 'Matching cottages sit on opposite banks', say: 'Right or down to the sea?', cap: 'Right and down, to split the cottages' },
  ],
  find: {
    // Endings with a fork, where a mill or a pair of cottages is still waiting for the river.
    async ends(s) {
      const got: any = { mill: 0, pair: 0 };
      for (let seed = 1; seed <= 300; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        for (let left = 4; left <= 7; left++) {
          const k = st.solution.length - left;
          if (k < 2) continue;
          const c = { ...st, steps: st.solution.slice(0, k) };
          if (V.clueCount(st) - V.fitted(c) > 2 || V.options(c).length < 2) continue;
          if (st.bridges.some((b: any) => !V.crossed(c, b))) continue;
          const kind = st.mills.some((m: any) => !V.turned(c, m)) ? 'mill' : 'pair';
          const rest = st.solution.slice(k - 1);
          let turns = 0;
          for (let i = 2; i < rest.length; i++) if (rest[i] - rest[i - 1] !== rest[i - 1] - rest[i - 2]) turns++;
          if (turns < 1 || turns > 2 || got[kind] > 10) continue;
          got[kind]++;
          console.log(kind, seed, left, V.write(st), 'path', st.solution.join(','));
          break;
        }
      }
    },
  },
});
