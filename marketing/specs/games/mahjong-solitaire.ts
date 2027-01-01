import { video, type Take } from 'kit';
import { layoutOf, free, covered } from 'repo/games/mahjong-solitaire/rules';

const spot = (l: any, i: number) => `.ms-spot[style*="--x: ${l.spots[i].x}; --y: ${l.spots[i].y}; --z: ${l.spots[i].z};"] button`;

/** Clears `n` pairs of a seeded board from pair `at`, following the order it was built to be cleared in. */
function clear(seed: number, at: number, n: number, o: { hold?: number; gap?: number; tail?: number; close?: boolean } = {}): Take {
  let path: number[][], l: any, i = 0;
  return {
    open: { seed, settings: { level: 'easy' }, w: 480, h: 760, dpr: 2.4, speed: 'brisk', css: '.z-board{gap:12px!important;padding-inline:8px!important}.ms-bar > b,.z-toolbar{display:none!important}' + (o.close ? '.ms-bar{display:none!important}' : '.z-controls{display:none!important}') },
    async prepare(s, op) {
      const st = (await s.start(op)).state;
      path = st.path; l = layoutOf(st);
      i = at < 0 ? path.length + at : at;
      return { replay: path.slice(0, i).map((p) => ({ seat: 0, move: ['match', p] })) };
    },
    async setup(c) {
      await c.skip(800);
      // The last stretch keeps the line that says the board is clear.
      await c.around([o.close ? '.z-status' : '.ms-bar', '.ms-table'], 6);
    },
    async play(c) {
      await c.rec(0.3);
      for (const [k, [a, b]] of path.slice(i, i + n).entries()) {
        await c.click(spot(l, a));
        await c.rec(o.hold ?? 0.4);
        c.mark('m' + k);
        await c.click(spot(l, b));
        await c.rec(o.gap ?? 0.55);
      }
      await c.rec(o.tail ?? 0.3);
    },
  };
}

export default video({
  hook: 'Match pairs to clear the stack of tiles',
  caption: 'Everyone gets the same board each day, and every board can be cleared.',
  takes: {
    a: clear(16, 3, 4, { hold: 0.5 }),
    b: clear(68, 5, 4),
    c: clear(59, -5, 5, { hold: 0.3, gap: 0.45, tail: 0.7, close: true }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Tap two matching tiles to clear them' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Clear the top tiles to reach more' },
    { take: 'c', from: 0.1, to: 'end', cap: 'The last pair clears the board' },
  ],
  find: {
    // Stretches on the stepped layout where clearing pairs uncovers the most tiles.
    async uncover(s) {
      const out: any[] = [];
      for (let seed = 1; seed <= 80; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        if (st.shape !== 0) continue;
        const l = layoutOf(st), t = st.tiles.slice();
        const got = st.path.map(([a, b]: number[]) => {
          const hid = t.map((_: number, i: number) => covered(l, t, i));
          t[a] = t[b] = -1;
          return t.filter((_: number, i: number) => hid[i] && free(l, t, i)).length;
        });
        for (let i = 4; i < 10; i++) out.push([got.slice(i, i + 4).reduce((x: number, y: number) => x + y, 0), seed, i]);
      }
      out.sort((x, y) => y[0] - x[0]);
      for (const x of out.slice(0, 8)) console.log(x.join(' | '));
    },
  },
});
