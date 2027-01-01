import { video, drag, type Take } from 'kit';
import { between, options, spotsOf, squaresOf } from 'repo/games/garden-plots/plots';

/** Plants every plot but two that share one open patch, then drags those out. */
function field(seed: number, left: number[]): Take {
  let plots: [number, number][] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 480, h: 700, dpr: 2.4, speed: 'normal', css: '.garden{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const sol: number[] = (await s.start(o)).state.solution;
      plots = left.map((v) => [sol.indexOf(v), sol.lastIndexOf(v)]);
      return { replay: [{ seat: 0, move: ['fill', sol.flatMap((v, i) => (left.includes(v) ? [] : [[i, v]]))] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const [a, b] of plots) {
        const [p, q] = [await c.mid(c.loc(`[data-cell="${a}"]`)), await c.mid(c.loc(`[data-cell="${b}"]`))];
        await drag(c, [p, q], 0.6, { hold: 0.1, end: 0.15 });
        await c.rec(0.25);
      }
      await c.rec(1.1);
      if (!(await c.over())) throw new Error('the field is not full');
    },
  };
}

export default video({
  hook: 'Each number is the size of its plot',
  caption: 'Split a field into rectangular garden plots, with one number in each plot telling you its size.',
  takes: { a: field(7, [5, 3]), b: field(3, [7, 6]) },
  parts: [
    { take: 'a', say: 'How do you split this patch?', cap: 'The 9 takes a square, the 6 stands up' },
    { take: 'b', head: 'A 4 can be a square or a strip', say: 'Which shape fits here?', cap: 'A strip of four leaves room for the 8' },
  ],
  find: {
    // Two neighboring plots where one could take several shapes and the other only one.
    async patches(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, n = st.size, sol: number[] = st.solution, sp = spotsOf(st);
        const sq = (v: number) => sol.flatMap((x, i) => (x === v ? [i] : []));
        const shape = (p: any) => `${p.rows}x${p.cols}`;
        for (let a = 1; a <= sp.length; a++) for (let b = 1; b <= sp.length; b++) {
          if (a === b) continue;
          const A = sq(a), B = sq(b), U = [...A, ...B];
          const fits = (v: number) => options(st, sp[v - 1]).filter((p) => squaresOf(n, p).every((i) => U.includes(i)));
          const oa = fits(a);
          if (oa.length >= 2 && oa.length <= 3 && fits(b).length === 1 && new Set(oa.map(shape)).size > 1)
            console.log(seed, a, b, `${A.length}=${shape(between(n, A[0], A.at(-1)!))}`, `${B.length}=${shape(between(n, B[0], B.at(-1)!))}`);
        }
      }
    },
  },
});
