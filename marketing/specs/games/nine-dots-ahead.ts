import { video, type Take } from 'kit';
import * as C from 'repo/games/nine-dots-ahead/course';

/** Drives the first `k` moves of `run`, then taps the rest. */
function course(seed: number, run: number[], k: number): Take {
  return {
    open: { seed, settings: { level: 'medium' }, w: 460, h: 800, room: 500, dpr: 3, speed: 'normal', replay: [{ seat: 0, move: ['step', [[0, run.slice(0, k)]]] }] },
    async setup(c) {
      await c.skip(800);
      // The course is tall, so show its top end.
      const b = await c.fit('.z-cells', 8);
      c.setClip({ ...b, height: Math.min(b.height, b.width * 1.05) });
    },
    async play(c) {
      await c.rec(0.25);
      for (const [i, to] of run.slice(k).entries()) {
        c.mark('m' + i);
        await c.click(c.loc(`[data-cell="${to}"]`));
        await c.rec(i ? 0.8 : 1.1);
      }
      await c.rec(run.length - k > 2 ? 0.8 : 1.2);
    },
  };
}

export default video({
  hook: 'Each move repeats the last, give or take one',
  caption: 'Race up a course drawn on dotted paper. Your speed carries over, so you have to brake before the bends.',
  takes: {
    a: course(33, [147, 126, 117, 118, 107, 84, 50, 26, 1], 7),
    b: course(14, [149, 125, 112, 89, 78, 68, 70, 73, 64, 43, 10], 8),
  },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which dot keeps you on the road?', cap: 'The left one, the only way past the wall' },
    { take: 'b', from: 0, to: 'end', head: 'You can only change speed by one dot a move', say: 'Which dot avoids a crash?', cap: 'Slow down here to make the turn' },
  ],
  find: {
    // Spots near the finish where every choice but one leaves no next move.
    async traps(s) {
      for (let seed = 1; seed <= 80; seed++) {
        const st = (await s.start({ seed, settings: { level: 'medium' } })).state;
        for (let k = 1; k < st.solution.length - 1; k++) {
          const base: number[] = st.solution.slice(0, k);
          const tries = [base, ...C.reach(st.map, C.spotAfter(st.start, base)).filter((x) => !C.isFinish(x)).map((x) => [...base, x])];
          const hit = tries.find((pre) => {
            const opts = C.reach(st.map, C.spotAfter(st.start, pre));
            if (opts.length < 3 || opts.some(C.isFinish)) return false;
            const ok = opts.filter((to) => C.reach(st.map, C.spotAfter(st.start, [...pre, to])).length);
            if (ok.length !== 1) return false;
            const rest = C.search(st.map, C.spotAfter(st.start, [...pre, ok[0]])).run;
            if (!rest || rest.length > 2) return false;
            console.log(`course(${seed}, [${[...pre, ok[0], ...rest].join(', ')}], ${pre.length})`, 'of', opts.length);
            return true;
          });
          if (hit) break;
        }
      }
    },
  },
});
