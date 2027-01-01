import { readdirSync, readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';

const dir = `${REPO}/games/past-the-obvious/data/days`;
const all: any[] = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));

/** Opens with the safe answer given, then types a rarer one. */
function round(ask: string, safe: string, bold: string): Take {
  const p = all.find((x) => x.ask === ask);
  if (!p) throw new Error(`no prompt ${ask}`);
  return {
    open: { content: [p, ...all.filter((x) => x !== p).slice(0, 4)], replay: [{ seat: 0, move: ['answer', safe] }], w: 430, h: 600, dpr: 2.4, speed: 'normal', css: '.past-the-obvious.z-board{padding:12px!important;gap:14px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.z-controls,.o-head p{display:none!important}.o-head{min-height:80px!important}' },
    async setup(c) {
      await c.skip(600);
      await c.around(['.o-head', '.o-play'], 12, 60, true);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      await c.click('.o-form input');
      for (const ch of bold) { await c.key(ch); c.cue('tap', 0.35); await c.rec(0.1); }
      await c.rec(0.3);
      await c.click('.o-form button');
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('answer not taken');
      if (!(await c.state()).done[0].bold) throw new Error('answer missed');
      c.cue('win', 0.6);
      await c.rec(2.6);
    },
  };
}

export default video({
  hook: 'Brazil is too obvious. Name another',
  caption: 'Lock in a safe answer first, then try a bolder one. You keep whichever scores more.',
  takes: {
    a: round('Name a country in South America', 'Brazil', 'Suriname'),
    b: round("Name one of Santa's reindeer", 'Rudolph', 'Donner'),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Rarer countries score more', cap: 'Suriname is one of the rarest picks' },
    { take: 'b', from: 'go-0.1', to: 'end', head: "Which reindeer beats Rudolph?", say: 'Rarer reindeer score more', cap: 'Donner is the least expected reindeer' },
  ],
});
