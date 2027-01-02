import { video, type Take, drag } from 'kit';
import * as S from 'repo/games/who-lives-where/street';
import * as W from 'repo/games/who-lives-where/words';

/** Moves everyone in but the two in `left`, shows only clue `clue`, then drags those two home. */
function street(seed: number, left: number[], clue: number): Take {
  let st: any;
  return {
    open: {
      seed, settings: { level: 'easy' }, w: 340, h: 800, room: 500, dpr: 3.2, speed: 'normal',
      css: `.w-clues li:not(:nth-child(${clue + 1})) { display: none }`,
    },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      const fills = st.solution.flatMap((v: number, i: number) => (left.includes(v - 1) ? [] : [[i, v]]));
      // Hide the row of the tray that starts empty, and keep the tray's room once everyone is home.
      const row = S.rowOf(st.n, left[0]);
      const hide = Array.from({ length: st.n }, (_, k) => `.w-wait[data-place="${(3 - row) * st.n + k}"]`).join(',');
      return { css: `${o.css} ${hide} { display: none }`, replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(500);
      await c.fev(() => { const p = document.querySelector<HTMLElement>('.w-play')!; p.style.minHeight = p.getBoundingClientRect().height + 'px'; p.style.alignContent = 'start'; });
      await c.around(['.w-main'], 8);
    },
    async play(c) {
      await c.rec(0.2);
      for (const i of left) {
        const from = await c.mid(c.loc(`.w-tray [data-grab="${i}"]`));
        const to = await c.mid(c.loc(`.w-street [data-cell="${st.solution.indexOf(i + 1)}"]`));
        await drag(c, [from, to], 0.65, { hold: 0.1, end: 0.1 });
        await c.rec(0.35);
      }
      await c.recUntil(c.over, 1);
      await c.rec(1.5);
    },
  };
}

export default video({
  hook: "The dog doesn't live next door to the parrot",
  caption: 'Follow the clues to work out who lives in each home along the street, and who lives with them.',
  takes: { a: street(45, [5, 4], 3), b: street(66, [4, 5], 2) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which pet lives with Yara?', cap: 'The cat, as the dog stays clear of Wes' },
    { take: 'b', from: 0, to: 'end', head: 'Lena lives somewhere between the cat and Kit', say: 'Who has the dog, Lena or Gwen?', cap: 'Lena, so the cat can go past her to Gwen' },
  ],
  find: {
    // Two of a kind told apart by one short clue.
    async last(s, theme = '') {
      for (let seed = 1; seed <= 150; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        if (theme && st.theme !== theme) continue;
        const at = S.homesOf(st.solution);
        st.clues.forEach((c: S.Clue, k: number) => {
          if (!['beside', 'apart', 'gap', 'with', 'between'].includes(c.kind)) return;
          const text = W.sentence(st, k);
          if (text.length > 46) return;
          for (const a of c.of) for (let b = 0; b < 2 * st.n; b++) {
            if (c.of.includes(b) || S.rowOf(st.n, a) !== S.rowOf(st.n, b)) continue;
            const sw = at.slice();
            [sw[a], sw[b]] = [at[b], at[a]];
            if (S.fits(st.n, c, sw)) continue;
            console.log(seed, st.theme, `[${a}, ${b}], ${k}`, text, '=>', st.cast[a], at[a], st.cast[b], at[b], 'of', st.n);
            break;
          }
        });
      }
    },
  },
});
