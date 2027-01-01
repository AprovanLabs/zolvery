import { video, type Take, type Cap } from 'kit';
import { game } from 'repo/games/tennis/game';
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

/** Films the play leading up to step `at` of a seeded match. */
function play(seed: number, at: number, o: { lead?: number; tail?: number } = {}): Take {
  const { lead = 3, tail = 1.1 } = o;
  return {
    open: { seed, w: 480, h: 860, dpr: 2.4, autopilot: 'hard', level: 'easy' },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev((to: number) => {
        const r = (window as any).run;
        while (r.step < to && r.tick());
        // Keep the last call on screen after a winning point.
        r.many.delay(3000); r.many.delay = () => {};
      }, at - Math.round(lead * 60) - 12);
      await c.skip(200);
    },
    async play(c) {
      // The game is silent, so each hit gets a knock.
      let hits = await c.fev(() => (window as any).run.state.hits);
      await c.recUntil(async () => {
        const h = await c.fev(() => (window as any).run.state.hits);
        if (h > hits) c.cue('tok', 0.7, h % 3);
        hits = h;
        return c.fev(() => (window as any).run.state.phase === 'pause');
      }, lead + 1);
      c.mark('score');
      c.cue('good', 0.7);
      await c.rec(tail);
    },
  };
}

const view = { from: 0.1, to: 'end', crop: [0.06, 0.02, 0.88, 0.96] as [number, number, number, number] };

export default video({
  hook: 'Angle the ball away from your opponent',
  caption: 'Singles tennis for two. You swing automatically, and where you meet the ball decides where it goes.',
  takes: {
    a: play(6, 1620, { lead: 3.1 }),
    b: play(5, 1482, { lead: 3.2 }),
    c: play(8, 6389, { lead: 3.2, tail: 1.5 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Serve, then finish on your next shot' },
    { take: 'b', ...view, cap: 'Step inside the baseline to hit hard' },
    { take: 'c', ...view, cap: 'End a long rally to win the match' },
  ],
  find: {
    // Points Maya wins outright.
    async winners(s, count = '8') {
      for (let seed = 1; seed <= +count; seed++) {
        const m = await s.start({ seed, level: 'easy' });
        const v = versus(game as any, contextOf(m, m.content), startOf(m), structuredClone(m.state), ['hard', 'easy']);
        let serve = 0, hitY = 0;
        while (!v.sim.result) {
          const a = v.sim.state, ph = a.phase, h = a.hits, by = a.ball.y;
          v.tick();
          const t = v.sim.state;
          if (ph === 'serve' && t.phase === 'rally') serve = v.sim.step;
          if (t.hits > h) hitY = by;
          if (ph === 'rally' && t.phase === 'pause' && t.last === 0 && t.by === 0 && t.good)
            console.log(seed, v.sim.step, t.call, t.games.join('-'), 'hits', t.hits, 'steps', v.sim.step - serve, 'hard', t.hard, 'across', Math.round(t.spot[1] - hitY));
        }
      }
    },
  },
});
