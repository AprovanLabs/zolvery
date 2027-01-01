import { video, type Take } from 'kit';
import { isCode, score } from 'repo/games/bulls-and-cows/code';

/** Shows a few earlier guesses, then types the code they point to. The keypad goes away at the end, so it stays out of frame. */
function code(secret: string, guesses: string[]): Take {
  return {
    open: { daily: true, content: secret, replay: guesses.map((g) => ({ seat: 0, move: ['guess', g] })), w: 460, h: 640, dpr: 2.4, speed: 'normal', css: '.bulls{justify-content:flex-start!important}.bulls .z-status{display:none!important}' },
    async setup(c) {
      await c.skip(800);
      await c.fit('.b-sheet', 14);
    },
    async play(c) {
      await c.rec(0.2);
      for (const d of secret) {
        c.cue('place', 0.6);
        await c.key(d);
        await c.rec(0.3);
      }
      await c.rec(0.3);
      await c.key('Enter');
      await c.rec(1.7);
      if (!(await c.over())) throw new Error('the code was not cracked');
    },
  };
}

export default video({
  hook: 'Crack the four-digit code',
  caption: 'Everyone gets the same secret code each day and eight guesses to crack it.',
  takes: {
    a: code('4231', ['1234', '5678', '4230', '4239']),
    b: code('1243', ['1234', '1256', '3478']),
  },
  parts: [
    { take: 'a', say: 'What is the last digit?', cap: 'The missing 1 from the first guess' },
    { take: 'b', head: 'Now two digits are swapped', say: 'Which two need to trade places?', cap: '1 and 2 stay put, so 3 and 4 swap' },
  ],
  find: {
    // `tool find bulls-and-cows fits 4231 1234 5678 4230 4239` lists every code that agrees with those guesses.
    fits(_, secret, ...guesses) {
      const seen = guesses.map((g) => score(g, secret));
      console.log(seen.map((g) => `${g.code}: ${g.bulls} bulls ${g.cows} cows`).join(', '));
      const all = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0')).filter(isCode);
      console.log(all.filter((x) => seen.every((g) => { const t = score(g.code, x); return t.bulls === g.bulls && t.cows === g.cows; })).join(' '));
    },
  },
});
