import { video, drag, type Take } from 'kit';
import { packWay, readField, replay, unpackWay } from 'repo/games/little-snares/snare';

/** Plays all but the last move of a puzzle, then drags the wisp there on screen. With `fresh`, skips the earlier moves. */
function field(rows: string[], way: string | number[], fresh = false): Take {
  const board = rows.join('');
  const moves = typeof way === 'string' ? unpackWay(way)! : way;
  const puzzle = `${board} ${packWay(moves)}`;
  const f = readField(board), before = fresh ? [] : moves.slice(0, -1);
  const pre = replay(f, before)!;
  const cell = (c: any, i: number) => c.loc(`[data-cell="${i}"]`);
  return {
    open: { daily: true, content: { name: 'Snares', extras: board.includes('S') ? 'S' : '', puzzles: [puzzle, puzzle] }, w: 400, h: 720, dpr: 2.8, speed: 'normal', css: '.ls{justify-content:flex-start!important}' },
    async setup(c) {
      await c.skip(500);
      for (const i of before) {
        await c.click(cell(c, i), { mark: false });
        await c.skip(1000);
      }
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      await drag(c, [await c.mid(cell(c, pre.wisp)), await c.mid(cell(c, moves[moves.length - 1]))], 0.6, { hold: 0.1, end: 0.3 });
      c.mark('go');
      c.cue('slideLong', 0.5);
      await c.rec(0.6);
      c.mark('caught');
      c.cue('good', 0.8);
      await c.rec(1.4);
      if ((await c.state()).phase === 'play') throw new Error('the imps got away');
    },
  };
}

// The chase takes half a second, so slow it down a little.
const seg: [any, any, number?][] = [[0, 'go'], ['go', 'caught', 0.6], ['caught', 'end']];

export default video({
  hook: 'Imps chase your wisp in a straight line',
  caption: 'Lure every imp into a snare in a few moves, then build a puzzle of your own for other players.',
  takes: {
    // An imp already in line with the wisp would have moved, so start here. The game wants three moves on file.
    a: field(['....I.', '#.....', '....o.', 'I..o..', '......', '.#..W.'], [35, 34, 22], true),
    b: field(['.........S...W..#.#......#...o......'], '715'),
  },
  parts: [
    { take: 'a', seg, say: 'How do you catch both at once?', cap: 'Both run at the wisp and hit a snare' },
    { take: 'b', seg, head: 'This shy imp runs away from you', say: 'Where should the wisp go?', cap: 'Come from above and chase it down' },
  ],
});
