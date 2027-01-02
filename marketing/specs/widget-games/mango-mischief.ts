import { widgetVideo, type MiniStep } from 'kit';
import { snatch, tally } from 'repo/games/mango-mischief/stall';

const solve = (s: any) => (s.picks.length < s.best.length ? ['take', s.best[s.picks.length]] : ['keep']);
/** What a pick gains over the monkey. */
const gain = (e: MiniStep) => { const t = tally(e.a.stall, e.a.picks), j = snatch(t.left, e.move[1]); return t.left[e.move[1]] - (j < 0 ? 0 : t.left[j]); };
const alone = (e: MiniStep) => snatch(tally(e.a.stall, e.a.picks).left, e.move[1]) < 0;
const lead = (s: any) => { const t = tally(s.stall, s.picks); return t.score - t.lost; };

export default widgetVideo({
  concept: 'home',
  hook: 'Catch up to the monkey stealing mangoes',
  caption: 'A monkey snatches the best mango beside each one you pick. Plan ahead to come out on top.',
  caps: ['The monkey grabs a mango beside yours', 'Play a move of something else', 'Finish with more than the monkey'],
  seed: 69, at: 4, n: [3, 1, 3], other: 'island-bridges',
  choose: solve,
  find: {
    // Behind the monkey, then three picks that turn it around.
    best: (g) => g.search(6, (w) => (w[5].won && lead(w[0].a) < 0 && w.slice(0, 3).every((e) => gain(e) > 0 && !alone(e)) && lead(w[2].b) > 0 ? -lead(w[0].a) + lead(w[2].b) + (alone(w[3]) ? 6 : 0) : 0),
      { seeds: 100, pick: solve, show: (e) => e.after.frame.shown.prompt }),
  },
});
