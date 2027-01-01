import { video, type Take, drag } from 'kit';
import * as C from 'repo/games/who-found-biscuit/case';
import * as W from 'repo/games/who-found-biscuit/words';

/** Places every witness but `left`, shows only statement `clue`, then drags those two into place. */
function park(seed: number, left: number[], clue: number): Take {
  let st: any;
  return {
    open: {
      seed, settings: { level: 'easy' }, w: 420, h: 900, room: 500, dpr: 2.6, speed: 'normal',
      css: `.b-said li:not(:nth-child(${clue + 1})), .b-title { display: none } .b-main ~ * { visibility: hidden }`,
    },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      const fills = st.solution.flatMap((v: number, i: number) => (left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.around(['.b-left', `.b-said li:nth-child(${clue + 1})`], 8); },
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
  hook: 'The witness nearest Biscuit found him',
  caption: 'Use what the witnesses say to place them around the park. Whoever was nearest found the lost dog.',
  takes: { a: park(7, [2, 1], 2), b: park(6, [2, 0], 2) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Did Rosa or Nell find the dog?', cap: 'Rosa, one path away at the swings' },
    { take: 'b', from: 0, to: 'end', head: 'Where was Kofi standing?', say: 'On the lawn or at the bandstand?', cap: 'On the lawn, so Ben was nearest Biscuit' },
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
