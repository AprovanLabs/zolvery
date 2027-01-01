import { video, type Cap, type Take } from 'kit';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.z-council-cols>aside{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}.z-controls{min-height:0!important;height:auto!important}.sc-play{zoom:.8}';

type L = { seat: number; move: any }[];
/** One crew: proposed, voted on, and its cards played, yours last. */
function crew(leader: number, who: number[], no: number[] = [], sour = -1): L {
  const out: L = [{ seat: leader, move: ['propose', who] }];
  for (const seat of [1, 2, 3, 4, 0]) out.push({ seat, move: ['vote', !no.includes(seat)] });
  if (no.length < 3) for (const seat of [...who].sort((a, b) => (a || 9) - (b || 9))) out.push({ seat, move: ['fill', seat === sour] });
  return out;
}

function take(roles: string[], first: number, before: L, play: (c: Cap, go: (k: number, w: number) => Promise<void>) => Promise<void>, now: L, ctl = true): Take {
  return {
    open: { count: 5, settings: { talk: 'aloud' }, w: 440, h: 900, dpr: 2.3, speed: 'brisk', hold: true, css: css + (ctl ? '' : '.z-controls,.sc-tray{display:none!important}') },
    async prepare(s, o) {
      for (let seed = 1; seed < 60; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.leader === first) return { seed, patch: { roles }, replay: before };
      }
      throw new Error('no seed');
    },
    async setup(c) { await c.skip(3000, 100); await c.around(['.z-rolehead-text', '.z-roster'], 10, ctl ? 112 : 16, true); },
    async play(c) {
      await c.rec(0.5);
      await play(c, async (k, w) => { await c.bot(now[k].move); await c.rec(w); });
    },
  };
}

const BEES = ['scout', 'bee', 'stinger', 'bee', 'wasp'];
const WASP = ['wasp', 'scout', 'bee', 'stinger', 'bee'];
const r1 = crew(1, [1, 3]);
const r2 = crew(2, [0, 2, 3], [4], 2);
const r3 = crew(3, [0, 3], [2]);
const r4 = crew(4, [0, 1, 3], [4]);
const w2 = crew(2, [0, 2, 4], [1], 0);

export default video({
  hook: 'Two wasps are hiding in this hive',
  caption: "Up to 10 players vote on crews to fill the honeycomb. The Scout sees the hidden wasps and has to stay hidden too.",
  takes: {
    a: take(BEES, 1, [...r1, ...r2, ...r3.slice(0, 5)], async (c, go) => {
      await c.click(c.loc('.z-votebuttons button').first());
      await go(0, 2.1);
      await c.click(c.loc('.sc-play .z-tile').first(), { dom: true });
      await c.rec(1.7);
    }, [r3[6]]),
    b: take(WASP, 1, [...crew(1, [1, 4]), ...w2.slice(0, 8)], async (c) => {
      await c.rec(1.1);
      await c.click(c.loc('.sc-play .z-tile').nth(1), { dom: true });
      await c.rec(2.1);
    }, []),
    c: take(BEES, 1, [...r1, ...r2, ...r3, ...r4.slice(0, 8)], async (c, go) => {
      await c.move(['fill', false]);
      await c.rec(1.9);
      await go(0, 3.2);
    }, [{ seat: 2, move: ['guess', 3] }], false),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Approve a crew and fill the comb' },
    { take: 'b', from: 0.1, to: 'end', cap: 'One sour card from a wasp spoils it' },
    { take: 'c', from: 0.3, to: 'end', cap: 'Fill three combs and hide your Scout' },
  ],
});
