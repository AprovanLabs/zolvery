import { readFileSync } from 'node:fs';
import { video, REPO, type Cap } from 'kit';
import { away } from 'repo/games/close-in-meaning/meaning';

// The secret word is PIRATE.
const content = JSON.parse(readFileSync(`${REPO}/games/close-in-meaning/data/words/159.json`, 'utf8'));
const g = (word: string) => ({ word, away: away(content, word) });
const PARTS = [['anchor', 'boat'], ['treasure', 'captain'], ['ship', 'pirate']];
const LEN = 4.8;

async function guess(c: Cap, w: string, pace: number) {
  const n = (await c.state()).guesses.length;
  await c.click('.w-entry input');
  for (const ch of w) { await c.key(ch); await c.rec(pace); }
  await c.rec(0.25);
  await c.click('.w-entry button');
  await c.until(async () => (await c.state()).guesses.length > n, 3000);
  await c.settle();
}

export default video({
  hook: 'Find the secret word by its meaning',
  caption: 'Everyone hunts for the same secret word each day, and each guess shows how many words away you are.',
  takes: {
    main: {
      open: { content, patch: { guesses: [{ ...g('beach'), given: 'start' }, g('sword')] }, w: 420, h: 700, dpr: 2.4, speed: 'normal', css: '.meaning.z-board{padding:12px!important;justify-content:flex-start!important;min-height:0!important}.z-controls{display:none!important}' },
      async setup(c) {
        await c.skip(600);
        const b = await c.between('.z-stats', '.w-all', 10, true);
        c.setClip({ ...b, height: 500 });
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, words] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.15);
          for (const w of words) {
            await guess(c, w, k === 2 ? 0.15 : 0.12);
            c.cue(w === 'pirate' ? 'win' : 'place', 0.7);
            await c.rec(0.8);
          }
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.over())) throw new Error('not solved');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: "A smaller number means you're closer" },
    { from: 's1', to: 's2', cap: 'CAPTAIN is only six words away' },
    { from: 's2', to: 'end', cap: 'Six guesses in, PIRATE is the answer' },
  ],
});
