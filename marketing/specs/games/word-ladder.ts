import { video, type Cap } from 'kit';

const LADDER = ['fish', 'fist', 'mist', 'mint', 'mind', 'bind', 'bird'];
const LEN = 4.6;

async function swap(c: Cap, k: number, wait = 0.5, after = 0.9) {
  const a = LADDER[k - 1], b = LADDER[k];
  const i = [...a].findIndex((l, j) => l !== b[j]);
  await c.click(c.loc('.w-now').nth(i));
  await c.rec(wait);
  await c.click(`.z-key[aria-label="${b[i].toUpperCase()}"]`);
  if (!(await c.until(async () => (await c.state()).steps.length === k, 3000))) throw new Error(`${b} not played`);
  await c.rec(after);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'Turn FISH into BIRD in six steps',
  caption: 'Lewis Carroll, who wrote Alice in Wonderland, came up with word ladders in 1877.',
  takes: {
    main: {
      open: { content: LADDER.join(' '), daily: true, w: 400, h: 720, dpr: 2.4, speed: 'normal', css: '.ladder.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-controls,.z-sheet-head>span:first-child{display:none!important}' },
      async setup(c) {
        await c.skip(500);
        const b = await c.between('.z-sheet-head', '.z-keys', 12, true);
        c.setClip({ ...b, height: b.height + 110 });
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        await swap(c, 1);
        await swap(c, 2);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        await swap(c, 3);
        await swap(c, 4);
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await swap(c, 5, 0.6, 1.3);
        await c.click('.w-goal .z-cell');
        if (!(await c.until(() => c.over(), 3000))) throw new Error('not solved');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Change one letter at a time' },
    { from: 's1', to: 's2', cap: 'MIST becomes MINT, then MIND' },
    { from: 's2', to: 'end', cap: 'BIND is one letter away from BIRD' },
  ],
});
