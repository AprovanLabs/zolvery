import { video, type Take } from 'kit';
import { MAP, overlap } from 'repo/games/from-the-easel/valley';

/** Shows an easy painting, where the painter looks up the map, then pins their spot. */
function painting(seed: number): Take {
  return {
    open: { seed, settings: { level: 'easy' }, w: 440, h: 760, dpr: 2.5, speed: 'normal', css: '.easel{justify-content:flex-start!important}' },
    async setup(c) {
      await c.skip(1000);
      await c.around(['.e-easel', '.e-mapframe'], 10);
    },
    async play(c) {
      const { x, y } = (await c.state()).rounds[0].puzzle.stand, b = await c.box('.e-map');
      const px = b.x + (x / MAP.w) * b.width, py = b.y + (y / MAP.h) * b.height;
      await c.rec(0.2);
      c.tap(px, py);
      await c.page.mouse.click(px, py);
      await c.page.mouse.move(1, 1);
      await c.settle();
      await c.rec(0.9);
      await c.key('Enter');
      await c.rec(2.3);
      if (!(await c.state()).done.length) throw new Error('no guess was made');
    },
  };
}

export default video({
  hook: 'Find where this was painted from',
  caption: 'Match the landmarks in a painting to the map and work out where the painter stood. Three new paintings daily.',
  takes: { a: painting(5), b: painting(37) },
  parts: [
    { take: 'a', say: 'Looking up the map, from where?', cap: 'Just below and right of the lighthouse' },
    { take: 'b', head: 'Now the lighthouse is on the right', say: 'Where is the easel this time?', cap: 'Below the lake, looking up the map' },
  ],
  find: {
    // Paintings with a few landmarks that don't overlap.
    async clear(s) {
      for (let seed = 1; seed <= 60; seed++) {
        const r = (await s.start({ seed, settings: { level: 'easy' } })).state.rounds[0], ms = r.painting.marks, st = r.puzzle.stand;
        if (ms.length < 3 || ms.length > 4 || ms.some((a: any, i: number) => ms.some((b: any, j: number) => i !== j && overlap(a, b) > 0.1))) continue;
        console.log(seed, st.x, st.y, 'nearest', ms.at(-1).kind, [...ms].sort((a, b) => a.x - b.x).map((m) => m.kind).join(' '));
      }
    },
  },
});
