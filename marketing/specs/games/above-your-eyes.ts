import { video, type Cap, type Take } from 'kit';
import { bank } from 'repo/games/above-your-eyes/session';

const ids = (words: string[]) => words.map((w) => {
  const i = bank().cards.indexOf(w);
  if (i < 0) throw new Error('no card ' + w);
  return i;
});
const press = async (c: Cap, l: any) => { await c.click(l, { mark: false, dom: true }); await c.skip(400, 100); };

/** One round of 30 seconds. `pre` answers are given off camera, and filming starts with `left` seconds on the clock. */
function round(deck: string, words: string[], o: { pre: string; left: number; play: (c: Cap) => Promise<void> }): Take {
  const stack = ids(words);
  return {
    open: { w: 440, h: 520, dpr: 2.4, tilt: 'ready', speed: 'normal', settings: { seconds: '30' }, after: { deal: { stack: [...stack, 1, 2, 3, 4] } },
      css: '.a-card:not([data-tone="over"]) .a-hint{visibility:hidden!important}.a-after .a-actions{display:none!important}.a-side .z-heading p{display:none!important}' },
    async setup(c) {
      await press(c, c.btn(new RegExp('^' + deck)).first());
      await press(c, c.btn('Start round'));
      await c.skip(3100, 100);
      for (const m of o.pre) { await c.key(m === '1' ? 'ArrowRight' : 'ArrowLeft'); await c.skip(800, 100); }
      await c.skip(Math.max(0, (30 - o.left) * 1000 - o.pre.length * 800), 500);
      await c.skip(200, 100);
      await c.fit('.a-stage', 8);
    },
    play: o.play,
  };
}

async function answer(c: Cap, good: boolean, wait: number) {
  await c.rec(wait);
  await c.click(good ? '.a-yes' : '.a-pass');
  await c.recUntil(() => c.loc('.a-card[data-tone="card"]').count(), 2);
}

export default video({
  hook: 'Hold your phone up and guess the word',
  caption: 'Your friends give clues while the card sits on your forehead. Play with 2 to 8 people.',
  takes: {
    a: round('Mix of everything', ['Owl', 'Taco', 'Flamingo', 'Roller coaster', 'Spaghetti', 'Volcano'], {
      pre: '11', left: 22,
      async play(c) { await answer(c, true, 0.8); await answer(c, true, 0.9); await c.rec(1.4); },
    }),
    b: round('Animals', ['Koala', 'Giraffe', 'Kangaroo', 'Hedgehog', 'Penguin', 'Octopus'], {
      pre: '11', left: 20,
      async play(c) { await answer(c, true, 0.7); await answer(c, false, 1.1); await c.rec(1.5); },
    }),
    c: round('Sweets and drinks', ['Milkshake', 'Cupcake', 'Churro', 'Hot chocolate', 'Doughnut', 'Cotton candy', 'Cheesecake', 'Lollipop'], {
      pre: '11111', left: 4.6,
      async play(c) {
        await answer(c, true, 0.6);
        await answer(c, true, 0.5);
      c.mark('got');
        await c.recUntil(() => c.loc('.a-card[data-tone="over"]').count(), 4);
        c.mark('up');
        await c.recUntil(() => c.loc('.a-recap').count(), 3);
        c.mark('recap');
        await c.rec(1.6);
      },
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Friends give clues without saying it' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Tip down to score or up to pass' },
    { take: 'c', seg: [[0.2, 'got+0.6'], ['up-0.5', 'up+0.7'], ['recap+0.1', 'end']], cap: 'Seven correct in one 30-second round' },
  ],
});
