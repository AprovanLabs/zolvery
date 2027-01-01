import { video, type Take, drag } from 'kit';
import * as C from 'repo/games/who-found-biscuit/case';
import * as W from 'repo/games/who-found-biscuit/words';

/** Places every witness but `left`, then drags those two into place. The headline carries the statement. */
function park(seed: number, left: number[]): Take {
  let st: any;
  return {
    open: {
      seed, settings: { level: 'easy' }, w: 360, h: 900, room: 500, dpr: 3, speed: 'normal',
      // Head counts read like distances here. The dashed gaps already show the open spots.
      css: `.b-said, .b-title, .b-found, .b-count, .b-bench { display: none } .b-main ~ * { visibility: hidden }
        ${[0, 1, 2, 3].filter((i) => !left.includes(i)).map((i) => `.b-wait[data-place="${20 + i}"]`).join(',')} { visibility: hidden }`,
    },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      const fills = st.solution.flatMap((v: number, i: number) => (left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.around(['.b-left'], 8); },
    async play(c) {
      await c.rec(0.2);
      for (const i of left) {
        const from = await c.mid(c.loc(`[data-who="${i}"]`));
        const to = await c.mid(c.loc(`[data-place="${st.solution[i] - 1}"]`));
        await drag(c, [from, to], 0.7, { hold: 0.1, end: 0.1 });
        await c.rec(0.35);
      }
      await c.recUntil(c.over, 1);
      await c.rec(1.5);
    },
  };
}

export default video({
  hook: 'Hana stood two paths away from Biscuit',
  caption: 'Use what the witnesses say to place them around the park. Whoever was nearest found the lost dog.',
  takes: { a: park(21, [1, 3]), b: park(140, [3, 0]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Rosa in the woods or on the lawn?', cap: 'The woods, leaving Hana two paths away' },
    { take: 'b', from: 0, to: 'end', head: 'Wren stood closer to Biscuit than Kofi did', say: 'Wren in the woods or by the tower?', cap: 'The woods, a path nearer than Kofi' },
  ],
  find: {
    // The finder and one other witness, told apart by a single short statement.
    async last(s) {
      const plain = ['fromDog', 'next', 'beside', 'closer', 'farther', 'with', 'north', 'south', 'alone', 'company', 'twoAway'];
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const at: number[] = st.solution.map((v: number) => v - 1);
        const f = C.finder(st, at);
        at.forEach((x, o) => {
          if (o === f) return;
          const swapped = at.slice();
          [swapped[f], swapped[o]] = [x, at[f]];
          st.said.forEach((t: C.Statement, k: number) => {
            if (!plain.includes(t.says) || C.fits(st, t, swapped)) return;
            console.log(seed, `[${f}, ${o}], ${k}`, W.spoken(st, k), '=>', W.nameOf(st, f), 'at', W.placeName(st, at[f]), '/', W.nameOf(st, o), 'at', W.placeName(st, x));
          });
        });
      }
    },
  },
});
