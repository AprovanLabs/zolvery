import { video, type Take } from 'kit';
import { patch } from 'repo/games/cloverknot/patch';

const LEN = 5;

/** Lays Maya's word at move `at` of a seeded match, then lets Theo answer. */
function turn(seed: number, at: number, word: string, reply = true): Take {
  let r: any;
  return {
    open: { seed, level: 'medium', hold: true, w: 420, h: 760, dpr: 2.4, speed: 'normal', css: '.cloverknot.z-board{padding:10px!important}.ck-facts,.ck-controls .z-status{display:none!important}.ck-controls{min-height:0!important}' },
    async prepare(s, o) {
      r = await s.play(await s.start(o));
      if (r.hist[at + 1].state.last.word !== word) throw new Error(`expected ${word}`);
      return { replay: r.log.slice(0, at) };
    },
    async setup(c) {
      await c.skip(1000);
      await c.around(['.z-seats', '.z-cross', '.ck-play'], 10);
    },
    async play(c) {
      const tiles: [number, string][] = r.log[at].move[1].slice().sort((a: any, b: any) => a[0] - b[0]);
      const rack: string = r.hist[at].state.racks[0];
      const way = tiles[1][0] - tiles[0][0] >= patch.grid.cols ? 'down' : 'across';
      const cell = `[data-cell="${tiles[0][0]}"]`;
      await c.rec(0.2);
      c.mark('go');
      await c.click(cell);
      await c.rec(0.3);
      if ((await c.loc('.z-cross-aim').getAttribute('data-way')) !== way) { await c.click(cell); await c.rec(0.25); }
      const used: number[] = [];
      for (const [, l] of tiles) {
        let i = rack.indexOf(l);
        while (used.includes(i)) i = rack.indexOf(l, i + 1);
        used.push(i);
        await c.click(c.loc('.z-letter').nth(i), { dom: true });
        await c.rec(0.3);
      }
      await c.rec(0.5);
      await c.click('.ck-play');
      await c.until(async () => (await c.state()).turns > at, 3000);
      if (reply) { await c.rec(1.1); await c.bot(r.log[at + 1].move); }
      const left = LEN - (c.n - c.marks.go) / 30;
      await c.rec(Math.max(left, 0.8));
      if (at === 14 && (await c.obs()).result?.winners?.[0] !== 0) throw new Error('Maya did not win');
    },
  };
}

export default video({
  hook: 'Build one crossword with a friend',
  caption: 'Lay letter tiles to grow a shared crossword. Up to four people can play.',
  takes: {
    a: turn(83, 6, 'rocket'),
    b: turn(766, 6, 'popcorn', false),
    c: turn(226, 14, 'fiesta'),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', cap: 'Cross an old word with ROCKET' },
    { take: 'b', from: 'go-0.1', to: 'end', cap: 'Each clover you cover adds 5 points' },
    { take: 'c', from: 'go-0.1', to: 'end', cap: 'FIESTA on the last turn takes the lead' },
  ],
  find: {
    async words(s, want = '') {
      for (let seed = 1; seed <= 800; seed++) {
        const r = await s.play(await s.start({ seed, level: 'medium' }));
        for (let i = 4; i + 1 < r.log.length; i += 2) {
          const l = r.hist[i + 1].state.last, b = r.hist[i].state.scores;
          if (want ? l.word === want : l.clovers >= 2 || (i === 14 && b[0] <= b[1] && r.match.result?.winners?.[0] === 0))
            console.log(seed, i, l.word, `${l.clovers} clovers`, l.points, b.join('-'));
        }
      }
    },
  },
});
