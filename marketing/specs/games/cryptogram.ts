import { video } from 'kit';
import { encode, numberOf } from 'repo/games/cryptogram/cipher';

const text = 'popcorn is the only food that applauds itself.';
const content = `3|${text}`;
const { puzzle, solution } = encode(content);
const PRE = 'incry';
const PARTS = ['hes', 'of', 'ldu'];
const PACE = [[0.4, 0.9], [0.9, 1.1], [0.3, 0.6]];
const LEN = 4.6;
const codeOf = (l: string) => puzzle.code[text.indexOf(l)].toUpperCase();

export default video({
  hook: 'Crack the code to read this sentence',
  caption: 'Each letter has been swapped for another, and no letter ever stands for itself.',
  takes: {
    main: {
      open: { content, daily: true, replay: [{ seat: 0, move: ['fill', [...PRE].map((l) => [solution.indexOf(numberOf(l)), numberOf(l)])] }], w: 400, h: 640, dpr: 2.4, speed: 'normal', css: '.cryptogram.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-sheet-head,.z-controls{display:none!important}.k-text[data-done]{min-height:var(--k-h,380px)!important;align-content:center}' },
      async setup(c) {
        await c.skip(500);
        const b = await c.between('.k-stage', '.z-keys', 12, true);
        c.setClip(b);
        await c.loc('.k-text').evaluate((e: any, h: number) => e.style.setProperty('--k-h', `${h}px`), b.height - 40);
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, letters] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          for (const l of letters) {
            await c.click(`[data-at="${text.indexOf(l)}"]`);
            await c.rec(PACE[k][0]);
            await c.click(`.z-key[aria-label="${l.toUpperCase()}"]`);
            c.cue('place', 0.6);
            await c.rec(PACE[k][1]);
          }
          if (k === 2 && !(await c.until(() => c.over(), 3000))) throw new Error('not solved');
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: `Coded ${codeOf('h')} and ${codeOf('e')} stand for H and E` },
    { from: 's1', to: 's2', cap: `Guess one ${codeOf('o')} and all five become O` },
    { from: 's2', to: 'end', cap: 'The last three letters finish it' },
  ],
});
