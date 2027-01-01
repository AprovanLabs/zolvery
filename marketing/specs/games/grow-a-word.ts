import { readFileSync } from 'node:fs';
import { video, REPO } from 'kit';

// Seed letters FIR, goal 33.
const content = JSON.parse(readFileSync(`${REPO}/games/grow-a-word/data/020.json`, 'utf8'));
const WORDS = ['campfire', 'fireplace', 'firecracker'];
const LEN = 4.6;

export default video({
  hook: 'How long a word can you grow around FIR?',
  caption: 'Every word has to keep the same few letters together, and each letter in it is worth a point.',
  takes: {
    main: {
      open: { content, patch: { words: ['bonfire'] }, w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.grow.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-keys+.z-controls{display:none!important}.z-controls{min-height:0!important}' },
      async setup(c) {
        await c.skip(600);
        c.setClip(await c.between('.z-stats', '.z-keys', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        for (const [k, w] of WORDS.entries()) {
          c.mark('s' + k);
          await c.rec(0.2);
          for (const l of w) { await c.click(`.z-key[aria-label="${l.toUpperCase()}"]`); await c.rec(2.3 / w.length); }
          await c.rec(0.35);
          await c.click('.z-key[data-primary]');
          if (!(await c.until(async () => (await c.state()).words.includes(w), 3000))) throw new Error(`${w} not played`);
          const left = LEN - (c.n - c.marks['s' + k]) / 30;
          if (left > 0) await c.rec(left);
        }
        if (!(await c.obs()).result?.winners?.length) throw new Error('goal missed');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'Keep FIR together inside your word' },
    { from: 's1', to: 's2', cap: 'FIREPLACE is worth 9 points' },
    { from: 's2', to: 'end', cap: 'FIRECRACKER takes you past the goal' },
  ],
});
