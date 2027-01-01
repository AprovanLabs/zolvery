import { video, type Cap, type Take } from 'kit';
import { better, chances, isMouth, lean, mouthAt, pilots, type Current, type River, type State } from 'repo/games/raft-astray/rules';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-roster,.ra-trip{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.ra{--ra-dock:150px!important}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}';
const card = (side: number): Current => (side ? 'right' : 'left');

/** Every way down the river, as the sides taken. */
function ways(r: River, at = 0, so: number[] = [], out: number[][] = []) {
  if (isMouth(r, at)) out.push(so);
  else r.forks[at].down.forEach((d, k) => ways(r, d, [...so, k], out));
  return out;
}

type Trip = { way: number[]; at: number[]; good: number[]; home: number };
type Plan = { smuggler: number; talk?: boolean; captain: number; pilot: number; ok: (t: Trip, r: River) => number; n: number; clip?: string; extra?: string };

/** Films `n` forks from the one `ok` picks. You pilot the first. */
function take(p: Plan, play: (c: Cap, go: (k: number, w: number) => Promise<void>, steer: (w: number) => Promise<void>, t: Trip, i: number) => Promise<void>): Take {
  let log: any[] = [], start = 0, t: Trip, i = 0;
  return {
    open: { count: 4, settings: { talk: p.talk ? 'turns' : 'aloud' }, w: 440, h: 1000, dpr: 2.3, speed: 'brisk', hold: true, css: css + (p.extra ?? '') },
    async prepare(s, o) {
      for (let seed = 1; seed < 200; seed++) {
        const m = await s.start({ ...o, seed });
        const st: State = m.state, r = st.river, odds = chances(r);
        for (const way of ways(r)) {
          const at = [0];
          for (const k of way) at.push(r.forks[at[at.length - 1]].down[k]);
          if (at[at.length - 1] !== mouthAt(r, r.home)) continue;
          if (way.some((_, j) => !lean(r, odds, at[j], 0))) continue;
          t = { way, at, home: r.home, good: way.map((_, j) => better(r, odds, at[j])) };
          i = p.ok(t, r);
          if (i < 0 || (st.captain + i) % 4 !== p.captain) continue;
          const deck: Current[] = [];
          for (let j = 0; j < 8; j++) deck.push('left', 'right', 'drift');
          const patch = { roles: [0, 1, 2, 3].map((q) => (q === p.smuggler ? 'smuggler' : 'rafter')), deck };
          const res = await s.play({ ...m, state: { ...st, ...patch } }, (x: any) => x.state.legs.length >= i + p.n && x.state.phase !== 'talk', 80, (x: any, seat: number) => {
            const q: State = x.state, j = q.legs.length;
            if (q.phase === 'pick') {
              const can = pilots(q);
              if (j === i) return ['pick', p.pilot];
              if (j === i - 1) return ['pick', can.find((c) => c !== p.pilot && c !== 0) ?? can[0]];
              return ['pick', can.find((c) => c !== 0) ?? can[0]];
            }
            if (q.phase === 'discard') return ['discard', 2];
            if (q.phase === 'steer') return ['steer', way[j]];
            const leg = q.legs[j - 1];
            return ['speak', { card: seat === leg.pilot ? leg.card : card(t.good[j - 1]) }];
          });
          log = res.log;
          start = res.hist.findIndex((h: any) => h.state.legs.length === i && h.state.phase === 'steer');
          return { seed, patch, replay: log.slice(0, start) };
        }
      }
      throw new Error('no river');
    },
    async setup(c) { await c.skip(2000, 100); await c.around(['.z-rolehead-text', p.clip ?? '.ra-dock'], 10, 0, true); },
    async play(c) {
      await c.rec(0.5);
      await play(c, async (k, w) => {
        const { seat, move } = log[start + k];
        if (seat === 0) await c.move(move); else await c.bot(move);
        await c.rec(w);
      }, async (w) => {
        await c.click(c.loc('.ra-card').nth(t.way[i]), p.clip ? { mark: false, dom: true } : {});
        await c.rec(0.7);
        if (p.clip) { const q = await c.mid(c.loc('.ra-haven').nth(t.home)); c.tap(q.x, q.y); await c.move(['steer', t.way[i]]); } else await c.click(c.btn('Steer'));
        await c.rec(w);
      }, t, i);
    },
  };
}
const good = (t: Trip, j: number) => t.way[j] === t.good[j];

export default video({
  hook: 'Steer the raft home before it hits the cove',
  caption: 'Steer one raft down the river with secret cards while a hidden smuggler aims for the cove. For 4 to 7 players.',
  takes: {
    a: take({ smuggler: 3, captain: 1, pilot: 0, n: 3, ok: (t) => (t.way.length >= 6 && good(t, 1) && good(t, 2) && good(t, 3) ? 1 : -1) }, async (_, go, steer) => {
      await steer(1.1);
      await go(1, 0.3); await go(2, 0.2); await go(3, 1.1);
      await go(4, 0.3); await go(5, 0.2); await go(6, 1.1);
    }),
    b: take({ smuggler: 2, captain: 1, pilot: 2, talk: true, n: 1, clip: '.ra-map', ok: (t) => (t.way.length >= 5 && good(t, 0) && good(t, 1) && !good(t, 2) ? 2 : -1) }, async (_, go) => {
      await go(0, 1.3); await go(1, 1.3); await go(2, 2.2);
    }),
    c: take({ smuggler: 3, captain: 1, pilot: 0, n: 1, clip: '.ra-map', ok: (t) => (t.way.length >= 5 && t.way.some((_, j) => !good(t, j)) ? t.way.length - 1 : -1) }, async (_, __, steer) => {
      await steer(3.4);
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Play a card to steer left or right' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Was that bad luck or a smuggler?' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Bring the raft home to win' },
  ],
});
