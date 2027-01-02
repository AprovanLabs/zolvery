import { widgetVideo, type MiniStep } from 'kit';
import { acts, charge, eaten, joined, stand } from 'repo/games/cabbage-watch/garden';

const danger = (s: any) => eaten(charge(s, stand(s, s.steps)));
const edit = (keep: number, ...more: any[]) => ['step', [[keep, more]]];

/** Follows the solution one tap at a time: a walk, then the nudge from there. */
function solve(s: any) {
  const n = s.steps.length, mine = joined(s.steps), want = acts(s.solution), prev = mine.at(-1);
  const same = (a: any, b: any) => a.join() === b.join();
  if (prev && !same(prev, want[mine.length - 1])) return edit(n, want[mine.length - 1]);
  const next = want[mine.length];
  if (!next) return edit(n, 'go');
  return edit(n, next[1] === stand(s, s.steps).gardeners[next[0]] ? next : [next[0], next[1], -1]);
}
const nudge = (e: MiniStep) => Array.isArray(e.move[1][0][1][0]) && e.move[1][0][1][0][2] >= 0;
const show = (e: MiniStep) => `${nudge(e) ? 'nudge' : 'walk'} ${danger(e.a)}>${danger(e.b)}`;

export default widgetVideo({
  concept: 'home',
  hook: 'Save the cabbages without opening an app',
  caption: 'The goats are loose again. Move your gardeners and nudge goats aside to keep the cabbages safe.',
  caps: ['Walk over and nudge a goat aside', 'Take a quick break for another puzzle', 'Back to the garden to save the last one'],
  seed: 3, at: 1, n: [2, 1, 3], other: 'star-battle',
  choose: solve,
  find: {
    best: (g) => g.search(5, (w) => (w[4].won && nudge(w[1]) && nudge(w[3]) && danger(w[1].b) < danger(w[0].a) ? danger(w[0].a) - danger(w[1].b) + danger(w[2].a) : 0), { seeds: 100, pick: solve, show }),
  },
});
