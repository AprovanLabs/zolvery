import { video, type Take, type Cap } from 'kit';
import * as C from 'repo/games/cabbage-watch/garden';
const { acts, stand } = C;

/** Sets up an easy garden with one move left. `pnpm marketing tool find cabbage-watch last` finds seeds. */
function garden(seed: number): Take {
  let st: any, a: any[];
  const act = async (c: Cap, k: number, live: boolean) => {
    const cells = c.loc('[data-cell]');
    const [who, dest, goat] = a[k];
    const s = stand(st, a.slice(0, k));
    const tap = async (i: number, t: number) => { await c.click(cells.nth(i), { mark: live }); await (live ? c.rec(t) : c.skip(t * 1000)); };
    await tap(s.gardeners[who], 0.55);
    if (dest !== s.gardeners[who]) await tap(dest, 0.7);
    if (goat >= 0) { if (live) c.mark('nudge'); await tap(s.goats[goat], 0.6); }
    await c.key('Escape');
    await c.fev(() => (document.activeElement as any)?.blur?.());
  };
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 640, dpr: 2.4, speed: 'normal' },
    async setup(c) {
      st = await c.state(); a = acts(st.solution);
      for (let k = 0; k < a.length - 1; k++) await act(c, k, false);
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      await act(c, a.length - 1, true);
      await c.rec(0.3);
      c.mark('charge');
      await c.key('g');
      await c.rec(3.0);
    },
  };
}

export default video({
  hook: 'One move saves both cabbages',
  caption: 'Did you spot it before the timer ran out? There is a new garden every day.',
  takes: { a: garden(213), b: garden(154) },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end-0.6', say: 'Where does the gardener go?', cap: 'Stop one goat and it blocks the other' },
    { take: 'b', from: 'go-0.1', to: 'end-0.6', head: 'This time, push a goat', say: 'Which goat needs a nudge?', cap: 'Push it aside and block the other goat' },
  ],
  find: {
    async last(s) {
      const d = (x: number, y: number) => Math.abs(C.g.row(x) - C.g.row(y)) + Math.abs(C.g.col(x) - C.g.col(y));
      for (let seed = 1; seed <= 300; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const a = C.acts(st.solution);
        const pre = a.slice(0, -1), [who, to, goat] = a[a.length - 1];
        const b = C.stand(st, pre), r0 = C.charge(st, b), r1 = C.charge(st, C.stand(st, a));
        const l1 = r1.reduce((n, c) => n + d(c.from, c.to), 0);
        if (C.eaten(r0) < 2 || l1 < 8 || d(b.gardeners[who], to) < 2) continue;
        let ways = 0;
        for (const t of C.reach(st, b, who).keys()) for (const gt of [-1, ...C.nudgeable(st, b, who, t)]) if (!C.eaten(C.charge(st, C.stand(st, [...pre, [who, t, gt]])))) ways++;
        if (ways <= 2) console.log(seed, 'eaten', C.eaten(r0), 'run', l1, 'ways', ways, goat >= 0 ? 'nudge' : 'block', JSON.stringify(a));
      }
    },
    async gardens(s, arg) {
      for (let seed = 1; seed <= 120; seed++) {
        const st = (await s.start({ seed, settings: { level: arg ?? 'easy' } })).state;
        const a = C.acts(st.solution);
        const d = (x: number, y: number) => Math.abs(C.g.row(x) - C.g.row(y)) + Math.abs(C.g.col(x) - C.g.col(y));
        const r0 = C.charge(st, C.stand(st)), r1 = C.charge(st, C.stand(st, a));
        const l0 = r0.reduce((n, c) => n + d(c.from, c.to), 0), l1 = r1.reduce((n, c) => n + d(c.from, c.to), 0);
        if (C.eaten(r0) >= 2 && l1 >= 6) console.log(seed, 'eaten', C.eaten(r0), 'l0', l0, 'l1', l1, 'acts', JSON.stringify(a), 'goats', st.faces.length);
      }
    },
    async show(s, arg) {
      const st = (await s.start({ seed: +arg, settings: { level: 'easy' } })).state;
      const a = C.acts(st.solution), b = C.stand(st, a.slice(0, -1)), e = C.stand(st, a);
      console.log(JSON.stringify({ a, faces: st.faces, before: b, after: e, r0: C.charge(st, b), r1: C.charge(st, e) }));
    },
  },
});
