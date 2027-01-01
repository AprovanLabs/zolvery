import { readFileSync } from 'node:fs';
import { video, REPO, type Cap } from 'kit';
import { parse, points, total } from 'repo/games/all-nine-letters/hunt';

// BREAKFAST with K in the center and a goal of 25.
const content = JSON.parse(readFileSync(`${REPO}/games/all-nine-letters/data/218.json`, 'utf8'));
const hunt = parse(content);
const PRE = ['skate', 'steak', 'karate', 'baker'];
const PARTS = [['basket'], ['bake', 'streak'], ['breakfast']];
const LEN = 4.8;

async function spell(c: Cap, rack: string, w: string, pace: number) {
  const used: number[] = [];
  for (const l of w) {
    let i = rack.indexOf(l);
    while (used.includes(i)) i = rack.indexOf(l, i + 1);
    used.push(i);
    await c.click(c.loc('.z-letter').nth(i), { dom: true });
    await c.rec(pace);
  }
  await c.rec(0.4);
  await c.key('Enter');
  await c.until(async () => (await c.state()).found.includes(w), 3000);
}

export default video({
  hook: 'One hidden word uses all nine letters',
  caption: 'Every word needs the center letter. Could you have found BREAKFAST?',
  takes: {
    main: {
      open: { seed: 3, content, replay: PRE.map((w) => ({ seat: 0, move: ['play', w] })), w: 400, h: 600, dpr: 2.4, speed: 'normal', css: '.nine.z-board{padding:12px!important;justify-content:flex-start!important}.z-spelled>span{visibility:hidden}.nine.z-board{gap:8px!important}.z-toolbar{display:none!important}.z-controls,.z-status{min-height:0!important}.n-found{height:64px}' },
      async setup(c) {
        await c.skip(600);
        c.setClip(await c.between('.z-stats', '.n-found', 8, true));
      },
      async play(c) {
        const { rack } = await c.state();
        if (total(PRE) + points('basket') + points('bake') + points('streak') >= hunt.goal) throw new Error('goal reached too early');
        await c.rec(0.2);
        for (const [k, words] of PARTS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          for (const w of words) {
            await spell(c, rack, w, k === 1 ? 0.16 : k === 2 ? 0.22 : 0.3);
            if (k === 2) c.cue('win', 0.7);
            await c.rec(0.6);
          }
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Every word has to use the K' },
    { from: 's1', to: 's2', cap: 'BAKE scores 1, STREAK scores 3' },
    { from: 's2', to: 'end', cap: 'BREAKFAST is worth 16 points' },
  ],
});
