import { video, drag, slide, type Take } from 'kit';

/** Skips to one kind of round, sizes the piece by eye, and checks it. */
function round(seed: number, task: string): Take {
  let r: any, at0 = 0;
  return {
    open: { seed, w: 440, h: 720, dpr: 2.5, speed: 'normal' },
    async prepare(s, o) {
      const rounds = (await s.start(o)).state.rounds;
      at0 = rounds.findIndex((x: any) => x.task === task);
      r = rounds[at0];
      return { replay: rounds.slice(0, at0).flatMap((x: any) => [{ seat: 0, move: ['fit', [x.answer, 0]] }, { seat: 0, move: ['next'] }]) };
    },
    async setup(c) {
      await c.skip(600);
      await c.fit('.j-canvas', 8);
    },
    async play(c) {
      const b = await c.box('.j-canvas');
      // Where a finger on the 320 by 320 picture means a given size.
      const at = (g: number) => {
        const t = ((r.more[0] - g) * Math.PI) / 180;
        const [x, y] = task === 'tank' ? [214, 296 - g] : [160 + 52 * Math.cos(t), 232 + 52 * Math.sin(t)];
        return { x: b.x + (x / 320) * b.width, y: b.y + (y / 320) * b.height };
      };
      const over = Math.min(r.max, r.answer + Math.round((r.max - r.min) * 0.07));
      const pts = [...Array.from({ length: 16 }, (_, k) => at(r.start + ((over - r.start) * k) / 15)), ...Array.from({ length: 6 }, (_, k) => at(over + ((r.answer - over) * (k + 1)) / 6))];
      await c.rec(0.2);
      c.cue('slideLong', 0.6);
      await drag(c, pts, 1.1, { hold: 0.1, end: 0.15 });
      await slide(c, r.answer);
      await c.rec(0.1);
      await c.click(c.loc('.z-controls button').last(), { dom: true, mark: false });
      if (task === 'tank') c.cue('splash', 0.7);
      c.cue('good', 0.8, 0, 0.5);
      await c.rec(2);
      if ((await c.state()).done.length !== at0 + 1) throw new Error('the answer was not checked');
    },
  };
}

export default video({
  hook: 'That jug gets poured into the tank',
  caption: 'Size the missing piece by eye, from the last slice of a pie to the water in a tank. You get four rounds a game.',
  takes: { a: round(6, 'tank'), b: round(21, 'pie') },
  parts: [
    { take: 'a', say: 'How high should your water be?', cap: 'Leave just enough room for the jug' },
    { take: 'b', head: 'Those two slices go in the tin too', say: 'How big is the last slice?', cap: 'Exactly a quarter of the pie' },
  ],
  find: {
    async rounds(s) {
      for (let seed = 1; seed <= 20; seed++) console.log(seed, (await s.start({ seed })).state.rounds.map((x: any) => `${x.task} ${x.answer} (${x.parts.length} given)`).join(', '));
    },
  },
});
