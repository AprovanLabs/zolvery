import { video, drag, type Take } from 'kit';

const box = (c0: string, r0: number, c1: string, r1: number) => {
  let out = '';
  for (let c = c0.charCodeAt(0); c <= c1.charCodeAt(0); c++) for (let r = r0; r <= r1; r++) out += String.fromCharCode(c) + r;
  return out;
};
const path = (s: string) => s.replace(/ /g, '');

/** Three events with the last two swapped. Drags the last one up and plays the history out. */
function valley(content: string): Take {
  return {
    open: { daily: true, content, w: 400, h: 640, dpr: 2.6, speed: 'normal', css: '.orchard{justify-content:flex-start!important}' },
    async setup(c) {
      await c.skip(600);
      await c.around(['.o-head', '.o-list'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      const from = await c.mid(c.loc('.o-pick').nth(2)), to = await c.mid(c.loc('.o-pick').nth(1));
      await drag(c, [from, { x: from.x, y: from.y - 12 }, to], 0.5, { hold: 0.1, end: 0.1 });
      await c.rec(0.3);
      const st = await c.state();
      if (st.steps[0]?.join() !== st.solution[0].join()) throw new Error('the drag missed: ' + JSON.stringify(st.steps));
      c.mark('run');
      await c.key('p');
      for (let k = 0; k < 3; k++) {
        await c.recUntil(() => c.loc('.o-event').nth(k).getAttribute('data-on'), 4);
        c.mark('e' + k);
      }
      await c.recUntil(async () => !(await c.loc('.o-event[data-on]').count()), 4);
      c.mark('done');
      await c.rec(0.6);
    },
  };
}

// Each event of the history lasts over a second, so keep the start of each.
const seg: [any, any][] = [[0, 'run'], ['e0', 'e0+0.6'], ['e1', 'e1+0.8'], ['e2', 'e2+0.8'], ['done', 'end']];

export default video({
  hook: 'Did the road or the river come first?',
  caption: 'Read the clues in a valley and put floods, roads, and woods back in the order they happened.',
  takes: {
    // A bridge means the river was there before the road.
    a: valley(`orchard:${box('a', 4, 'c', 6)} road:${path('e7 e6 e5 e4 e3 d3 d2 d1')} river:${path('a4 b4 c4 d4 e4 f4 f3 g3')} = 132`),
    // Trees standing in the water grew before the flood, and over the old road.
    b: valley(`road:${path('a5 b5 c5 d5 e5 f5 g5')} river:${path('d7 d6 d5 c5 c4 c3 c2 c1')} woods:${box('b', 4, 'e', 6)} = 132`),
  },
  parts: [
    { take: 'a', seg, say: 'Look where the two cross', cap: 'River first, then a road with a bridge' },
    { take: 'b', seg, head: 'Trees are standing in the river', say: 'Woods first, or river first?', cap: 'The woods grew before the flood' },
  ],
});
