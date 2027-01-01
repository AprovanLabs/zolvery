import { video, type Take } from 'kit';
import { MINE, spell } from 'repo/games/clear-the-mines/field';

// S opening, * flagged mine, M hidden mine, o hidden safe square.
function field(rows: string[], taps: [string, number, number][]): Take {
  const n = rows.length, at = (r: number, k: number) => r * n + k, all = rows.join('');
  const where = (ch: string) => [...all].flatMap((x, i) => (ch.includes(x) ? [i] : []));
  const content = spell({ cols: n, rows: n, start: where('S')[0], mines: where('*M') });
  return {
    open: { daily: true, content, w: 460, h: 700, dpr: 2.4, speed: 'normal', css: '.mines{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, hide = where('o');
      const dig = st.counts.flatMap((v: number, i: number) => (v !== MINE && st.seen[i] < 0 && !hide.includes(i) ? [i] : []));
      return { replay: [{ seat: 0, move: ['dig', dig] }, { seat: 0, move: ['flag', where('*').map((i) => [i, 1])] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const [how, r, k] of taps) {
        const cell = c.loc(`[data-cell="${at(r, k)}"]`);
        if (how === 'flag') {
          const p = await c.mid(cell);
          c.tap(p.x, p.y);
          await c.page.mouse.click(p.x, p.y, { button: 'right' });
          await c.page.mouse.move(1, 1);
          await c.settle();
          c.cue('place', 0.7);
        } else {
          await c.click(cell);
          c.cue('pop', 0.7);
        }
        await c.rec(0.8);
      }
      await c.rec(3.2 - 0.8 * taps.length);
      if (!(await c.over())) throw new Error('the field is not clear');
    },
  };
}

export default video({
  hook: 'Numbers count the mines touching them',
  caption: 'Uncover every safe square in a minefield. Each field can be cleared by logic alone, so you never have to guess.',
  takes: {
    a: field([
      '.......',
      '.*...*.',
      '.......',
      '..oM...',
      '*......',
      '...*...',
      '......S',
    ], [['dig', 3, 2]]),
    b: field([
      'S......',
      '.......',
      '.*...*.',
      '.......',
      '...o*..',
      '...M...',
      '.*.....',
    ], [['flag', 5, 3], ['dig', 4, 3]]),
  },
  parts: [
    { take: 'a', say: 'Which square is safe?', cap: 'The 1 on the left already has its flag' },
    { take: 'b', head: 'One of these two squares hides a mine', say: 'Top square or bottom square?', cap: 'The 1 above has a flag, so pick bottom' },
  ],
});
