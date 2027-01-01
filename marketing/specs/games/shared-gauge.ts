import { video, type Cap, type Take } from 'kit';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.g-past,.g-act{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}';
const H2 = [2, 1, -1], H0 = [2, -1, -1], Hm2 = [1, -1, -2], Hm4 = [0, -2, -2];

const claims = (c: number[]) => [1, 2, 3, 0].map((seat) => ({ seat, move: ['claim', c[seat]] }));
const draws = (by: number, d: number[][]) => d.flatMap(([from, card]) => { const out = [{ seat: by, move: ['ask', from] }, { seat: from, move: ['give', card] }]; by = from; return out; });

function take(thief: number, deals: number[][][], log: any[], i: number, play: (c: Cap, go: (k: number, w: number) => Promise<void>) => Promise<void>, extra = ''): Take {
  const roles = [0, 1, 2, 3].map((q) => (q === thief ? 'thief' : 'keeper'));
  return {
    open: { count: 4, w: 440, h: 900, dpr: 2.3, speed: 'brisk', hold: true, css: css + extra },
    async prepare(s, o) {
      for (let seed = 1; seed < 60; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.asker !== log[4].seat) continue;
        return { seed, patch: { roles, deals, rounds: [{ claims: [null, null, null, null], draws: [], hands: deals[0] }] }, replay: log.slice(0, i) };
      }
      throw new Error('no seed');
    },
    async setup(c) { await c.skip(3000, 100); await c.around(['.z-rolehead-text', '.z-roster'], 10, 0, true); },
    async play(c) {
      await c.rec(0.5);
      await play(c, async (k, w) => {
        const { seat, move } = log[i + k];
        if (seat === 0) {
          const p = await c.mid(move[0] === 'ask' ? c.loc('.z-roster-seat').nth(move[1]) : extra ? '.g-gauge' : c.loc('.g-card').first());
          c.tap(p.x, p.y);
          await c.move(move);
        } else await c.bot(move);
        await c.rec(w);
      });
    },
  };
}

const D = [[H2, H0, Hm2, Hm4], [Hm2, H2, H0, Hm4], [H0, Hm2, H2, Hm4]];
// 4 -> 9 -> 12
const WIN = [...claims([2, 0, -2, -4]), ...draws(1, [[0, 2], [1, 2], [2, 1], [3, 0]]), ...claims([-2, 2, 0, -4]), ...draws(3, [[1, 2], [0, 1]])];
const LIE = [...claims([2, 0, -2, 2]), ...draws(1, [[3, -2]])];
const hide = '.g-desk{display:none!important}';

export default video({
  hook: 'Who is lying about their cards?',
  caption: 'Fill a shared gauge by asking others for cards. Anyone can lie about their hand. For 4 to 6 players.',
  takes: {
    a: take(3, D, WIN, 4, async (_, go) => { await go(0, 1.1); await go(1, 1.2); await go(2, 0.7); await go(3, 1.5); }),
    b: take(3, D, LIE, 3, async (_, go) => { await go(0, 1.8); await go(1, 1.0); await go(2, 2.0); }, hide),
    c: take(3, D, WIN, 16, async (_, go) => { await go(0, 0.4); await go(1, 1.1); await go(2, 1.0); await go(3, 2.7); }, hide),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Cards you give move the shared gauge' },
    { take: 'b', from: 0.2, to: 'end', cap: 'When two claims clash, one is a lie' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Fill the gauge to win as a keeper' },
  ],
});
