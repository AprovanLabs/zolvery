import { readdirSync, readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';

const dir = `${REPO}/games/name-the-year/data/days`;
const all: any[] = readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));

function round(event: string, guess: number): Take {
  const e = all.find((x) => x.event === event);
  if (!e) throw new Error(`no event ${event}`);
  return {
    open: { content: [e, ...all.filter((x) => x !== e).slice(0, 4)], w: 400, h: 600, dpr: 2.4, speed: 'normal', css: '.name-the-year.z-board{padding:12px!important;gap:12px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.z-status:not([data-tone]),.y-reveal ~ .z-controls .z-toolbar{display:none!important}.name-the-year .y-event{min-height:84px!important}.y-ask,.y-reveal{min-height:200px;align-content:center}.z-controls{min-height:0!important}' },
    async setup(c) {
      await c.skip(600);
      c.setClip(await c.between('.y-event', '.z-controls', 12, true));
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      for (const d of String(guess)) {
        await c.click(`.z-key[aria-label="${d}"]`, { dom: true });
        await c.rec(0.18);
      }
      await c.rec(0.25);
      await c.click(c.btn(`Guess ${guess}`));
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('guess not taken');
      c.cue(guess === e.year ? 'win' : 'good', 0.7);
      await c.rec(2.6);
    },
  };
}

export default video({
  hook: 'When did the first satellite launch?',
  caption: 'Guess the year of five moments in history. Older events forgive a bigger miss.',
  takes: {
    a: round('Sputnik 1 becomes the first artificial satellite', 1960),
    b: round('The Berlin Wall falls', 1989),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Guess the year', cap: '1957, 12 years before the Moon landing' },
    { take: 'b', from: 'go-0.1', to: 'end', head: 'What year did the Berlin Wall fall?', say: 'Guess the year', cap: '1989, just before Germany reunited' },
  ],
});
