import { readdirSync, readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';

const dir = `${REPO}/games/rough-guess/data/days`;
const all: any[] = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));

/** Each bound is digits, optionally followed by a scale button such as "4 million". */
function round(ask: string, bounds: [string, string]): Take {
  const q = all.find((x) => x.ask === ask);
  if (!q) throw new Error(`no question ${ask}`);
  const scaled = bounds[0].includes(' ');
  return {
    open: { content: [q, ...all.filter((x) => x !== q).slice(0, 4)], w: 400, h: 600, dpr: 2.4, speed: 'normal', css: `.rough-guess.z-board{padding:12px!important;gap:14px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.r-work,.z-status:not([data-tone]),.r-reveal ~ .z-controls .z-toolbar${scaled ? '' : ',.r-scales'}{display:none!important}.rough-guess .r-ask{min-height:110px!important}.r-entry,.r-reveal{min-height:180px;align-content:center}.z-controls{min-height:0!important}` },
    async setup(c) {
      await c.skip(600);
      c.setClip(await c.between('.r-ask', '.z-controls', 12, true));
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      for (const [i, b] of bounds.entries()) {
        const [n, scale] = b.split(' ');
        await c.click(c.loc('.r-bound input').nth(i));
        for (const d of n) { await c.key(d); c.cue('tap', 0.4); await c.rec(0.15); }
        if (scale) { await c.rec(0.1); await c.click(c.loc('.r-scales button').filter({ hasText: scale })); }
        await c.rec(0.2);
      }
      await c.rec(0.2);
      await c.click(c.btn('Lock in range'));
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('range not taken');
      c.cue('win', 0.6);
      await c.rec(2.4);
    },
  };
}

export default video({
  hook: 'How many days is a million seconds?',
  caption: 'Catch the answer between a low and a high guess. The narrower your range, the more you score.',
  takes: {
    a: round('How many days does it take for a million seconds to pass?', ['10', '20']),
    b: round('About how many times do you blink in a year?', ['3 million', '8 million']),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Pick a low and a high guess', cap: 'Each day holds 86,400 seconds' },
    { take: 'b', from: 'go-0.1', to: 'end', head: 'How many times do you blink in a year?', say: 'Pick a low and a high guess', cap: "That's about 17 blinks every minute" },
  ],
});
