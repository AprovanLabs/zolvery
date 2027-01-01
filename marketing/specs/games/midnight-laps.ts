import { video, type Take } from 'kit';
import * as L from 'repo/games/midnight-laps/laps';

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * One look has missed, so two sets of tracks show. Each animal still in play
 * could be in only one spot, and the headline names the animal.
 * `back` lists how far behind the animal the two tracks lie.
 */
function night(path: number, who: number, start: number, way: 1 | -1, back: [number, number]): Take {
  const p = L.PATHS[path], n = p.length;
  const runner = { who, start, way };
  const [first, miss] = back.map((b) => { const spot = mod(start - way * b, n); return { spot, t: 0, age: L.tracks(runner, n, 0, spot) }; });
  const here = L.where(runner, n, 1);
  return {
    open: { w: 460, h: 700, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      return { patch: { rounds: [{ path, runner, first }, ...st.rounds.slice(1)], looks: [[miss], [], []] } };
    },
    crop: ['.l-cast', '.z-cells'],
    pad: 12,
    async play(c) {
      await c.rec(0.25);
      await c.click(c.loc('.l-cast button').nth(who));
      c.cue('knockLight', 0.6);
      await c.rec(1.0);
      c.mark('catch');
      await c.click(c.loc(`[data-cell="${p[here]}"]`));
      await c.rec(1.9);
      if (!(await c.state()).looks[0][1]) throw new Error('the look missed the path');
    },
  };
}

export default video({
  hook: 'Tortoise: one step a turn. Tracks: turns ago',
  caption: 'Read the tracks on a garden path to work out which animal is circling it and where it is now.',
  takes: {
    a: night(0, 0, 4, 1, [2, 1]),
    b: night(5, 1, 10, -1, [3, 2]),
  },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where is the tortoise now?', cap: 'Two steps on, two turns after the 2' },
    { take: 'b', from: 0, to: 'end', head: 'Cat: two steps a turn. Tracks: turns ago', say: 'Where is the cat now?', cap: 'Two turns after the 2, four steps along' },
  ],
});
