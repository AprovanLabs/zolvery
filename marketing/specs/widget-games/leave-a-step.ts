import { widgetVideo, type MiniStep } from 'kit';
import { reachedTop } from 'repo/games/leave-a-step/rules';

const up = (s: any, m: any) => s.levels[m[1].to] - s.levels[m[1].from];
const show = (e: MiniStep) => `${e.a.levels[e.move[1].from]}>${e.a.levels[e.move[1].to]}` + e.replies!.map((r) => ` / ${e.mid.levels[r.move[1].from]}>${e.mid.levels[r.move[1].to]}`).join('');

export default widgetVideo({
  concept: 'friends',
  hook: 'Use the step your friend just left behind',
  caption: 'Each square rises when someone steps off it. Race a friend to the fourth level from your home screen.',
  caps: ['Climb up to the third level', 'Theo leaves a fourth level behind him', 'Step onto it in the app to win'],
  seed: 3,
  tap: (e) => `[data-cell="${e.move[1].to}"]`,
  find: {
    // You climb, the friend takes the step you left, and you win on the step they left.
    best: (g) => g.search(2, ([a, b]) => {
      const r = a.replies![0]?.move;
      return r && b.won && reachedTop(b.b) && b.move[1].to === r[1].from && up(b.a, b.move) === 1 ? 1 + (r[1].to === a.move[1].from ? 4 : 0) + Math.max(0, up(a.a, a.move)) * 2 + Math.max(0, up(a.mid, r)) : 0;
    }, { seeds: 150, show }),
  },
});
