import { video, type Cap } from 'kit';
import { parse } from 'repo/games/word-fit/fit';

const content = 'cog: ..k.p../.camel./..y.a.e/sea.cog/o.k.h.g/a....../p......';
const { puzzle, slots, solution } = parse(content);
const v = (w: string) => puzzle.words.indexOf(w) + 1;
const slot = (w: string) => solution.indexOf(v(w));
const LEN = 4.6;

async function aim(c: Cap, k: number) {
  const cells = slots[k].cells;
  const i = cells.find((x) => slots.filter((s) => s.cells.includes(x)).length === 1)!;
  const sel = `[data-cell="${i}"]`;
  if (await c.loc(`${sel}.f-on`).count()) { const p = await c.mid(sel); c.tap(p.x, p.y); }
  else await c.click(sel);
}
async function put(c: Cap, w: string, into = w, wait = 0.45, after = 1.0) {
  const k = slot(into);
  await aim(c, k);
  await c.rec(wait);
  await c.click(`.f-word[aria-label="${w.toUpperCase()}"]`);
  if (!(await c.until(async () => (await c.state()).cells[k] === v(w), 3000))) throw new Error(`${w} not placed`); c.cue(w === into ? 'place' : 'nope', 0.6);
  await c.rec(after);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'A crossword that hands you all the words',
  caption: 'Fit every word from the list into the grid so the crossing letters match.',
  takes: {
    main: {
      open: { content, daily: true, replay: [{ seat: 0, move: ['fill', [[slot('peach'), v('peach')]]] }], w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.wordfit.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-controls,.z-sheet-head>span:first-child{display:none!important}' },
      async setup(c) {
        await c.skip(500);
        c.setClip(await c.between('.z-sheet-head', '.f-play', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        await put(c, 'camel', 'camel', 0.6, 1.2);
        await put(c, 'kayak', 'kayak', 0.6, 1.0);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        await put(c, 'sea', 'egg', 0.4, 1.5);
        await put(c, 'egg', 'egg', 0.5, 0.8);
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await put(c, 'sea', 'sea', 0.45, 0.8);
        await put(c, 'soap', 'soap', 0.45, 0.3);
        if (!(await c.until(() => c.over(), 3000))) throw new Error('not solved');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'CAMEL crosses the E in PEACH' },
    { from: 's1', to: 's2', cap: 'A red square means two words clash' },
    { from: 's2', to: 'end', cap: 'SOAP takes the last open space' },
  ],
});
