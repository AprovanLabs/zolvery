import { video, type Take, drag } from 'kit';
import * as H from 'repo/games/scoop-and-spill/hill';

/** Makes every scoop but the last, then drags the last one. */
function hill(seed: number, level: string, last: H.Scoop): Take {
  return {
    open: { seed, settings: { level }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      const pre = st.solution.slice(0, -1);
      return pre.length ? { replay: [{ seat: 0, move: ['step', [[0, pre]]] }] } : {};
    },
    async setup(c) { await c.skip(600); await c.fit('.z-cells', 10); },
    async play(c) {
      await c.rec(0.25);
      const pts = await Promise.all(last.map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
      await drag(c, pts, 0.8, { hold: 0.15, end: 0.25 });
      await c.recUntil(c.over, 1);
      await c.rec(2.0);
    },
  };
}

export default video({
  hook: 'Dig a way for the stream to reach the field',
  caption: 'Move scoops of earth to steer a stream downhill to every field and away from the cottages.',
  takes: { a: hill(24, 'easy', [10, 8]), b: hill(32, 'easy', [14, 10]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Water only flows level or downhill', cap: 'Lower the square just above the field' },
    { take: 'b', from: 0, to: 'end', head: 'One scoop has to fix both problems', say: 'Where do you dig, and where pile?', cap: 'Dig by the field, dam by the cottage' },
  ],
  find: {
    // Last scoops that visibly open a channel or dam a cottage.
    async last(s, level = 'easy') {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 120; seed++) {
        const st = (await s.start({ seed, settings: { level } })).state;
        const key = H.write(st);
        if (seen.has(key)) continue;
        seen.add(key);
        const pre = st.solution.slice(0, -1), now = H.heightsAfter(st, pre), wet = H.wetness(now, st.spring);
        const dry = st.fields.filter((i: number) => !wet[i]), flood = st.cottages.filter((i: number) => wet[i]);
        const wins: H.Scoop[] = [];
        for (const a of H.g.cells) for (const b of H.g.cells) {
          if (a === b || H.cantDig(st, now, a) || H.cantFill(st, now, b)) continue;
          const nx = now.slice(); nx[a]--; nx[b]++;
          if (!H.troubles(st, H.wetness(nx, st.spring))) wins.push([a, b]);
        }
        if (!wins.length) continue;
        const froms = new Set(wins.map((w) => w[0])), tos = new Set(wins.map((w) => w[1]));
        const w = wins.slice().sort((x, y) => H.apart(...x) - H.apart(...y))[0];
        const nx = now.slice(); nx[w[0]]--; nx[w[1]]++;
        const after = H.wetness(nx, st.spring);
        let fresh = 0, gone = 0;
        for (const i of H.g.cells) { if (after[i] && !wet[i]) fresh++; if (!after[i] && wet[i]) gone++; }
        const nearF = dry.some((f: number) => H.NEAR[f].includes(w[0])), nearC = flood.some((f: number) => H.NEAR[f].includes(w[1]));
        console.log(seed, 'n', st.solution.length, 'dry', dry.length, 'flood', flood.length, 'wins', wins.length, 'froms', froms.size, 'tos', tos.size, 'mv', w.join(','), 'd', H.apart(...w), '+', fresh, '-', gone, nearF ? 'F' : '', nearC ? 'C' : '');
      }
    },
  },
});
