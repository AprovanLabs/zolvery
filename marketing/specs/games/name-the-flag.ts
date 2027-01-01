import { readdirSync, readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';

const dir = `${REPO}/games/name-the-flag/data/continents`;
const all: any[] = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).flat());
const flag = (code: string) => all.find((f) => f.code === code) ?? (() => { throw new Error(`no flag ${code}`); })();

function round(code: string, typed: string): Take {
  const f = flag(code);
  return {
    open: { content: [f, ...['jp', 'ca', 'ke', 'se'].map(flag)], w: 400, h: 640, dpr: 2.4, speed: 'normal', css: '.flags.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.f-clues,.z-controls{display:none!important}.f-below{min-height:100px!important}.f-options{min-height:40px!important}' },
    async setup(c) {
      await c.until(() => c.loc('.f-flag img').count(), 5000);
      await c.skip(800);
      c.setClip(await c.between('.f-flag', '.f-below', 12, true));
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      await c.click('.f-entry input');
      for (const ch of typed) { await c.key(ch); c.cue('tap', 0.4); await c.rec(0.16); }
      await c.rec(0.4);
      await c.click(c.loc('.f-options [role="option"]').filter({ hasText: new RegExp(`^${f.name}$`) }).first());
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('guess not taken');
      c.cue('good', 0.7);
      await c.rec(2.2);
    },
  };
}

export default video({
  hook: 'Whose flag is this?',
  caption: 'You get three tries per flag, and the flags get harder as you go.',
  takes: { a: round('hr', 'croa'), b: round('lb', 'leba') },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Name the country', cap: "Croatia's shield is a checkerboard" },
    { take: 'b', from: 'go-0.1', to: 'end', head: 'Which country flies a cedar tree?', say: 'Name the country', cap: 'The cedar is the emblem of Lebanon' },
  ],
});
