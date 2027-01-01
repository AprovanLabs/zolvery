import { video, type Take, type Cap } from 'kit';
import { game } from 'repo/games/paddle-rally/game';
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

/** Films the play leading up to step `at` of a seeded match. `scores` sets the score shown. */
function play(seed: number, at: number, o: { lead?: number; tail?: number; scores?: number[] } = {}): Take {
  const { lead = 3, tail = 1.3 } = o;
  return {
    open: { seed, w: 480, h: 860, dpr: 2.4, autopilot: 'hard', level: 'medium' },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev(([to, scores]: any) => {
        const r = (window as any).run;
        while (r.step < to && r.tick());
        if (scores) r.state.scores = scores;
        // Keep the last call on screen after a winning point.
        r.many.delay(3000); r.many.delay = () => {};
      }, [at - Math.round(lead * 60) - 12, o.scores]);
      await c.skip(200);
    },
    async play(c) {
      const was = await c.fev(() => (window as any).run.state.scores[0]);
      // The game is silent, so each hit gets a knock.
      let hits = await c.fev(() => (window as any).run.state.hits);
      await c.recUntil(async () => {
        const h = await c.fev(() => (window as any).run.state.hits);
        if (h > hits) c.cue('tok', 0.7, h % 3);
        hits = h;
        return c.fev((was) => (window as any).run.state.scores[0] > was, was);
      }, lead + 1);
      c.mark('score');
      c.cue('good', 0.7);
      await c.rec(tail);
    },
  };
}

/** Runs seeded matches offline and reports each point Maya scores. */
async function scan(s: any, count: number, tell: (seed: number, step: number, st: any, past: any[]) => void) {
  for (let seed = 1; seed <= count; seed++) {
    const m = await s.start({ seed, level: 'medium' });
    const v = versus(game as any, contextOf(m, m.content), startOf(m), structuredClone(m.state), ['hard', 'medium']);
    const past: any[] = [];
    while (!v.sim.result) {
      past.push(structuredClone(v.sim.state));
      if (past.length > 180) past.shift();
      v.tick();
      if (v.sim.state.scores[0] > past[past.length - 1].scores[0]) tell(seed, v.sim.step, v.sim.state, past);
    }
  }
}

const view = { from: 0.1, to: 'end' };

export default video({
  hook: 'Two paddles and one speeding ball',
  caption: 'A quick duel for two players. The first to seven points wins.',
  takes: {
    a: play(3, 5110, { lead: 4.5, tail: 1, scores: [1, 1] }),
    b: play(12, 1805, { lead: 5.5, tail: 1, scores: [3, 3] }),
    c: play(6, 6123, { lead: 4.5, tail: 1.3, scores: [6, 5] }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Hit with the edge to angle the ball' },
    { take: 'b', ...view, cap: 'The ball speeds up with every hit' },
    { take: 'c', ...view, cap: 'First to seven points wins' },
  ],
  find: {
    points: (s, count = '12') => scan(s, +count, (seed, step, st, past) => {
      const last = past[past.length - 1];
      if (past.some((p) => p.wait > 0)) return;
      console.log(seed, step, st.scores.join('-'), 'hits', last.hits, 'speed', Math.round(last.speed), 'angle', Math.round(last.ball.vy));
    }),
  },
});
