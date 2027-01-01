import { video, type Cap, type Take } from 'kit';
import { costOf, ends, gap, netOf, reach, reached, type State } from 'repo/games/branch-line/rules';

const base = { count: 4, settings: { talk: 'aloud', record: true }, w: 440, h: 900, dpr: 2.3, speed: 'brisk', hold: true };
const css = '.z-board{padding:12px!important;box-sizing:border-box}.z-rolecard,.z-beat-time{display:none!important}.z-rolehead-text{min-height:0!important;height:104px!important;box-sizing:border-box}.z-council,.z-council-cols{gap:10px!important}';
const cell = (i: number) => `.bl-map [data-cell="${i}"]`;

const toward = (s: State, goals: number[]) => {
  const route: number[] = [];
  const n = netOf(s);
  costOf(n, goals, undefined, route);
  return route.find((c) => n.near[c].some((j) => s.track[j] >= 0 || j === s.depot)) ?? -1;
};
const need = (s: State) => s.given.filter((_, i) => s.roles[i] === 'builder').map((k) => s.stations[k]);
const hit = (a: State, b: State) => a.stations.some((c) => !reached(netOf(a), c) && reached(netOf(b), c));

/** Builders head for needed stations. The rival, who plays just before you, bends toward the false one, and you lift it once. */
function choose(m: any, seat: number) {
  const s: State = m.state;
  if (s.phase === 'claim') return ['claim', s.given[seat]];
  const rival = s.roles.indexOf('rival'), decoy = s.stations[s.given[rival]];
  const n = netOf(s), r = reach(n);
  const last = s.plays[s.plays.length - 1];
  if (seat === 0 && !s.lifted[0] && last?.seat === rival && last.from < 0 && s.plays.length >= 6 && ends(s, s.plays).includes(last.cell)) return ['lift', last.cell];
  if (seat === rival && gap(n, r, decoy) > 1 && s.plays.length < 12) {
    const c = toward(s, [decoy]);
    if (c >= 0) return ['lay', c];
  }
  return ['lay', toward(s, need(s))];
}

function take(at: (r: any) => number, gaps: number[], tail: number): Take {
  let r: any, i = 0;
  return {
    open: { ...base, css },
    async prepare(s, o) {
      for (let seed = 1; seed < 120; seed++) {
        const m = await s.start({ ...o, seed });
        if (m.state.roles[3] !== 'rival') continue;
        try { r = await s.play(m, undefined, 60, choose); } catch { continue; }
        if (r.match.state.winner !== 'builders' || r.log.at(-1).seat !== 0) continue;
        if (!r.log.some((l: any) => l.move[0] === 'lift')) continue;
        i = at(r);
        if (i < 0) continue;
        return { seed, replay: r.log.slice(0, i) };
      }
      throw new Error('no seed');
    },
    async setup(c) {
      await c.skip(1500, 100);
      await c.around(['.z-rolehead-text', '.bl-map'], 10, 0, true);
    },
    async play(c) {
      await c.rec(0.5);
      for (const [k, g] of gaps.entries()) {
        const { seat, move } = r.log[i + k];
        if (seat === 0) {
          if (move[0] === 'lift') { await c.loc('.z-council-cols button').filter({ hasText: 'Lift track' }).evaluate((e: any) => e.click()); await c.rec(0.7); }
          const p = await c.mid(cell(move[1])); c.tap(p.x, p.y);
          c.mark('m' + k);
          await c.move(move);
        } else { c.mark('m' + k); await c.bot(move); }
        await c.rec(g);
      }
      await c.rec(tail);
    },
  };
}

export default video({
  hook: 'One of these stations is a fake',
  caption: 'Build one railway together while a hidden rival bends the track toward a false station. For 3 to 6 players.',
  takes: {
    a: take((r) => r.log.findIndex((l: any, i: number) => i >= 6 && i + 4 < r.log.length - 3 && [0, 1, 2, 3].some((k) => hit(r.hist[i + k].state, r.hist[i + k + 1].state)) && ![0, 1, 2, 3].some((k) => r.log[i + k].move[0] === 'lift')), [0.9, 0.9, 0.9, 0.9], 0.6),
    b: take((r) => r.log.findIndex((l: any) => l.move[0] === 'lift') - 1, [1.2, 1.3, 0.9], 0.4),
    c: take((r) => r.log.length - 4, [0.7, 0.7, 0.8, 2.2], 0),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Take turns laying track to each station' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Lift a piece that leads the wrong way' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Reach every real station to win' },
  ],
});
