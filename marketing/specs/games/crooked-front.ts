import { video, type Cap, type Take } from 'kit';
import { isleOf } from 'repo/games/crooked-front/island';
import type { State } from 'repo/games/crooked-front/rules';

const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time,.z-reference,.z-history{display:none!important}.z-rolehead-text{min-height:0!important;height:100px!important;box-sizing:border-box}.z-council,.z-council-cols,.z-council-cols>*{gap:10px!important}';
const cell = (i: number) => `.cf-grid [data-cell="${i}"]`;

/** `plan[k]` is 'w' for a field taken, 'b' for a betrayal, 'f' for a fort. */
function chooser(plan: string, raider: number, allyOf: (k: number, seat: number) => number) {
  return (m: any, seat: number) => {
    const s: State = m.state, k = s.assaults.length, what = plan[k] ?? 'w';
    if (s.phase === 'vote') return ['vote', seat === raider ? 1 : raider];
    if (s.phase === 'join') return ['join', what === 'b' && seat === raider];
    const isle = isleOf(s.coast);
    const all = isle.targets(s.land);
    let opts = all.filter((c) => !!s.forts[c] === (what === 'f'));
    if (!opts.length) opts = all;
    opts = opts.slice().sort((a, b) => isle.cutOff(s.land, a).length - isle.cutOff(s.land, b).length || ((a * 7 + k * 3) % 11) - ((b * 7 + k * 3) % 11));
    const order: any = { cell: opts[0], ally: allyOf(k, seat) };
    if (what === 'b' && seat === raider) order.betray = true;
    return ['launch', order];
  };
}

function take(raider: number, plan: string, allyOf: (k: number, seat: number) => number, at: (r: any) => number, clip: string[], play: (c: Cap, go: (k: number, w: number) => Promise<void>, r: any, i: number) => Promise<void>, extra = ''): Take {
  let r: any, i = 0;
  return {
    open: { count: 4, settings: { talk: 'aloud' }, w: 440, h: 1000, dpr: 2.3, speed: 'brisk', hold: true, css: css + extra },
    async prepare(s, o) {
      for (let seed = 1; seed < 600; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.roles[raider] !== 'raider' || m.state.turn !== 0) continue;
        // Short islands fill the frame best.
        const rows = m.state.coast.split('/').filter((x: string) => x.includes('.')).length;
        if (rows > 6) continue;
        r = await s.play(m, undefined, 60, chooser(plan, raider, allyOf));
        i = at(r);
        if (i >= 0) return { seed, replay: r.log.filter((l: any, j: number) => j < i || (l.move[0] === 'vote' && l.seat !== 0)) };
      }
      throw new Error('no seed');
    },
    async setup(c) { await c.skip(2500, 100); await c.around(['.z-rolehead-text', ...clip], 10, 0, true); },
    async play(c) {
      await c.rec(0.5);
      await play(c, async (k, w) => {
        const { seat, move } = r.log[i + k];
        if (seat === 0) await c.move(move); else await c.bot(move);
        await c.rec(w);
      }, r, i);
    },
  };
}
const nth = (r: any, k: number, phase = 'lead') => r.hist.findIndex((m: any) => m.state.assaults.length === k && m.state.phase === phase);

export default video({
  hook: 'Your ally might secretly be a raider',
  caption: 'Storm an island two at a time. A failed assault means a hidden fort or a betrayal. For 4 to 6 players.',
  takes: {
    a: take(3, 'wwbwwwww', (_, seat) => (seat === 2 ? 1 : seat === 0 ? 1 : 2), (r) => nth(r, 4), ['.z-council-cols>aside>*:first-child'], async (c, go, r, i) => {
      await c.click(cell(r.log[i].move[1].cell));
      await c.rec(0.8);
      await c.loc('.z-roster-seat').nth(1).evaluate((e: any) => e.click());
      await c.rec(0.7);
      await go(1, 1.4);
      await go(2, 1.0);
      await go(3, 1.4);
    }, '.z-roster{display:none!important}'),
    b: take(0, 'wwwfwbww', (k, seat) => (k === 5 ? 0 : (seat + 1) % 4), (r) => nth(r, 5), ['.z-council-cols>aside>*:first-child'], async (c, go) => {
      await go(0, 2.0);
      await c.click(c.btn('Betray'));
      await c.rec(2.4);
    }, '.z-roster{display:none!important}'),
    c: take(2, 'wwbwwfwwbwww', (_, seat) => [2, 3, 1, 2][seat], (r) => {
      const j = r.log.findIndex((l: any) => l.seat === 0 && l.move[0] === 'vote');
      return r.match.state.winner === 'warden' ? j : -1;
    }, ['.z-roster'], async (c) => {
      await c.click(c.loc('.z-roster-seat').nth(3));
      await c.rec(0.6);
      await c.click(c.loc('.z-roster-seat').nth(2));
      await c.rec(0.6);
      await c.loc('.z-controls button').evaluate((e: any) => e.click());
      c.mark('vote');
      await c.rec(3.4);
    }, '.z-council-cols{display:flex!important;flex-direction:column-reverse!important}.cf-track,.z-controls{display:none!important}.cf-grid{zoom:.72}'),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Take turns storming fields in pairs' },
    { take: 'b', from: 0.2, to: 'end', cap: 'As the raider, betray the assault' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Catch the raider in the final vote' },
  ],
});
