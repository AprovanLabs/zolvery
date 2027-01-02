import { video, type Cap } from 'kit';
import { dayAt } from 'repo/games/note-on-the-fridge/bank';
import { MARK_NAMES, piecesOf, type Piece } from 'repo/games/note-on-the-fridge/note';

// "A warning about the leftovers", with three of the game's own notes to choose from.
const day = dayAt(1);
const NOTE = 'Do not eat the soup. Something in it moved.';
const OTHERS = [
  "Eat the lasagna. It won't bite. Probably.",
  'Warning! The lasagna is older than the dog.',
  'The blue bowl is watching you.',
];
const PICK = 1;
for (const o of OTHERS) if (!day.examples.includes(o)) throw new Error(`no note "${o}"`);
const pieces = piecesOf(NOTE, day.tiles)!;
const LEN = 4.6;

// Practice mode shows other notes inside the game, so its label is hidden.
const open = {
  patch: { prompt: day.prompt, tiles: day.tiles, examples: OTHERS, daily: false },
  w: 440, h: 760, room: 600, dpr: 2.4, speed: 'normal',
  css: '.nf.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-heading>span,.z-controls .z-status,.z-tool{display:none!important}.z-controls{min-height:0!important}',
};

const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

async function put(c: Cap, [t, m]: Piece, gap: number, last = false) {
  await c.click(c.loc('.nf-tray button').nth(t));
  await c.rec(gap);
  if (m && !last) {
    await c.click(`.nf-foot button[aria-label="${MARK_NAMES[m]}"]`);
    await c.rec(gap);
  }
}

export default video({
  hook: 'Write a funny note from 30 word tiles',
  caption: 'Each day everyone gets the same prompt and the same 30 word tiles, then votes for the best notes.',
  takes: {
    write: {
      open,
      async setup(c) {
        await c.skip(400);
        await c.click(c.loc('.nf-tray button').nth(pieces[0][0]));
        await c.skip(600);
        c.setClip(await c.between('.z-heading', '.z-controls', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.3);
        for (const p of pieces.slice(1, 4)) await put(c, p, 0.8);
        await fill(c, 's0');
        c.mark('s1');
        await c.rec(0.2);
        for (const p of pieces.slice(4, 7)) await put(c, p, 0.6);
        await c.rec(0.3);
        await put(c, pieces[7], 1.5, true);
        // The cut to the next take covers the change of screen.
        const post = await c.mid(c.btn('Post note'));
        c.tap(post.x, post.y);
        c.cue('good', 0.7);
        await c.rec(0.3);
        await c.move(['submit', pieces]);
      },
    },
    pick: {
      open: { ...open, w: 400, replay: [{ seat: 0, move: ['submit', pieces] }] },
      async setup(c) {
        await c.skip(1200);
        c.setClip(await c.between('.nf-done', '.nf-others', 24, true));
      },
      async play(c) {
        await c.rec(2.2);
        c.mark('pick');
        await c.click(c.loc('.nf-other').nth(PICK));
        if (!(await c.until(() => c.loc('.nf-tick').count(), 2000))) throw new Error('no pick');
        await c.rec(2.2);
      },
    },
  },
  parts: [
    { take: 'write', from: 's0', to: 's1', cap: 'Tap tiles to warn about the leftovers' },
    { take: 'write', from: 's1', to: 'end', cap: 'Add a punchline and post your note' },
    { take: 'pick', from: 0.1, to: 'end', cap: 'Then pick your favorite of three notes' },
  ],
});
