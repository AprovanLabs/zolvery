import { video, type Take, drag } from 'kit';
import * as T from 'repo/games/tallywalk/trail';

/** Walks all but the last `left` squares, then drags the path home. */
function woods(seed: number, left: number): Take {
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
      await c.rec(0.25);
      await drag(c, await Promise.all(path.map((i: number) => c.mid(c.loc(`[data-cell="${i}"]`)))), 0.28 * left, { hold: 0.1 });
      await c.recUntil(c.over, 1);
      await c.rec(1.3);
    },
  };
}

export default video({
  hook: 'You hold four mushrooms. Walk every square',
  caption: 'Walk every square on the way home. Each number says how many mushrooms you should hold when you reach it.',
  takes: { a: woods(20, 8), b: woods(31, 8) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Each number counts what you hold', cap: 'Pass the 4, pick one more, then the 5' },
    { take: 'b', from: 0, to: 'end', head: 'You have three mushrooms and need four', say: 'Which way gets you to the 4?', cap: 'Pick one, pass the 4, then grab the last' },
  ],
  find: {
    // Endings where another path covers every square and only the count rules it out.
    async ends(s) {
      for (let seed = 1; seed <= 150; seed++) {
        const { map, solution } = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const g = T.shapeOf(map);
        for (let left = 5; left <= 10; left++) {
          const pre: number[] = solution.slice(0, -left), tail: number[] = solution.slice(-left);
          const open = new Set(tail), ways: number[][] = [];
          const go = (at: number, path: number[]) => {
            if (path.length === left) { ways.push(path); return; }
            for (const j of g.neighbors(at)) {
              if (!open.has(j) || path.includes(j) || (map[j] === 'H' && path.length < left - 1)) continue;
              go(j, [...path, j]);
            }
          };
          go(pre[pre.length - 1], []);
          const other = ways.filter((w) => w[0] !== tail[0]);
          if (!other.length || ways.length > 8) continue;
          const seq = (w: number[]) => w.map((i) => map[i]).join('');
          console.log(seed, left, 'have', T.picked(map, pre), 'of', T.count(map, '*'), 'go', seq(tail), 'not', other.map(seq).join(' '));
          break;
        }
      }
    },
  },
});
