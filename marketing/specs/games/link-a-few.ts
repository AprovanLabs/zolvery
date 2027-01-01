import { video, type Cap, type Take } from 'kit';
import { bank, scoreOf } from 'repo/games/link-a-few/links';

const idOf = (t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no word ' + t); };
const ids = (w: string) => w.split(' ').map(idOf);

// Turns played before filming: [words linked, how many were found].
const PAST: [number, number][] = [[2, 2], [3, 2], [3, 3], [2, 2], [2, 2]];

const cell = (i: number) => `[data-cell="${i}"]`;
const press = async (c: Cap, l: any) => { await c.click(l, { mark: false, dom: true }); await c.skip(500, 100); };
async function pick(c: Cap, i: number, wait = 0.6) { c.cue('tok', 0.6); await c.click(cell(i)); await c.rec(wait); }

/** A board on turn `turn` (from 0). With `guess`, the picks are already hidden. */
function board(words: string, turn: number, picks: number[], guess: boolean, play: (c: Cap) => Promise<void>): Take {
  return {
    open: { seed: 3, w: 460, h: 640, room: 560, dpr: 2.4, speed: 'normal', css: '.z-board{padding:14px!important;box-sizing:border-box}.z-handoff .z-hide{visibility:hidden}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      const played = PAST.slice(0, turn).map(([n, found], k) => ({ by: st.roster.ids[k % 4], words: [0, 1, 2, 3].slice(0, n).map((j) => 900 + k * 4 + j), found }));
      const roster = { ...st.roster, at: turn % 4, taken: [0, 1, 2, 3].map((i) => played.filter((_, k) => k % 4 === i).length), scores: [played.reduce((a, t) => a + scoreOf(t), 0)] };
      return { patch: { board: ids(words), played, roster, ...(guess ? { phase: 'guess', picks } : {}) } };
    },
    async setup(c) {
      if (!guess) await press(c, c.btn('Show me'));
      await c.skip(600, 100);
      await c.around(['.l-top', '.z-handoff-stage'], 10);
    },
    play,
  };
}

const PIRATE = 'Lemon Parrot Ladder Clock Treasure Piano Carrot Scarf Ship Mirror Cloud Hammer';
const WINTER = 'Sled Drum Cheese Penguin Mug Igloo Fork Castle Scarf Cactus Bell Cow';

export default video({
  hook: 'One clue links parrot, treasure, and ship',
  caption: 'Secretly pick up to four words and link them with one spoken clue. A team game for 2 to 8 people.',
  takes: {
    a: board(PIRATE, 2, [1, 4, 8], false, async (c) => {
      await c.rec(0.6);
      for (const i of [1, 8, 4]) await pick(c, i, 0.7);
      await c.rec(1.5);
    }),
    b: board(PIRATE, 2, [1, 4, 8], true, async (c) => {
      await c.rec(0.6);
      for (const i of [8, 1, 4]) await pick(c, i, 0.6);
      await c.move(['guess', [8, 1, 4]]);
      c.mark('lock');
      await c.rec(2.2);
    }),
    c: board(WINTER, 5, [0, 3, 5, 8], true, async (c) => {
      await c.rec(0.5);
      for (const i of [5, 0, 3, 8]) await pick(c, i, 0.45);
      await c.move(['guess', [5, 0, 3, 8]]);
      c.mark('lock');
      await c.rec(2.3);
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Secretly pick up to four words' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Say "pirate" and friends hunt for them' },
    { take: 'c', from: 0.2, to: 'end', cap: 'All four found is worth 10 points' },
  ],
});
