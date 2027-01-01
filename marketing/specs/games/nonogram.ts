import { video, type Take, drag } from 'kit';
import * as P from 'repo/games/nonogram/picture';
import bank from 'repo/games/nonogram/puzzles.txt';

const pictures = () => bank.split('\n').filter(Boolean).map((l) => P.unpack(l.trim()));
const named = (title: string) => pictures().find((p) => p.startsWith(title + '|'))!;

/** Shades the whole picture except the rows in `rows`, then drags across each run left in them. */
function picture(title: string, rows: number[]): Take {
  let st: any, runs: number[][] = [];
  return {
    // The crosses the game adds in the open rows would give the answer away.
    open: { daily: true, css: rows.flatMap((r) => P.linesOf(8)[r]).map((i) => `[data-cell="${i}"]::after`).join() + '{display:none}', content: named(title), w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      const n = st.size, lines = P.linesOf(n);
      const open = new Set(rows.flatMap((r) => lines[r]));
      runs = rows.flatMap((r) => {
        const out: number[][] = [];
        lines[r].forEach((i, k) => { if (st.solution[i]) { if (k && st.solution[i - 1]) out[out.length - 1].push(i); else out.push([i]); } });
        return out;
      });
      const fills = st.solution.flatMap((v: number, i: number) => (v && !open.has(i) ? [[i, v]] : []));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-clues', 10); },
    async play(c) {
      const at = (i: number) => c.loc(`[data-cell="${i}"]`);
      await c.rec(0.25);
      for (const r of runs) {
        if (r.length > 1) await drag(c, await Promise.all(r.map((i) => c.mid(at(i)))), 0.1 * r.length + 0.2);
        else await c.click(at(r[0]));
        await c.rec(rows.length > 1 ? 0.15 : 0.35);
      }
      await c.recUntil(c.over, 1);
      await c.rec(rows.length > 1 ? 1.3 : 1.8);
    },
  };
}

export default video({
  hook: 'Each number is a run of shaded squares',
  caption: 'Each number beside a row is a run of shaded squares. Fill them all in to reveal a picture.',
  takes: { a: picture('Toadstool', [3]), b: picture('Cat face', [3]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where do 3 and 4 fit in this row?', cap: '3 + a gap + 4 fills all eight squares' },
    { take: 'b', from: 0, to: 'end', head: 'Leave at least one gap between runs', say: 'How does 1 4 1 fit across eight?', cap: 'Six squares and two gaps make eight' },
  ],
  find: {
    // Small pictures with a row whose numbers alone settle every square.
    rows() {
      for (const t of pictures()) {
        const p = P.read(t);
        if (p.size > 8) continue;
        const full = p.rows.flatMap((r, i) => (r.length && P.settle(r, Array(p.size).fill(0))!.every(Boolean) ? [`${i}:${r.join(' ')}`] : []));
        console.log(p.title.padEnd(16), full.join('  '));
      }
    },
    show(_, title) {
      const t = named(title), p = P.read(t);
      console.log(t.split('|')[1].split('/').map((r, i) => p.rows[i].join(' ').padStart(8) + ' ' + r).join('\n'));
    },
  },
});
