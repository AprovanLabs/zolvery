import { video, type Cap } from 'kit';
import { COUNT, known, points } from 'repo/games/anagrams/words';

// The last round, where Theo goes first and Maya plays the final word.
const SET = Array.from({ length: COUNT }, (_, i) => i).find((i) => known(i)[0] === 'rockets')!;
const PRE = ['store', 'score', 'stroke', 'rose', 'stock'];
const claims = PRE.map((word, i) => ({ seat: 1 - (i % 2), word }));
const scores = [0, 1].map((s) => 14 + claims.filter((c) => c.seat === s).reduce((n, c) => n + points(c.word), 0));
const rack = 'tkcores';
const LEN = 5;

async function spell(c: Cap, w: string, pace: number) {
  const used: number[] = [];
  for (const l of w) {
    let i = rack.indexOf(l);
    while (used.includes(i)) i = rack.indexOf(l, i + 1);
    used.push(i);
    await c.click(c.loc('.z-letter').nth(i), { dom: true });
    await c.rec(pace);
  }
}
async function play(c: Cap) {
  const n = (await c.state()).claims.length;
  await c.click('.an-play');
  await c.until(async () => (await c.state()).claims.length > n, 3000);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'You and a friend share seven letters',
  caption: 'Take turns claiming words from the same seven letters. Every set hides a word that uses them all.',
  takes: {
    main: {
      open: { hold: true, patch: { sets: [0, SET], round: 1, rack, claims, scores, done: false, ready: [false, false] }, w: 420, h: 720, dpr: 2.4, speed: 'normal', css: '.anagrams.z-board{padding:10px!important;justify-content:flex-start!important}.z-spelled>span{visibility:hidden}.an-scale{display:none!important}' },
      async setup(c) {
        await c.skip(800);
        c.setClip(await c.between('.z-seats', '.an-actions', 10, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.2);
        await spell(c, 'sector', 0.28);
        await c.rec(0.5);
        await play(c);
        await c.rec(1.0);
        await c.bot(['play', 'crest']);
        await fill(c, 's0');

        c.mark('s1');
        await c.rec(0.2);
        await spell(c, 'crest', 0.26);
        c.cue('nope', 0.7);
        await c.rec(1.0);
        await c.click(c.btn('Clear'));
        await c.rec(0.3);
        await fill(c, 's1');

        c.mark('s2');
        await c.rec(0.2);
        await spell(c, 'rockets', 0.22);
        await c.rec(0.5);
        await play(c);
        await fill(c, 's2');
        if ((await c.obs()).result?.winners?.[0] !== 0) throw new Error('Maya did not win');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Claim SECTOR before your rival does' },
    { from: 's1', to: 's2', cap: "Theo took CREST, so it's off limits" },
    { from: 's2', to: 'end', cap: 'All seven letters win it with 12 points' },
  ],
});
