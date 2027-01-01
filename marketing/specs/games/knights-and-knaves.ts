import { video, type Take } from 'kit';
import { answers, bit, KNIGHT, read } from 'repo/games/knights-and-knaves/claims';

/** Marks one person beforehand, then marks the rest in the order given. */
function court(seed: number, content: string, known: number[], order: number[]): Take {
  let st: any;
  return {
    open: { seed, daily: true, content, w: 320, h: 600, dpr: 3.2, speed: 'normal', css: '.court{justify-content:flex-start!important}' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['mark', known.map((i) => [i, st.solution[i]])] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.k-list', 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const i of order) {
        await c.click(c.btn(`${st.names[i]} is a ${st.solution[i] === KNIGHT ? 'knight' : 'knave'}`));
        c.cue('place', 0.6);
        await c.rec(0.8);
      }
      // Handing in swaps the buttons for badges and shrinks the list, so hold here.
      c.cue('good', 0.7);
      await c.rec(3.2 - 0.8 * order.length);
      if ((await c.state()).cells.join() !== st.solution.join()) throw new Error('a mark missed');
    },
  };
}

export default video({
  hook: 'Knights tell the truth, knaves lie',
  caption: 'Read what each person says and work out who always tells the truth. Everyone gets the same puzzle each day.',
  takes: {
    // Lena: all of us are knights. Quinn: Lena is a knave. Tess: Quinn is a knight.
    a: court(1, 'a,v0,k1', [2], [1, 0]),
    // Bram: Lena is a knave. Lena: Milo is a knight. Milo: all of us are knights.
    b: court(3, 'v1,k2,a', [0], [1, 2]),
  },
  parts: [
    { take: 'a', say: 'What are Lena and Quinn?', cap: 'Quinn is a knight, so Lena lied' },
    { take: 'b', head: 'Bram is telling the truth', say: 'What are Lena and Milo?', cap: 'Both are knaves, so both are lying' },
  ],
  find: {
    // `pnpm marketing tool find knights-and-knaves solve a,v0,k1 1` shows the answers and the names a seed gives.
    async solve(s, content, seed = '1') {
      console.log(answers(read(content)).map((m) => read(content).map((_, i) => (bit(m, i) ? 'knight' : 'knave')).join(' ')));
      console.log((await s.start({ seed: Number(seed), daily: true, content })).state.names.join(' '));
    },
  },
});
