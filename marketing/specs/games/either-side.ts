import { readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';
import { best, readTopics, type Round } from 'repo/games/either-side/rounds';

const topics = readTopics(readFileSync(`${REPO}/games/either-side/facts.txt`, 'utf8'));

function make(id: string, target: number, names: string[]): Round {
  const t = topics.find((x) => x.id === id)!;
  const facts = names.map((n) => {
    const f = t.facts.find((x) => x.name === n);
    if (!f) throw new Error(`no fact ${n}`);
    return f;
  });
  return { topic: t.name, prompt: t.prompt, unit: t.unit, target, facts };
}

function round(r: Round): Take {
  return {
    open: { daily: true, content: [r, r, r, r, r], w: 420, h: 640, dpr: 2.4, speed: 'normal', css: '.either-side.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.z-controls,.z-heading p{display:none!important}.either-side .z-heading{min-height:0!important}' },
    async setup(c) {
      await c.skip(600);
      await c.around(['.z-heading', '.e-list'], 12, 30, true);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      for (const i of best(r)) {
        await c.click(c.loc('button.e-row').nth(i));
        c.cue('place', 0.7);
        await c.rec(0.45);
      }
      await c.rec(0.2);
      await c.loc('.z-controls button').first().evaluate((e: any) => e.click());
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('pair not taken');
      c.cue('win', 0.6);
      await c.rec(2.6);
    },
  };
}

export default video({
  hook: 'Which two films are closest to 2000?',
  caption: 'Trap the target between two answers. Each answer left in between your picks costs 20 points.',
  takes: {
    a: round(make('films', 2000, ['Shrek', 'Jaws', 'Titanic', 'Frozen', 'Avatar', 'Home Alone'])),
    b: round(make('towers', 250, ['Burj Khalifa', 'Leaning Tower of Pisa', 'Eiffel Tower', 'Washington Monument', 'Willis Tower', 'Big Ben'])),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Pick one before and one after', cap: 'Titanic is from 1997, Shrek from 2001' },
    { take: 'b', from: 'go-0.1', to: 'end', head: 'Which two are closest to 250 meters?', say: 'Pick one shorter and one taller', cap: 'Washington 169 m, Eiffel Tower 330 m' },
  ],
});
