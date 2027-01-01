import { video, drag } from 'kit';
import { caught, parse, spell } from 'repo/games/gemcount/gems';
import { puzzles, words } from 'repo/games/gemcount/words';

// INSECT is played before filming. Then MAPLE, SOAP, and SOLAR.
const content = puzzles.get('medium', 170);
const { puzzle, paths } = parse(words, content);
const [first, ...rest] = paths;
const LEN = 4.6;

export default video({
  hook: 'Trace words to collect numbered gems',
  caption: 'A five-letter word collects every gem marked 5 on its path, so the length of your word matters.',
  takes: {
    main: {
      open: { content, daily: true, replay: [{ seat: 0, move: ['step', [[0, [first]]]] }], w: 440, h: 680, dpr: 2.4, speed: 'normal', css: '.gemcount.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.g-bar .z-button,.z-controls,.g-word em{display:none!important}.z-sheet-head>span:first-child{display:none!important}' },
      async setup(c) {
        await c.skip(600);
        const b = await c.between('.z-sheet-head', '.g-found', 12, true);
        c.setClip({ ...b, height: b.height + 40 });
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, p] of rest.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          const pts = [];
          for (const i of p) pts.push(await c.mid(`[data-cell="${i}"]`));
          await drag(c, pts, 1.9, { hold: 0.15, end: 0.8 });
          if (!(await c.until(async () => (await c.state()).steps.length === k + 2, 3000))) throw new Error(`${spell(puzzle.letters, p)} not played`);
          c.cue(k === 2 ? 'win' : 'place', 0.7);
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.over())) throw new Error('not solved');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'MAPLE grabs two gems marked 5' },
    { from: 's1', to: 's2', cap: 'Gems marked 4 need a shorter word' },
    { from: 's2', to: 'end', cap: 'SOLAR sweeps up the last three gems' },
  ],
  find: {
    boards(_s, level = 'medium') {
      for (let i = 0; i < puzzles.count(level as any); i++) {
        const { puzzle: p, paths: ps } = parse(words, puzzles.get(level as any, i));
        if (ps.length === 4) console.log(i, ps.map((x) => `${spell(p.letters, x)}:${caught(p.gems, x).length}`).join(' '));
      }
    },
  },
});
