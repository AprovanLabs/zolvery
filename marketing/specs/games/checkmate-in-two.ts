import { video, type Cap } from 'kit';
import { readFileSync } from 'node:fs';
import { chessPosition } from 'zolvery';
import { endsOf } from 'repo/games/checkmate-in-two/rules';
import { press } from './shared/paced';

// From the game's own bank. The queen's check looks right and fails; giving up a rook works.
const PUZZLE = '2r2r2/5Qpk/4p3/2p1P3/5Rp1/2p1PR2/2q3PP/6K1 w - - g8f8';
const [WRONG, FIRST, MATE] = ['f7h5', 'f3h3', 'f4h4'];

async function play(c: Cap, m: string, mark: string, think = 0.6) {
  const [from, to] = endsOf(m);
  await press(c, from, think);
  c.mark(mark);
  await press(c, to);
}
/** Records until `sec` seconds into the take. */
const until = (c: Cap, sec: number) => c.rec(Math.max(0.1, sec - c.n / 30));

export default video({
  hook: 'Only one first move leads to checkmate',
  caption: 'Each puzzle has one move that forces checkmate on your next turn, and you get three tries to find it.',
  takes: {
    a: {
      open: { content: PUZZLE, daily: true, speed: 'relaxed', w: 460, h: 700, dpr: 2.4, css: '.z-toolbar{display:none!important}.z-status:not([data-tone]){visibility:hidden!important}' },
      crop: ['.cm-head', '.z-chess', '.z-controls .z-status'],
      pad: 12,
      async setup(c) { await c.skip(800, 100); },
      async play(c) {
        await c.rec(0.4);
        await play(c, WRONG, 'wrong', 0.7);
        await until(c, 4.6);
        c.mark('two');
        await c.rec(0.4);
        await play(c, FIRST, 'first', 0.8);
        await until(c, 9.2);
        c.mark('three');
        await c.rec(0.8);
        await play(c, MATE, 'mate', 1.1);
        await until(c, 13.2);
      },
    },
  },
  parts: [
    { take: 'a', from: 0, to: 'two', cap: 'A wrong check costs you a try' },
    { take: 'a', from: 'two', to: 'three', cap: 'Give up a rook to pull their pawn away' },
    { take: 'a', from: 'three', to: 'end', cap: 'Your other rook delivers checkmate' },
  ],
  find: {
    async list(_s, want = 'sac-rook') {
      const rows = readFileSync('games/checkmate-in-two/puzzles.txt', 'utf8').trim().split('\n');
      rows.forEach((row, i) => {
        if (!row.includes('=')) return;
        const [text, sol] = row.split('='), line = sol.trim().split(' ');
        const pos = chessPosition(text.split(' ').slice(0, 4).join(' '));
        if (pos.side !== 0 || pos.inCheck()) return;
        let n = 0; for (let k = 0; k < 64; k++) if (pos.piece(k)) n++;
        const a = pos.move(line[0])!;
        const checks = pos.moves().filter((m) => pos.notation(m).includes('+')).map((m) => pos.notation(m));
        const sa = pos.notation(a); pos.play(a);
        const b = pos.move(line[1])!, sb = pos.notation(b), replies = pos.moves().length; pos.play(b);
        const c = pos.move(line[2])!, sc = pos.notation(c);
        const sac = b.takes && b.to === a.to && !a.takes;
        const kind = a.promote ? 'promo' : a.castle ? 'castle' : sac ? 'sac-' + a.kind : !sa.includes('+') ? 'quiet' : 'check';
        if (want && kind !== want) return;
        if (n < 8 || n > 18) return;
        console.log(i, kind, n, `${sa} ${sb} ${sc}`, `r${replies}`, `checks:${checks.join(',')}`, row);
      });
    },
  },
});
