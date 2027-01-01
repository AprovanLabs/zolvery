import { video, drag, type Take } from 'kit';

/** Traces the wake back to hour 2, then drags the last two hours to the edge. */
function wake(content: string): Take {
  const left = 2;
  let path: number[] = [];
  return {
    open: { daily: true, content, w: 480, h: 720, dpr: 2.4, speed: 'normal', css: '.chalk{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, k = st.hours - left;
      path = st.solution.slice(k - 1);
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, k)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.cw-clock', '.z-cells'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      const pts = await Promise.all(path.map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
      await drag(c, pts, 1.2, { hold: 0.1, end: 0.1 });
      await c.rec(2);
      if (!(await c.over())) throw new Error('the wake is not finished');
    },
  };
}

export default video({
  hook: 'At hour 1 the thief was beside barge 1',
  caption: 'Trace a thief back through the harbor one hour at a time, past the barges it robbed and around the lanterns.',
  takes: { a: wake('5@d5 c5@1 d6@5 f2g2g1f1'), b: wake('5@f5 c4@2 a4a5a6b6b5b4') },
  parts: [
    { take: 'a', say: 'Go back an hour. Which way?', cap: 'Only going up puts you beside barge 1' },
    { take: 'b', head: 'The thief stayed out of the lantern light', say: 'Which way out to the edge?', cap: 'The way left is lit, so go up' },
  ],
});
