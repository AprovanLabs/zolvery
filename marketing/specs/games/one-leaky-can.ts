import { video, type Take, drag } from 'kit';
import * as G from 'repo/games/one-leaky-can/garden';

/** Walks all but the last `left` steps of the best route, then drags the can the rest of the way. */
function garden(seed: number, left: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['walk', st.best.slice(0, -left)] }] };
    },
    async setup(c) { await c.skip(500); await c.around(['.z-stats', '.z-cells'], 10); },
    async play(c) {
      const path = st.best.slice(-left - 1);
      await c.rec(0.25);
      await drag(c, await Promise.all(path.map((i: number) => c.mid(c.loc(`[data-cell="${i}"]`)))), 0.4 * left, { hold: 0.1 });
      await c.rec(1.5);
      const now = await c.state();
      if (now.steps.join() !== st.best.join()) throw new Error('the walk went astray: ' + now.steps);
    },
  };
}

/** The best score any walk from here can reach, and how many first steps allow it. */
function best(st: any, steps: number[]): number {
  const opts = G.ahead(st, steps);
  return Math.max(G.walk(st, steps).score, ...opts.map((i) => best(st, [...steps, i])));
}

export default video({
  hook: 'Four drops left in this leaky can',
  caption: 'Every step drips once. Give a flower exactly the drops it needs, because one extra drop floods it.',
  takes: { a: garden(6, 4), b: garden(4, 4) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which way should you walk?', cap: 'Loop around and three flowers bloom' },
    { take: 'b', from: 0, to: 'end', head: 'An extra drop floods a flower in bloom', say: 'Where do the last four drops go?', cap: 'Skip the bloom and water the other two' },
  ],
  find: {
    // Endings where one first step alone reaches the best score.
    async ends(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        if (st.best.length !== st.drops) continue;
        for (const left of [3, 4, 5]) {
          const pre = st.best.slice(0, -left), w = G.walk(st, pre), end = G.walk(st, st.best);
          const opts = G.ahead(st, pre);
          if (opts.length < 2 || end.score - w.score < 3) continue;
          const sc = opts.map((i) => best(st, [...pre, i]));
          if (sc.filter((x) => x === end.score).length !== 1) continue;
          const rest: number[] = st.best.slice(-left);
          if (st.bed[rest[left - 1]] <= 0) continue;
          const loop = rest.some((i) => st.bed[i] > 1 && w.wet[i] > 0);
          const trap = opts.some((i) => st.bed[i] > 0 && w.wet[i] === st.bed[i]);
          if (!loop && !trap) continue;
          console.log(seed, left, loop ? 'loop' : '', trap ? 'trap' : '', 'gain', end.score - w.score, 'blooms', end.blooms - w.blooms, 'scores', sc.join('/'), 'rest', rest.map((i) => `${i}:${st.bed[i]}/${w.wet[i]}`).join(' '));
        }
      }
    },
  },
});
