import { video, type Take } from 'kit';
import * as S from 'repo/games/star-battle/stars';

const starsOf = (st: any): number[] => st.solution.flatMap((v: number, i: number) => (v === S.STAR ? [i] : []));

/** Places every star but those in `left`, then places those. */
function sky(seed: number, left: number[]): Take {
  return {
    // Automatic crosses would give the answer away.
    open: { seed, settings: { level: 'easy' }, auto: false, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      const fills = starsOf(st).filter((i) => !left.includes(i)).map((i) => [i, S.STAR]);
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-cells', 10); },
    async play(c) {
      await c.rec(0.3);
      for (const i of left) {
        // A right click places a star at once.
        const p = await c.mid(c.loc(`[data-cell="${i}"]`));
        c.tap(p.x, p.y);
        await c.page.mouse.click(p.x, p.y, { button: 'right' });
        await c.page.mouse.move(1, 1);
        await c.settle();
        await c.rec(0.9);
      }
      await c.recUntil(c.over, 1);
      await c.rec(1.3);
    },
  };
}

export default video({
  hook: 'Each row, column, and region gets one star',
  caption: 'Give every row, column, and region one star. No two stars may touch, even at a corner.',
  takes: { a: sky(5, [10, 2]), b: sky(9, [14, 11]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where do the last two go?', cap: 'Lower in peach, so blue keeps its space' },
    { take: 'b', from: 0, to: 'end', head: 'Stars may never touch, even at corners', say: 'Where do these last two go?', cap: 'Low in green keeps clear of the top star' },
  ],
  find: {
    // Pairs of last stars whose swapped places fit the regions but touch another star.
    async pairs(s) {
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const n = st.size, all = starsOf(st), R = st.regions;
        for (const a of all) for (const b of all) {
          if (a >= b) continue;
          const ra = Math.floor(a / n), ca = a % n, rb = Math.floor(b / n), cb = b % n;
          if (rb - ra > 3 || Math.abs(ca - cb) > 3) continue;
          const x = ra * n + cb, y = rb * n + ca;
          const same = (R[x] === R[a] && R[y] === R[b]) || (R[x] === R[b] && R[y] === R[a]);
          if (!same || S.clash(st, x, y)) continue;
          const rest = all.filter((i) => i !== a && i !== b);
          const hitX = rest.some((i) => S.clash(st, x, i)), hitY = rest.some((i) => S.clash(st, y, i));
          const area = (i: number) => R.filter((r: number) => r === R[i]).length;
          if (Math.min(area(a), area(b)) > 4 || Math.abs(ca - cb) < 2) continue;
          console.log(seed, `[${a}, ${b}]`, 'areas', area(a), area(b), 'alt', x, y, hitX ? 'X' : '-', hitY ? 'Y' : '-');
        }
      }
    },
  },
});
