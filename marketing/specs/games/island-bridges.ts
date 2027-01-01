import { video, drag, type Take } from 'kit';
import { chart } from 'repo/games/island-bridges/islands';

/** Builds every bridge but those listed as [from cell, to cell], then drags those in. */
function sea(rows: string[], left: [number, number][]): Take {
  let todo: [number, number, number][] = [];
  return {
    open: { daily: true, content: rows.join(''), w: 480, h: 700, dpr: 2.4, speed: 'normal', css: '.isles{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, ch = chart(st), sol: number[] = st.solution;
      const span = ([a, b]: [number, number]) => ch.spans.findIndex((p) => [st.at[p.a], st.at[p.b]].sort().join() === [a, b].sort().join());
      const skip = left.map(span);
      todo = left.map(([a, b], k) => [a, b, sol[skip[k]]]);
      return { replay: [{ seat: 0, move: ['fill', sol.flatMap((v, e) => (v && !skip.includes(e) ? [[e, v]] : []))] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.i-sea', 10);
    },
    async play(c) {
      const mid = (i: number) => c.mid(c.loc(`[data-cell="${i}"]`));
      await c.rec(0.2);
      let used = 0.2;
      for (const [a, b, n] of todo) {
        const p = await mid(a), q = await mid(b);
        await drag(c, [p, q], 0.4, { hold: 0.1, end: 0.05 });
        c.cue('place', 0.7);
        await c.rec(0.25);
        used += 0.8;
        if (n === 2) {
          const x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
          c.tap(x, y);
          await c.page.mouse.click(x, y);
          await c.page.mouse.move(1, 1);
          await c.settle();
          c.cue('place', 0.7);
          await c.rec(0.3);
          used += 0.3;
        }
      }
      await c.rec(Math.max(0.9, 3.4 - used));
      if (!(await c.over())) throw new Error('the islands are not joined');
    },
  };
}

export default video({
  hook: 'Link every island with bridges',
  caption: 'Each island shows how many bridges it needs. Link them all into one network without crossing any bridges.',
  takes: {
    a: sea(['4..3..3', '.......', '.......', '4..1..4', '.......', '.......', '1..2..4'], [[24, 21], [3, 6]]),
    b: sea(['3..4..2', '.......', '.......', '1.....2', '.......', '.......', '1..3..2'], [[3, 45], [21, 0], [27, 48]]),
  },
  parts: [
    { take: 'a', say: 'Where does the middle 1 link?', cap: 'Left, so the top two can link up' },
    { take: 'b', head: 'Bridges are never allowed to cross', say: 'Across the middle or down it?', cap: 'Down the middle joins every island' },
  ],
});
