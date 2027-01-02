import { video, drag } from 'kit';
import { decode } from 'repo/games/spellfoot/valley';

// RODEO, PIANO, COBRA.
const content = 'pinaraumpccb~~~toekcian~opgamtdroibugedodo A vouBw pklmg agb43 ~8h5525Bh5522ggghhhgfghffggghhfwfwfff';
const route = ['vouBw', 'pklmg', 'agb43'].map(decode);
const LEN = 4.6;

export default video({
  hook: 'Spell words to cross the valley',
  caption: 'Your hiker walks along each word you spell. How few words can you cross in?',
  takes: {
    main: {
      open: { content, daily: true, w: 420, h: 720, dpr: 2.4, speed: 'normal', css: '.spellfoot.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.sf-bar .z-button,.z-controls{display:none!important}' },
      async setup(c) {
        await c.skip(600);
        await c.around(['.sf-bar', '.sf-valley'], 10);
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, p] of route.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          const pts = [];
          for (const i of p) pts.push(await c.mid(`[data-cell="${i}"]`));
          await drag(c, pts, 1.9, { hold: 0.15, end: 0.6 });
          if (!(await c.until(async () => (await c.state()).steps.length === k + 1, 3000))) throw new Error(`word ${k} not walked`);
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.over())) throw new Error('not crossed');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Your hiker walks to the end of RODEO' },
    { from: 's1', to: 's2', cap: 'PIANO gets you around the pond' },
    { from: 's2', to: 'end', cap: 'COBRA reaches the finish line' },
  ],
});
