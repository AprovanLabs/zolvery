import { video, type Cap } from 'kit';

// Solution: CHIP REDO IRON BOLD across, CRIB HERO IDOL POND down. NEON is a decoy.
const content = 'atom bold chip cone crab crib hero idol@c3 iron neon pond redo@r2';
const LEN = 4.6;
const tab = (l: number) => `.e-tab[aria-label^="${l < 4 ? 'Row' : 'Column'} ${(l % 4) + 1},"]`;
const word = (c: Cap, w: string) => c.loc('.e-bank button').filter({ hasText: new RegExp(`^${w}$`, 'i') }).first();
const count = async (c: Cap) => (await c.state()).cells.filter(Boolean).length;
async function put(c: Cap, w: string, l: number, wait = 0.5, after = 0.8) {
  const n = await count(c);
  await c.click(word(c, w));
  await c.rec(wait);
  await c.click(tab(l));
  if (!(await c.until(async () => (await count(c)) > n, 3000))) throw new Error(`${w} not placed`);
  await c.rec(after);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'Fit eight words into a four by four square',
  caption: 'Every row and column has to spell a different word, and some words in the list are decoys.',
  takes: {
    main: {
      open: { content, daily: true, w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.eightfold.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-controls,.z-sheet-head>span:first-child{display:none!important}' },
      async setup(c) {
        await c.skip(500);
        c.setClip(await c.between('.z-sheet-head', '.e-play', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        await put(c, 'chip', 0);
        await put(c, 'pond', 7);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        await put(c, 'neon', 2, 0.5, 1.6);
        await c.click(word(c, 'neon'));
        if (!(await c.until(async () => (await count(c)) === 4, 3000))) throw new Error('neon not lifted');
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await put(c, 'iron', 2, 0.4, 0.6);
        await put(c, 'bold', 3, 0.4, 0.3);
        if (!(await c.until(() => c.over(), 3000))) throw new Error('not solved');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'CHIP and POND share the P' },
    { from: 's1', to: 's2', cap: "NEON fits here, but it's a decoy" },
    { from: 's2', to: 'end', cap: 'BOLD completes all eight words' },
  ],
});
