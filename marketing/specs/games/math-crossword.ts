import { video, drag, type Take } from 'kit';

/** Fills every gap but two, then drags the last tiles in. */
function sums(seed: number, level: string, left: number[]): Take {
  let sol: number[] = [];
  return {
    open: { seed, settings: { level }, w: 440, h: 760, dpr: 2.5, speed: 'normal', css: '.mathcross{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      sol = st.solution;
      const fills = sol.flatMap((v, i) => (!v || st.cells[i] || left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.m-grid', '.m-tray'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const i of left) {
        const from = await c.mid(c.loc(`[data-grab="t${sol[i]}"]`).first());
        await drag(c, [from, await c.mid(c.loc(`[data-gap="${i}"]`))], 0.6, { hold: 0.1, end: 0.1 });
        await c.rec(0.3);
      }
      await c.rec(1.1);
      if (!(await c.over())) throw new Error('the equations are not solved');
    },
  };
}

export default video({
  hook: 'Every equation has to come out true',
  caption: 'Drag number tiles into the gaps until every crossing equation works. A new puzzle comes each day.',
  takes: { a: sums(5, 'easy', [7, 6]), b: sums(136, 'easy', [3, 0]) },
  parts: [
    { take: 'a', say: 'Where do 15 and 29 go?', cap: '7 plus 8 is 15, and 29 minus 15 is 14' },
    { take: 'b', head: 'Now one equation multiplies', say: 'Which tile goes in the crossing?', cap: '2 plus 10 is 12, and 7 times 2 is 14' },
  ],
  find: {
    // Equations with two different gaps, one of them on a crossing.
    async pairs(s, level = 'easy') {
      for (let seed = 1; seed <= 30; seed++) {
        const st = (await s.start({ seed, settings: { level } })).state, sol: number[] = st.solution;
        const say = (q: any) => `${sol[q.at[0]]}${q.op}${sol[q.at[1]]}=${sol[q.at[2]]}`;
        for (const q of st.sums) {
          const g = q.at.filter((i: number) => !st.given[i]);
          const cross = st.sums.filter((z: any) => z !== q && g.some((i: number) => z.at.includes(i)));
          if (g.length === 2 && sol[g[0]] !== sol[g[1]] && cross.length) console.log(seed, g.join(','), say(q), '|', cross.map(say).join(' '));
        }
      }
    },
  },
});
