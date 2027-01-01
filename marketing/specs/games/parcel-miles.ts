import { video, type Take } from 'kit';
import * as P from 'repo/games/parcel-miles/post';

/** Sends every parcel but those of the houses in `left`, then sends those. */
function town(seed: number, left: number[]): Take {
  let st: any, all: P.Route[][];
  return {
    open: { seed, settings: { level: 'medium' }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      all = P.routes(st);
      const fills = st.houses.flatMap((i: number, h: number) => (left.includes(h) ? [] : [[i, st.solution[i]]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(400);
      // Hold the first sender so its choices and their miles show during the countdown.
      await c.click(c.loc(`[data-cell="${st.houses[left[0]]}"]`), { mark: false });
      await c.skip(500);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      const at = (h: number) => c.loc(`[data-cell="${st.houses[h]}"]`);
      await c.rec(0.3);
      for (const [k, h] of left.entries()) {
        if (k) { await c.click(at(h)); await c.rec(0.6); }
        const r = P.routeOf(all, h, st.solution[st.houses[h]])!;
        await c.click(at(r.to));
        await c.rec(0.6);
      }
      await c.recUntil(c.over, 1);
      await c.rec(left.length > 1 ? 1.1 : 2.2);
    },
  };
}

export default video({
  hook: 'Where does the last parcel go?',
  caption: 'Each house sends one parcel. The number on a house adds up the miles of every parcel it receives.',
  takes: { a: town(188, [6]), b: town(75, [5, 6]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Each number counts miles received', cap: 'Four miles to the house marked 4' },
    { take: 'b', from: 0, to: 'end', head: 'Two parcels left to deliver', say: 'Where do those parcels go?', cap: 'Four miles plus two miles makes 6' },
  ],
  find: {
    // Last parcels with several choices and no swapped parcels, sent to a numbered house.
    async last(s) {
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed, settings: { level: 'medium' } })).state;
        const all = P.routes(st);
        const sol = st.houses.map((i: number, h: number) => P.routeOf(all, h, st.solution[i])!);
        sol.forEach((r: P.Route, h: number) => {
          const clue = st.clues[r.to];
          if (clue < 0 || all[h].length < 3 || r.far < 2 || all[h].some((x) => st.clues[x.to] < 0)) return;
          if (all[h].some((x) => sol[x.to].to === h)) return;
          const others = sol.flatMap((x: P.Route, k: number) => (k !== h && x.to === r.to ? [`${k}:${x.far}`] : []));
          console.log(seed, 'h', h, 'far', r.far, 'clue', clue, 'with', others.join(' ') || '-', 'opts', all[h].map((x) => x.far).join('/'));
        });
      }
    },
  },
});
