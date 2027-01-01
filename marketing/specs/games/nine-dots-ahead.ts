import { video, type Take } from 'kit';
import * as C from 'repo/games/nine-dots-ahead/course';

/** Drives up to two moves from the finish, then taps those two. */
function course(seed: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'medium' }, w: 460, h: 800, room: 500, dpr: 3, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, -2)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      // The course is tall, so show its top end.
      const b = await c.fit('.z-cells', 8);
      c.setClip({ ...b, height: Math.min(b.height, b.width * 1.05) });
    },
    async play(c) {
      await c.rec(0.25);
      for (const [k, to] of st.solution.slice(-2).entries()) {
        c.mark('m' + k);
        await c.click(c.loc(`[data-cell="${to}"]`));
        await c.rec(1.0);
      }
      await c.recUntil(c.over, 1);
      await c.rec(1.0);
    },
  };
}

export default video({
  hook: 'Two moves left to cross the finish',
  caption: 'Each move repeats your last one, give or take a dot, so you have to brake before the bends.',
  takes: { a: course(26), b: course(14) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which dot do you pick first?', cap: 'Speed up to the left and cross the line' },
    { take: 'b', from: 0, to: 'end', head: 'You need two moves to finish this bend', say: 'Which dot gets you there in two?', cap: 'Turn up early and climb through the bend' },
  ],
  find: {
    // Spots two moves from the finish where one choice alone keeps to par.
    async ends(s) {
      for (let seed = 1; seed <= 80; seed++) {
        const st = (await s.start({ seed, settings: { level: 'medium' } })).state;
        const pre = st.solution.slice(0, -2), here = C.spotAfter(st.start, pre);
        const opts = C.reach(st.map, here);
        if (opts.length < 3) continue;
        const good = opts.filter((to) => {
          const nx = C.spotAfter(st.start, [...pre, to]);
          return C.reach(st.map, nx).some(C.isFinish);
        });
        if (good.length !== 1) continue;
        const [a, b] = st.solution.slice(-2);
        const A = C.spotAfter(st.start, [...pre, a]);
        console.log(seed, 'opts', opts.length, 'at', C.rowOf(here.at), C.colOf(here.at), 'v', here.dr, here.dc, '->', A.dr, A.dc, '->', C.rowOf(b) - C.rowOf(a), C.colOf(b) - C.colOf(a), 'straight', C.choices(st.map, here)[4].to >= 0 ? 'open' : 'blocked');
      }
    },
  },
});
