import { video, drag, type Take } from 'kit';
import { kind, toward } from 'repo/games/dominosa/dominoes';

/** Leaves a square of four halves that could pair either way, then lays the right pair. */
function table(seed: number, a: number): Take {
  let pairs: [number, number][] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 500, h: 720, dpr: 2.4, speed: 'normal', css: '.z-board{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, sol: number[] = st.solution;
      const left = [a, a + 1, a + st.cols, a + st.cols + 1];
      const firsts = sol.flatMap((d, i) => (d === 2 || d === 3 ? [i] : []));
      pairs = firsts.filter((i) => left.includes(i)).map((i) => [i, toward(st, i, sol[i])]);
      return { replay: [{ seat: 0, move: ['fill', firsts.filter((i) => !left.includes(i)).map((i) => [i, sol[i]])] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const [i, j] of pairs) {
        const [p, q] = [await c.mid(c.loc(`[data-cell="${i}"]`)), await c.mid(c.loc(`[data-cell="${j}"]`))];
        await drag(c, [p, q], 0.45, { hold: 0.1, end: 0.15 });
        c.cue('place', 0.7);
        await c.rec(0.3);
      }
      await c.rec(1.3);
      if (!(await c.over())) throw new Error('the dominoes are not all laid');
    },
  };
}

export default video({
  hook: 'Every domino hides in here once',
  caption: 'Find where each domino of a full set lies in the grid. There is a fresh grid every day.',
  takes: { a: table(7, 11), b: table(11, 8) },
  parts: [
    { take: 'a', say: 'Across or down?', cap: 'Double three is already laid' },
    { take: 'b', head: 'Two dominoes left to place', say: 'Which way do they lie?', cap: 'Double two is taken, so stand them up' },
  ],
  find: {
    // Squares of four halves where the wrong pairing repeats a domino laid close by.
    async squares(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, sol: number[] = st.solution, n = st.cols;
        const of = (i: number, d: number) => kind(st.top, st.pips[i], st.pips[toward(st, i, d)]);
        const name = (k: number) => `${k % (st.top + 1)}-${Math.floor(k / (st.top + 1))}`;
        for (let a = 0; a < sol.length; a++) {
          const b = toward(st, a, 2), c = toward(st, a, 3);
          if (b < 0 || c < 0) continue;
          const flat = sol[a] === 2 && sol[c] === 2, tall = sol[a] === 3 && sol[b] === 3;
          if (!flat && !tall) continue;
          const H = [of(a, 2), of(c, 2)], V = [of(a, 3), of(b, 3)], good = flat ? H : V, bad = flat ? V : H;
          if (bad.some((k) => good.includes(k)) || bad[0] === bad[1]) continue;
          console.log(seed, a, flat ? 'across' : 'down', good.map(name).join(' '), 'repeats', bad.map((k) => `${name(k)}@${sol.findIndex((d, i) => (d === 2 || d === 3) && of(i, d) === k)}`).join(' '), 'cols', n);
        }
      }
    },
  },
});
