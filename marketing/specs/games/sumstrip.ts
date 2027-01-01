import { video, type Take, drag } from 'kit';
import * as S from 'repo/games/sumstrip/strips';

/** Keeps the strip of every row but those in `left`, then drags those. */
function strips(seed: number, left: number[]): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 480, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      const fills = st.rows.flatMap((_: number, r: number) => (left.includes(r) ? [] : [[r * st.size, st.solution[r * st.size]]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-clues', 10); },
    async play(c) {
      await c.rec(0.25);
      for (const r of left) {
        const { from, to } = S.span(st.size, st.solution[r * st.size]);
        const pts = [];
        for (let k = from; k <= to; k++) pts.push(await c.mid(c.loc(`[data-cell="${r * st.size + k}"]`)));
        await drag(c, pts, 0.7, { hold: 0.1, end: 0.1 });
        await c.rec(0.5);
      }
      await c.recUntil(c.over, 1);
      await c.rec(left.length > 1 ? 1.0 : 1.8);
    },
  };
}

export default video({
  hook: "Keep neighbors that add up to the row's total",
  caption: 'Keep one unbroken strip of numbers in each row so the totals across and down all add up.',
  takes: { a: strips(2, [0]), b: strips(46, [0]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which strip makes 13?', cap: '3 + 5 + 5, the only strip that makes 13' },
    { take: 'b', from: 0, to: 'end', head: 'Each column has to match its total too', say: 'Keep 1 + 6 or 2 + 5?', cap: '2 + 5, since the last column needs 5' },
  ],
  find: {
    // Rows whose strip has two or three numbers, with how many strips reach the row's total.
    async rows(s) {
      for (let seed = 1; seed <= 30; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const all = S.options(st);
        all.forEach((list, r) => {
          const { from, to } = S.span(st.size, st.solution[r * st.size]);
          const len = to - from + 1;
          if (len < 2 || len > 3) return;
          console.log(seed, 'row', r, 'of', st.size, 'opts', list.length, st.nums.slice(r * st.size + from, r * st.size + to + 1).join('+'), '=', st.rows[r]);
        });
      }
    },
  },
});
