import { video, type Cap } from 'kit';
import { encode } from 'repo/games/codeword/code';

// PLANE, PEAK, EVENT, APPLE, POWER, TREE, WATER, RAISE. Capitals are given.
const content = 'pLaNe../e...v../appLe../k.o.N.T/..waTeR/..e...e/..Raise';
const { puzzle } = encode(content);
const flat = content.replaceAll('/', '').toLowerCase();
const LEN = 4.8;

const at = (l: string, near = 0) => flat.indexOf(l, near);
const cell = (i: number) => `[data-cell="${i}"]`;
const key = (l: string) => `.z-key[aria-label="${l.toUpperCase()}"]`;
async function pick(c: Cap, i: number) {
  if (!(await c.loc(`${cell(i)}[data-cursor]`).count())) await c.click(cell(i));
  else { const p = await c.mid(cell(i)); c.tap(p.x, p.y); }
}
async function put(c: Cap, i: number, wait = 0.35, after = 0.6) {
  await pick(c, i);
  await c.rec(wait);
  await c.click(key(flat[i]));
  c.cue('place', 0.6);
  await c.rec(after);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'A crossword where numbers hide the letters',
  caption: 'No clues here. A few letters are filled in, and every number in the grid stands for one letter.',
  takes: {
    main: {
      open: { content, daily: true, w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.codeword.z-board{padding:10px!important;justify-content:flex-start!important}.z-sheet-head,.z-controls{display:none!important}' },
      async setup(c) {
        await c.skip(500);
        await c.around(['.z-cells', '.z-keys'], 10);
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        await put(c, at('p'), 0.4, 0.6);
        await put(c, at('a'), 0.4, 0.6);
        await put(c, at('k'), 0.4, 0.5);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        await put(c, at('o'), 0.4, 0.6);
        await put(c, at('w'), 0.4, 0.5);
        await pick(c, at('e', 28));
        await c.rec(1.0);
        await c.click(key('e'));
        c.cue('bonus', 0.7);
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await put(c, at('v'), 0.35, 0.5);
        await put(c, at('i'), 0.35, 0.5);
        await put(c, at('s'), 0.35, 0.3);
        if (!(await c.until(() => c.over(), 3000))) throw new Error('not solved');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: `Guess that ${puzzle.code[0]} stands for P` },
    { from: 's1', to: 's2', cap: 'One E fills all seven squares at once' },
    { from: 's2', to: 'end', cap: 'RAISE finishes the grid' },
  ],
});
