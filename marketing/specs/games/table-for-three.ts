import { video, type Cap } from 'kit';

const content = 'gold: gold nugget, gold rush, gold chain; ball: cotton ball, crystal ball, pinball; rain: rain jacket, rain check, rainbow';
const guests = ['check', 'crystal', 'nugget', 'bow', 'chain', 'cotton', 'jacket', 'rush', 'pin'];
const LEN = 4.8;

const guest = (c: Cap, w: string) => c.loc('.s-guest').filter({ hasText: new RegExp(`^${w}$`, 'i') }).first();
const seated = (w: string) => `.s-seat[aria-label="${w.toUpperCase()}, seated"]`;
async function tap(c: Cap, t: any, after: number) { await c.click(t); await c.rec(after); }
async function submit(c: Cap, n: number) {
  await c.key('Enter');
  if (!(await c.until(async () => (await c.state()).tries === n, 3000))) throw new Error('seats not checked');
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'Seat each word next to the one it pairs with',
  caption: 'GOLD CHAIN and RAIN CHECK belong at different tables. Each miss tells you how many words are misplaced.',
  takes: {
    main: {
      open: { content, patch: { guests, level: 'easy' }, w: 420, h: 700, dpr: 2.4, speed: 'normal', css: '.seating.z-board{padding:12px!important;gap:12px!important;min-height:0!important;height:auto!important;justify-content:flex-start!important}.s-head,.z-toolbar{display:none!important}.z-controls{min-height:0!important}.z-status:not([data-tone]){visibility:hidden!important}' },
      async setup(c) {
        await c.skip(500);
        for (const w of ['nugget']) { await c.click(guest(c, w)); await c.skip(300); }
        await c.around(['.s-tables', '.z-controls'], 12, 0, true);
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        for (const w of ['rush', 'check', 'cotton', 'crystal']) await tap(c, guest(c, w), 1.05);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        for (const w of ['pin', 'jacket', 'chain', 'bow']) await tap(c, guest(c, w), 0.6);
        await submit(c, 1);
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await tap(c, seated('check'), 0.4);
        await tap(c, seated('chain'), 0.4);
        await tap(c, guest(c, 'check'), 0.4);
        await tap(c, guest(c, 'chain'), 0.4);
        await submit(c, 2);
        if (!(await c.over())) throw new Error('not solved');
        const left = LEN - (c.n - c.marks.s2) / 30;
        await c.rec(Math.max(left, 1.4));
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'COTTON sits with BALL' },
    { from: 's1', to: 's2', cap: 'Two words are at the wrong table' },
    { from: 's2', to: 'end', cap: 'Swap CHAIN and CHECK to fix it' },
  ],
});
