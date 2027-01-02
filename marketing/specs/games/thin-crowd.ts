import { video } from 'kit';

const content = 'snake peach beach dance zebra flame mouse whale table melon storm grape plane';
// [a word to look at first, the word picked]
const PARTS = [['storm', 'whale'], ['table', 'beach'], ['grape', 'peach']];
const LEN = 4.6;
const word = (w: string) => `.t-word[aria-label="${w.toUpperCase()}"]`;

export default video({
  hook: 'One of these twelve words is the secret',
  caption: 'Each wrong pick tells you how many letters it shares with the secret word. You get four picks.',
  takes: {
    main: {
      open: { content, daily: true, w: 420, h: 680, dpr: 2.4, speed: 'normal', css: '.crowd.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.t-head>span:first-child,[data-tool]{display:none!important}.z-controls{min-height:0!important}.z-toolbar,.z-tool-row{justify-content:center!important}' },
      async setup(c) {
        await c.skip(500);
        c.setClip(await c.between('.t-head', '.z-controls', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, [look, pick]] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          await c.click(word(look));
          c.cue('tap', 0.5);
          await c.rec(k === 2 ? 0.8 : 1.15);
          await c.click(word(pick));
          c.cue('tap', 0.5);
          await c.rec(k === 2 ? 0.8 : 1.15);
          await c.click(c.btn(`Pick ${pick.toUpperCase()}`));
          if (!(await c.until(async () => { const s = await c.state(); return s.found || s.clues.length === k + 2; }, 3000))) throw new Error(`${pick} not picked`);
          c.cue(k === 2 ? 'win' : 'place', 0.7);
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.state()).found) throw new Error('not found');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'WHALE shares three letters with it' },
    { from: 's1', to: 's2', cap: 'BEACH shares four, in any order' },
    { from: 's2', to: 'end', cap: 'Only PEACH fits every clue' },
  ],
});
