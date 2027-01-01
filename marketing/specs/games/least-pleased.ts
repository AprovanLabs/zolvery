import { video, type Take } from 'kit';
import * as I from 'repo/games/least-pleased/island';

const level = { level: 'easy' };
const name = (s: any, k: number) => I.ANIMALS[s.cast[k]].name.toLowerCase();
const put = (own: number[], i: number, k: number) => own.map((o, j) => (j === i ? k : o));
const after = (s: any, own: number[], k: number, i: number) => I.give(s, own, k, i) as number[];
const parcels = (s: any): number[] => s.best.map((_: number, i: number) => i).filter((i: number) => !s.homes.includes(i));
const tell = (s: any, own: number[]) => I.totals(s, own).map((v, k) => `${name(s, k)} ${v}`).join(', ');

/** Shares the island the best way except for parcel `i`, which starts with `held`, then gives it to its owner. */
function round(seed: number, i: number, held: number, shown: number): Take {
  let to = 0;
  return {
    open: { seed, settings: level, w: 460, h: 760, room: 560, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      to = st.best[i];
      return { patch: { own: put(st.best, i, held) } };
    },
    crop: ['.lp-cast', '.lp-map'], pad: 10,
    async setup(c) {
      await c.skip(400);
      await c.key(String(shown + 1));
      await c.skip(500);
    },
    async play(c) {
      await c.rec(0.3);
      if (to !== shown) { await c.click(c.loc('.lp-cast > *').nth(to)); await c.rec(0.8); }
      await c.click(`[data-parcel="${i}"]`);
      c.mark('given');
      await c.rec(to !== shown ? 1.6 : 2.2);
    },
  };
}

export default video({
  hook: 'Your score is the lowest of the three totals',
  caption: 'Share an island among three animals. Your score is the total of the least happy one.',
  takes: { a: round(38, 8, -1, 1), b: round(39, 0, 1, 2) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Who gets it? Worth 1 to the bear', cap: 'The bear. 6 + 1 lifts the score to 7', sfx: [['given+0.2', 'good', 0.6]] },
    { take: 'b', from: 0, to: 'end', head: 'Woods are worth 1 to the duck and the goat', say: 'Which woods should the fox take?', cap: "The goat's, since it can spare a point", sfx: [['given+0.2', 'good', 0.6]] },
  ],
  find: {
    // One parcel left between two animals. The one ahead loves it, but only the one behind raises the score.
    async last(s) {
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed, settings: level })).state;
        for (const i of parcels(st)) {
          const own = put(st.best, i, -1), to = st.best[i], t = I.totals(st, own);
          const rivals = [0, 1, 2].filter((k) => k !== to && I.reaches(st, own, k, i)), k = rivals[0];
          if (rivals.length !== 1 || I.value(st, to, i) !== 1 || I.value(st, k, i) !== 3 || t[k] - t[to] < 3) continue;
          console.log(seed, I.LANDS[st.land[i]], i, `shown ${k}`, tell(st, own), '->', tell(st, st.best));
        }
      }
    },
    // The animal behind can take the same kind of land from either neighbor, at the same cost, and only one can spare it.
    async trade(s) {
      for (let seed = 1; seed <= 300; seed++) {
        const st = (await s.start({ seed, settings: level })).state;
        for (const i of parcels(st)) {
          const to = st.best[i];
          for (const k of new Set<number>(st.near[i].map((j: number) => st.best[j]))) {
            if (k === to || !I.value(st, k, i) || I.value(st, to, i) < 3) continue;
            const own = put(st.best, i, k), now = I.score(st, own);
            const opts = parcels(st).filter((j) => j !== i && own[j] !== to && I.reaches(st, own, to, j));
            if (opts.some((j) => I.score(st, after(st, own, to, j)) > now || I.left(after(st, own, to, j)))) continue;
            if (!opts.some((j) => own[j] !== k && st.land[j] === st.land[i] && I.value(st, own[j], j) === I.value(st, k, i))) continue;
            console.log(seed, I.LANDS[st.land[i]], i, `held ${k}, shown ${to}`, tell(st, own), '->', tell(st, st.best), 'others', opts.map((j) => `${I.LANDS[st.land[j]]} of ${name(st, own[j])}`).join(', '));
          }
        }
      }
    },
  },
});
