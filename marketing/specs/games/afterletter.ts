import { video } from 'kit';
import { deal, tilesFor, advance } from 'repo/games/afterletter/words';

// `pnpm marketing tool find after` lists racks with friendly words.
const d = deal(313);
const WORDS = ['friend', 'piano', 'poster', 'guitar'];

export default video({
  format: 'walkthrough',
  hook: 'Every letter you play turns into the next',
  music: { style: 'marbles', key: 'F', bpm: 118 },
  caption: 'In Afterletter, each letter you play turns into the next one in the alphabet. You get six words. Free at zolvery.com #wordgames #wordpuzzle #dailygames',
  end: 'A new set of letters every day.',
  takes: {
    main: {
      open: { patch: { ...d, rack: d.start }, w: 460, h: 600, dpr: 2.4, speed: 'normal', css: '.afterletter{justify-content:flex-start!important}.afterletter .z-status{display:none!important}.afterletter .z-controls{min-height:0!important}.a-word > span{visibility:hidden}' },
      crop: ['.a-head', '.a-rack', '.a-play'],
      pad: 12,
      async play(c) {
        let rack = d.start;
        await c.rec(0.4);
        for (const [k, w] of WORDS.entries()) {
          const t = tilesFor(rack, w)!;
          c.mark('w' + k);
          for (const j of t) {
            await c.click(c.loc('.a-tile').nth(j), { mark: false, dom: true });
            await c.rec(k === 0 ? 0.22 : 0.16);
          }
          await c.rec(k === 0 ? 1.2 : 0.6);
          c.mark('p' + k);
          await c.click('.a-play');
          c.cue('place', 0.9); c.cue('flip', 0.8, 0, 0.12); c.cue('flip', 0.6, 2, 0.24);
          await c.rec(k === 0 ? 2.2 : 1.2);
          rack = advance(rack, t);
        }
      },
    },
  },
  shots: [
    { from: 'w0+0.5', to: 'p0+1.2', dur: 3.8, cap: [[0, 'Spell a word with these tiles'], ['p0', 'A becomes E, D becomes F']] },
    { from: 'w1', to: 'w2+0.6', dur: 3.4, cap: 'A becomes E, D becomes F' },
    { from: 'w2+0.6', to: 'end', dur: 5.2, cap: 'Longer words score more' },
  ],
});
