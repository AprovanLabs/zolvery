import { video, type Cap } from 'kit';
import { page, RATE, type Racer } from 'repo/games/inkwander/page';
import { read } from 'repo/games/inkwander/rules';

type Way = 'across' | 'down';
type Word = [word: string, row: number, col: number, way: Way];
const at = (r: number, c: number) => r * 8 + c;

// OWL is down before filming. LION, NEST (with a drawn T), and STAR follow.
const BLOTS = [at(1, 1), at(4, 3), at(4, 6), at(6, 6)];
const MINE: Word[] = [['owl', 1, 1, 'across'], ['lion', 1, 3, 'down'], ['nest', 4, 3, 'across'], ['star', 3, 6, 'down']];
const HAND = 'osaeiwlrnso';
const NEXT = 'tmeu';
// Theo's page stays out of sight; only his score shows.
const THEO: Word[] = [['cat', 1, 1, 'across'], ['tide', 1, 3, 'down'], ['echo', 4, 3, 'across']];
const LEN = 4.8;

function steps(words: Word[]) {
  let board = page.blank;
  return words.map(([w, r, c, way]) => {
    const tiles = page.span(at(r, c), w, way)!.filter(([i]) => board[i] === '.');
    board = page.lay(board, tiles);
    const { got, used, problem } = read(board, BLOTS);
    if (problem) throw new Error(`${w}: ${problem}`);
    return { w, way, tiles, board, got, used };
  });
}
const mine = steps(MINE), theo = steps(THEO);
const racer = (hand: string, next: string, s: (typeof mine)[number]): Racer =>
  ({ hand, next, board: s.board, got: s.got, used: s.used, n: 1, wait: 0, due: 1e6, mind: '', plan: '' });
const patch = {
  t: 62 * RATE, blots: BLOTS,
  p: [racer(HAND, NEXT, mine[0]), racer('catidehornp', 'sula', theo[0])],
};

const cell = (i: number) => `[data-cell="${i}"]`;
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };
const rival = (c: Cap, k: number) => c.run((run, s) => { Object.assign(run.state.p[1], s); }, { board: theo[k].board, got: theo[k].got, used: theo[k].used });

async function aim(c: Cap, k: number, gap: number) {
  const { tiles, way } = mine[k], sel = cell(tiles[0][0]);
  const label = async () => (await c.loc(sel).getAttribute('aria-label')) ?? '';
  if (!(await label()).includes('next letter')) { await c.click(sel); await c.rec(gap); }
  if (!(await label()).endsWith(way)) { await c.click(sel); await c.rec(gap); }
  if (!(await label()).endsWith(`next letter, ${way}`)) throw new Error(`could not aim ${mine[k].w}`);
}

async function spell(c: Cap, k: number, gap: number) {
  for (const [i, l] of mine[k].tiles) {
    if (k === 3 && i === mine[3].tiles[2][0]) { c.mark('won'); c.cue('win', 0.7, 0, 0.15); }
    await c.click(c.loc(`.iw-rack .z-letter[aria-label="${l.toUpperCase()}"][aria-pressed="false"]`).first());
    if (!(await c.loc(`${cell(i)} .z-cross-tile`).count())) throw new Error(`${l} of ${mine[k].w} misplaced`);
    await c.rec(gap);
  }
  if (!(await c.until(async () => (await c.run()).p[0].board === mine[k].board, 2000))) throw new Error(`${mine[k].w} not taken`);
}

export default video({
  hook: 'Race to join ink blots with a crossword',
  caption: 'Up to six players race to join the same ink blots, each building a crossword from their own letters.',
  takes: {
    main: {
      open: { patch, w: 400, h: 760, room: 640, dpr: 2.4, level: 'easy', speed: 'normal', css: '.inkwander.z-board{padding:10px 12px!important;min-height:0!important;justify-content:flex-start!important}.iw-clock:not(:has([data-done])),.iw-clock .z-countdown-time,.iw-clock .z-meter,.iw-clock .z-track,.inkwander .z-choice{display:none!important}.inkwander .iw-clock .z-countdown-bar{display:flex!important;justify-content:center}' },
      async setup(c) {
        await c.kickoff(true);
        await c.skip(800);
        c.setClip(await c.between('.z-seats', '.iw-well', 10, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.3);
        await aim(c, 1, 0.45);
        await spell(c, 1, 0.6);
        await c.rec(0.6);
        await rival(c, 1);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.4);
        await c.click(c.btn(/^Draw/));
        if (!(await c.recUntil(async () => (await c.loc('.iw-rack .z-letter').count()) === HAND.length + 1, 2))) throw new Error('no draw');
        await c.rec(0.7);
        await aim(c, 2, 0.4);
        await spell(c, 2, 0.5);
        await fill(c, 's1');

        c.mark('s2');
        await rival(c, 2);
        await c.rec(0.5);
        await aim(c, 3, 0.5);
        await spell(c, 3, 0.7);
        if ((await c.run()).won[0] !== 0) throw new Error('race not won');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Spell LION to reach the next blot' },
    { from: 's1', to: 's2', cap: 'Draw a T so you can spell NEST' },
    { from: 's2', to: 'end', cap: 'STAR joins the last blot and wins' },
  ],
});
