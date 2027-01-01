import { video, drag } from 'kit';

// A Safari grid. Each part finds two words.
const PARTS = [['tiger', 'giraffe'], ['camel', 'ostrich'], ['gorilla', 'elephant']];
const LEN = 4.6;

export default video({
  hook: 'Six safari animals are still hiding',
  caption: 'Words can run diagonally, cross each other, or read backward. This grid is full of safari animals.',
  takes: {
    main: {
      open: { seed: 40, w: 420, h: 640, dpr: 2.4, speed: 'normal', css: '.search.z-board{padding:12px!important;gap:12px!important;min-height:0!important;height:auto!important;justify-content:flex-start!important}.z-controls{display:none!important}' },
      async prepare(s, o) {
        const st = (await s.start(o)).state;
        const pre = st.spans.filter((_: any, i: number) => !PARTS.flat().includes(st.words[i]));
        return { replay: [{ seat: 0, move: ['find', pre] }] };
      },
      async setup(c) {
        await c.skip(600);
        c.setClip(await c.between('.w-theme', '.w-words', 12, true));
      },
      async play(c) {
        const st = await c.state();
        const cell = (i: number) => c.mid(`[data-cell="${i}"]`);
        await c.rec(0.2);
        for (const [k, words] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          for (const w of words) {
            const i = st.words.indexOf(w);
            const [a, b] = st.spans[i];
            c.cue('slide', 0.5);
            await drag(c, [await cell(a), await cell(b)], 0.9, { hold: 0.1, end: 0.15 });
            if (!(await c.until(async () => (await c.state()).found[i], 3000))) throw new Error(`${w} not found`); c.cue('place', 0.7);
            await c.rec(0.7);
          }
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.over())) throw new Error('not solved');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Drag across TIGER to mark it' },
    { from: 's1', to: 's2', cap: 'CAMEL is spelled backward' },
    { from: 's2', to: 'end', cap: 'ELEPHANT was the last one hiding' },
  ],
  find: {
    async themes(s, want = 'Safari') {
      for (let seed = 1; seed <= 150; seed++) {
        const st = (await s.start({ seed })).state;
        if (st.theme === want) console.log(seed, st.words.map((w: string, i: number) => `${w}:${(st.spans[i][1] - st.spans[i][0]) / (w.length - 1)}`).join(' '));
      }
    },
  },
});
