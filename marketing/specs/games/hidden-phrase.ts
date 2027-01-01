import { video } from 'kit';

const text = 'the early bird catches the worm';
const PARTS = ['erl', 'ouy', 'bdcswm'];
const PACE = [1.3, 1.3, 0.5];
const LEN = 4.6;

export default video({
  hook: 'Guess the saying one letter at a time',
  caption: 'The category above the blanks is your only clue. Did you get this one before the B?',
  takes: {
    main: {
      open: { content: `Animals: ${text}`, daily: true, patch: { tried: 'thain' }, w: 400, h: 640, dpr: 2.4, speed: 'normal', css: '.phrase.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-controls{min-height:0!important}' },
      async setup(c) {
        await c.skip(600);
        c.setClip(await c.between('.z-meter', '.z-keys', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, letters] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          for (const l of letters) {
            await c.click(`.z-key[aria-label="${l.toUpperCase()}"]`);
            if (!(await c.until(async () => (await c.state()).tried.includes(l), 3000))) throw new Error(`${l} not guessed`);
            await c.rec(PACE[k]);
          }
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.obs()).result?.winners?.length) throw new Error('not solved');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Pick E and all four show up' },
    { from: 's1', to: 's2', cap: 'Six wrong letters and the game is over' },
    { from: 's2', to: 'end', cap: 'The early bird catches the worm' },
  ],
});
