import { video } from 'kit';
import * as A from 'repo/games/afterletter/words';
const { deal, tilesFor, advance } = A;

// `pnpm marketing tool find afterletter` lists racks with friendly words.
const d = deal(313);
const WORDS = ['friend', 'piano', 'poster', 'guitar'];

export default video({
  hook: 'Play a word and its A becomes an E',
  caption: 'After you play a word, A becomes E, D becomes F, and every other tile you used moves on too.',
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
          await c.rec(k === 0 ? 1 : 0.6);
          c.mark('p' + k);
          await c.click('.a-play');
          c.cue('place', 0.9); c.cue('flip', 0.8, 0, 0.12); c.cue('flip', 0.6, 2, 0.24);
          await c.rec(k === 0 ? 1.8 : 1.2);
          rack = advance(rack, t);
        }
      },
    },
  },
  parts: [
    { take: 'main', from: 'w0', to: 'w1', cap: 'Spell a word with these tiles' },
    { take: 'main', from: 'w1', to: 'w2+0.6', cap: 'D turns into F, and I turns into O' },
    { take: 'main', from: 'w2+0.6', to: 'end', cap: 'Longer words score more' },
  ],
  find: {
    async racks(s) {
      const good = 'garden planet friend orange bridge castle summer forest pirate sunset candle turtle dragon island coffee butter marble golden banana pencil dolphin captain lantern holiday lobster tulip pasta lemon piano tiger melon music ocean robot train bread apple horse maple beach chair table grape peach mango salad toast cabin comet flute drum pizza'.split(' ').concat('spider panda camel eagle parrot salmon carrot tomato potato onion pepper noodle ramen taco cookie muffin biscuit pancake butter cheese garlic pepper picnic blanket candle mirror window ladder hammer shovel basket bottle bucket pencil crayon paper ribbon button pocket sandal helmet mitten scarf jacket boots glove crown medal ribbon trophy rocket comet meteor crater planet orbit lunar solar thunder storm cloud rain snow frost breeze meadow desert jungle canyon crater lagoon harbor anchor sailor captain pirate treasure castle palace temple tower tunnel bridge cabin cottage market circus parade festival concert guitar banjo cello trumpet tuba flute piano organ opera ballet tango salsa disco radio cinema camera photo poster puzzle riddle marble domino chess bingo lotto joker ace dice card token'.split(' '));
      const W = [...new Set(good)].filter((w) => w.length >= 4 && w.length <= 7 && A.isWord(w));
      const res: any[] = [];
      for (let i = 0; i < A.RACKS; i++) {
        const d = A.deal(i);
        let best: string[] = [];
        const go = (rack: string, path: string[]) => {
          if (path.join('').length > best.join('').length) best = path;
          if (path.length === 4) return;
          for (const w of W) { if (path.includes(w)) continue; const t = A.tilesFor(rack, w); if (t) go(A.advance(rack, t), [...path, w]); }
        };
        go(d.start, []);
        res.push([best.join('').length, i, best.join(' ')]);
      }
      res.sort((a, b) => b[0] - a[0]);
      for (const r of res.slice(0, 15)) console.log(r.join(' | '));
    },
  },
});
