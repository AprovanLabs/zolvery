import { video, drag, type Take, type Cap } from 'kit';
import * as M from 'repo/games/maze-solitaire/maze';

const cell = (c: Cap, i: number) => c.loc('.mz-piles .z-pile').nth(i);

/** Plays a deal from the game's own set up to move `at`, then drags the next three cards into place. */
function deal(content: string, at: number, tail = 0.7): Take {
  let way: number[];
  return {
    open: { content, daily: true, w: 460, h: 800, room: 560, dpr: 2.4, speed: 'fast' },
    async prepare(s, o) {
      way = (await s.start(o)).state.solution;
      return { replay: [{ seat: 0, move: ['step', [[0, way.slice(0, at)]]] }] };
    },
    async setup(c) { await c.skip(800, 100); await c.around(['.z-sheet-head', '.mz-table'], 8); },
    async play(c) {
      await c.rec(0.3);
      for (let k = 0; k < 3; k++) {
        const m = way[at + k];
        await drag(c, [await c.mid(cell(c, M.fromOf(m))), await c.mid(cell(c, M.toOf(m)))], 0.65, { hold: 0.15, end: 0.1 });
        c.mark('m' + k);
        await c.recUntil(async () => (await c.state()).steps.length === at + k + 1, 1);
        await c.rec(k < 2 ? 0.35 : tail);
      }
    },
  };
}

export default video({
  hook: 'Move cards into gaps to sort every suit',
  caption: 'A solitaire where every card is face up and every deal can be won. There is a new one each day.',
  takes: {
    a: deal('2H--4S----3D/3H3SAD3C5SAS/5D4H4D5H5CAC/2D2SAH4C2C--', 3),
    b: deal('3HAS4SAH--4C/2S--5S5C2D--/4D5D3CAD3DAC/3S4H5H--2C2H', 6),
    c: deal('3CAC4H5H--4D/4CAH3HADAS5D/--4S2C3S5C2H/5S2D2S3D----', 24, 1.5),
  },
  parts: [
    { take: 'a', cap: 'The 4 of hearts goes after the 3' },
    { take: 'b', cap: 'Any ace can follow a 5' },
    { take: 'c', cap: 'Get all four suits in order to win' },
  ],
  find: {
    // Prints the moves of a deal.
    async moves(s, content: string) {
      const st = (await s.start({ content })).state;
      let b = st.cells;
      st.solution.forEach((m: number, i: number) => {
        const to = M.toOf(m), name = (j: number) => (b[j] < 0 ? '--' : M.cardOf(st, b[j]));
        console.log(i, name(M.fromOf(m)), '->', to, `[${name(M.leftOf(b, to))}|${name(M.rightOf(b, to))}]`);
        b = M.apply(b, m);
      });
    },
  },
});
