import { video, type Take, type Cap } from 'kit';
import { game } from 'repo/games/foosball/game';
import { versus, contextOf } from 'repo/packages/kit/src/realtime/sim';
import { startOf } from 'repo/packages/kit/src/realtime/tape';

/** Finds the live run inside the game's view. */
const reach = (c: Cap) => c.fev(() => {
  const el: any = [...document.querySelectorAll('*')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactFiber')));
  for (let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))!]; f; f = f.return) {
    const v = f.memoizedProps?.value;
    if (v && typeof v.tick === 'function') { (window as any).run = v; return; }
  }
  throw new Error('no run');
});

/** Films the play leading up to step `at` of a seeded match. `scores` and `clock` (seconds) set what is shown. */
function play(seed: number, at: number, o: { lead?: number; tail?: number; scores?: number[]; clock?: number } = {}): Take {
  const { lead = 3, tail = 1.3 } = o;
  return {
    open: { seed, w: 480, h: 860, dpr: 2.4, autopilot: 'hard', level: 'easy' },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev(([to, scores, clock]: any) => {
        const r = (window as any).run;
        while (r.step < to && r.tick());
        if (scores) r.state.scores = scores;
        if (clock) r.state.clock = clock * 60;
        // Keep the last call on screen after a winning point.
        r.many.delay(3000); r.many.delay = () => {};
      }, [at - Math.round(lead * 60) - 12, o.scores, o.clock]);
      await c.skip(200);
    },
    async play(c) {
      const was = await c.fev(() => (window as any).run.state.scores[0]);
      await c.recUntil(() => c.fev((was) => (window as any).run.state.scores[0] > was, was), lead + 1);
      c.mark('score');
      await c.rec(tail);
    },
  };
}

/** Runs seeded matches offline and reports each point Maya scores. */
async function scan(s: any, count: number, tell: (seed: number, step: number, st: any, past: any[]) => void) {
  for (let seed = 1; seed <= count; seed++) {
    const m = await s.start({ seed, level: 'easy' });
    const v = versus(game as any, contextOf(m, m.content), startOf(m), structuredClone(m.state), ['hard', 'easy']);
    const past: any[] = [];
    while (!v.sim.result) {
      past.push(structuredClone(v.sim.state));
      if (past.length > 180) past.shift();
      v.tick();
      if (v.sim.state.scores[0] > past[past.length - 1].scores[0]) tell(seed, v.sim.step, v.sim.state, past);
    }
  }
}

const view = { from: 0.1, to: 'end', crop: [0, 0, 1, 0.72] as [number, number, number, number] };

export default video({
  hook: 'Slide your rods to meet the ball',
  caption: 'Foosball for two. Hold the ball too long and your player shoots on their own.',
  takes: {
    a: play(4, 439, { scores: [1, 0] }),
    b: play(3, 3008, { scores: [2, 1], clock: 75 }),
    c: play(4, 1457, { scores: [4, 3], tail: 1.5, clock: 40 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Pass up the table to your forwards' },
    { take: 'b', ...view, cap: 'Angle your shot past the goalkeeper' },
    { take: 'c', ...view, cap: 'Win with a one-touch shot off the pass' },
  ],
  find: {
    goals: (s, count = '6') => scan(s, +count, (seed, step, st, past) => {
      if (past.some((p) => p.phase !== 'play' || p.ball.x < 380)) return;
      const path: string[] = [];
      for (const { ball: b } of past) {
        const k = b.has >= 0 ? 'rod' + Math.floor(b.has / 8) : b.flight || '-';
        if (path[path.length - 1] !== k) path.push(k);
      }
      console.log(seed, step, st.call, st.scores.join('-'), path.join(' '), 'bend', Math.round(past[past.length - 1].ball.vy));
    }),
  },
});
