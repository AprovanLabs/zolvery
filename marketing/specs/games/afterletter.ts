import { video } from 'kit';
import * as A from 'repo/games/afterletter/words';
const { deal, tilesFor, advance } = A;

// `pnpm marketing tool find afterletter` lists racks with friendly words.
// Two words are played before filming. The N in PEANUT becomes the P in PIRATE,
// and BONFIRE takes the score from 40 past the goal of 42.
const d = deal(376);
const WORDS = ['sailor', 'mouse', 'peanut', 'pirate', 'bonfire'];
const PRE = 2;

let rack = d.start;
const replay: any[] = [];
for (const w of WORDS.slice(0, PRE)) {
  const t = tilesFor(rack, w)!;
  replay.push({ seat: 0, move: ['play', t] });
  rack = advance(rack, t);
}
const opening = rack;

export default video({
  hook: 'Play a word and its A becomes an E',
  caption: 'Spell PEANUT and the A turns into an E. Every tile you use changes. Six words, one goal.',
  takes: {
    main: {
      open: { patch: { ...d, rack: d.start }, replay, w: 460, h: 600, dpr: 2.4, speed: 'normal', css: '.afterletter{justify-content:flex-start!important}.afterletter .z-status{display:none!important}.afterletter .z-controls{min-height:0!important}.a-word > span{visibility:hidden}' },
      crop: ['.a-head', '.a-rack', '.a-play'],
      pad: 12,
      async play(c) {
        let now = opening;
        await c.rec(0.4);
        for (const [k, w] of WORDS.slice(PRE).entries()) {
          const t = tilesFor(now, w)!;
          c.mark('w' + k);
          for (const j of t) {
            await c.click(c.loc('.a-tile').nth(j), { dom: true });
            await c.rec(0.26);
          }
          await c.rec(0.8);
          c.mark('p' + k);
          await c.click('.a-play');
          c.cue('place', 0.9); c.cue('flip', 0.8, 0, 0.12); c.cue('flip', 0.6, 2, 0.24);
          await c.rec(1.9);
          now = advance(now, t);
        }
        const score = A.total((await c.state()).turns);
        if (score < d.goal) throw new Error(`scored ${score}, short of ${d.goal}`);
      },
    },
  },
  parts: [
    { take: 'main', from: 'w0', to: 'w1', cap: 'Tap out PEANUT for 11 points' },
    { take: 'main', from: 'w1', to: 'w2', cap: 'That N became the P in PIRATE' },
    { take: 'main', from: 'w2', to: 'end', cap: 'BONFIRE scores 16 and beats the goal' },
  ],
  find: {
    async racks(s) {
      const good = 'garden planet friend orange bridge castle summer forest pirate sunset candle turtle dragon island coffee butter marble golden banana pencil dolphin captain lantern holiday lobster tulip pasta lemon piano tiger melon music ocean robot train bread apple horse maple beach chair table grape peach mango salad toast cabin comet flute drum pizza'.split(' ').concat('spider panda camel eagle parrot salmon carrot tomato potato onion pepper noodle ramen taco cookie muffin biscuit pancake butter cheese garlic pepper picnic blanket candle mirror window ladder hammer shovel basket bottle bucket pencil crayon paper ribbon button pocket sandal helmet mitten scarf jacket boots glove crown medal ribbon trophy rocket comet meteor crater planet orbit lunar solar thunder storm cloud rain snow frost breeze meadow desert jungle canyon crater lagoon harbor anchor sailor captain pirate treasure castle palace temple tower tunnel bridge cabin cottage market circus parade festival concert guitar banjo cello trumpet tuba flute piano organ opera ballet tango salsa disco radio cinema camera photo poster puzzle riddle marble domino chess bingo lotto joker ace dice card token peanut bonfire mouse mermaid sunrise bubbles painter pudding compass'.split(' '));
      const W = [...new Set(good)].filter((w) => w.length >= 5 && w.length <= 7 && A.isWord(w));
      const res: any[] = [];
      // Five words: the third has an A and the fifth, seven letters long, crosses the goal.
      for (let i = 0; i < A.RACKS; i++) {
        const d = A.deal(i);
        let best: string[] = [], top = 0, budget = 3000;
        const go = (rack: string, path: string[], sc: number) => {
          if (--budget < 0) return;
          const k = path.length;
          if (k === 5) {
            const q = path.slice(2).join('').length;
            if (sc >= d.goal && sc - 16 < d.goal && q > top) { top = q; best = path; }
            return;
          }
          for (const w of W) {
            if (path.includes(w) || (k === 4 && w.length < 7) || (k === 2 && !w.includes('a'))) continue;
            const t = A.tilesFor(rack, w);
            if (t) go(A.advance(rack, t), [...path, w], sc + A.points(w));
          }
        };
        go(d.start, [], 0);
        if (top) res.push([top, i, d.goal, best.join(' ')]);
      }
      res.sort((a, b) => b[0] - a[0]);
      for (const r of res.slice(0, 15)) console.log(r.join(' | '));
    },
  },
});
