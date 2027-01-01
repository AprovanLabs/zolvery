import { video, type Cap } from 'kit';
import { layout, spell, nameOf } from 'repo/games/crossword/crossword';
import { banked, count, read } from 'repo/games/crossword/puzzles';

const content = banked(69);
const { solution, clues } = read(content);
const { entries } = layout(solution, 5, 5);
const find = (w: string) => entries.findIndex((e) => spell(solution, e) === w);
const PARTS = [['banjo'], ['untie'], ['shirt', 'bass']];
const later = new Set(PARTS.flat().flatMap((w) => entries[find(w)].cells));
for (const i of [5, 11, 16, 21]) later.delete(i);
// Everything outside the filmed words is already filled in.
const pre = [...solution].flatMap((l, i) => (l !== '#' && !later.has(i) ? [[i, l]] : []));
const LEN = 4.6;

async function aim(c: Cap, w: string, quiet = false) {
  const k = find(w), name = nameOf(entries[k]);
  const now = () => c.loc('.c-clue b').innerText();
  if ((await now()) === name) return;
  const at = await c.loc('[data-cursor]').getAttribute('data-cell');
  const cell = entries[k].cells.find((i) => later.has(i) && String(i) !== at)!;
  const sel = `[data-cell="${cell}"]`;
  await c.click(sel, { mark: !quiet });
  if ((await now()) !== name) { if (!quiet) await c.rec(0.25); await c.click(sel, { mark: !quiet }); }
  if ((await now()) !== name) throw new Error(`could not aim at ${w}`);
}

export default video({
  hook: 'A mini crossword you can finish on a break',
  caption: 'Ten short clues share a five by five grid, so every answer gives you letters for the next.',
  takes: {
    main: {
      open: { content, daily: true, replay: [{ seat: 0, move: ['fill', pre] }], w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.crossword.z-board{padding:10px!important;justify-content:flex-start!important}.z-controls,.c-lists{display:none!important}' },
      async setup(c) {
        await c.skip(500);
        await aim(c, 'banjo', true);
        await c.around(['.z-cells', '.z-keys'], 10);
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, words] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(k === 0 ? 0.3 : 0.4);
          for (const w of words) {
            await aim(c, w);
            await c.rec(0.3);
            const left = entries[find(w)].cells.filter((i) => later.has(i));
            for (const i of left) {
              later.delete(i);
              const p = await c.mid(`.z-key[aria-label="${solution[i].toUpperCase()}"]`);
              c.tap(p.x, p.y);
              c.cue('tap', 0.6, (i % 3) - 1);
              await c.key(solution[i]);
              await c.rec(k === 2 ? 0.32 : 0.5);
            }
            await c.rec(0.3);
          }
          if (k === 2 && !(await c.until(() => c.over(), 3000))) throw new Error('not solved');
          const rest = LEN - (c.n - c.marks['s' + k]) / 30;
          if (rest > 0) await c.rec(rest);
        }
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: `"${clues[find('banjo')]}" is BANJO` },
    { from: 's1', to: 's2', cap: 'The N in BANJO helps with UNTIE' },
    { from: 's2', to: 'end', cap: 'BASS is the last answer in the grid' },
  ],
  find: {
    grids(_s, want = 'banjo') {
      for (let i = 0; i < count(); i++) {
        const p = read(banked(i));
        const ws = layout(p.solution, 5, 5).entries.map((e) => spell(p.solution, e));
        if (ws.includes(want)) console.log(i, ws.map((w, k) => `${w}=${p.clues[k]}`).join(' | '));
      }
    },
  },
});
