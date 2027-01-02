import { video } from 'kit';
import { courseCell } from 'zolvery';
import { race, LAYOUT, SPACES } from 'repo/games/tibetan-sho/race';
import { tell, racing, stories, last, ours, steer } from './shared/jan1-board';
import type { M } from './shared/paced';

// The first seat builds stacks and hunts rival ones.
const choose = steer(race, (s, m) => {
  const on = s.last?.seat === 0 && s.last.to === m.from ? 5 : 0;
  if (m.hit.length >= 2) return 20 + m.hit.length;
  if (m.joins && m.to < SPACES) return 5 + m.size + m.joins + on;
  return on && m.to < SPACES ? 1 : 0;
});
const cell = (m: M, step: number) => courseCell(race.course(m.a), LAYOUT, last(m).owner, Math.min(step, SPACES));
/** The cells a move crosses. */
const path = (m: M) => { const l = last(m); return Array.from({ length: Math.min(l.to, SPACES) - l.from + 1 }, (_, i) => cell(m, l.from + i)); };

const { match, shot } = racing(race, LAYOUT, {
  choose, open: { level: 'medium', dpr: 3 }, lead: 0.4,
  weight: (m) => last(m).hit.length * 0.25 + (last(m).joins ? 0.3 : 0),
});
const tag = (m: M) => { const l = last(m); return `${l.by}:${l.from}>${l.to}(${l.size})${l.hit.length ? 'X' + l.hit.length : ''}${l.joins ? '+' + l.joins : ''}`; };
const piles = (m: M) => new Set(m.a.at.map((a: number, i: number) => (a >= 0 && a < SPACES ? `${i < m.a.coins}:${a}` : '')).filter(Boolean)).size;
/** How much of the board the moves of `ms` cross, in spaces. */
function span(ms: M[]) {
  const pts = ms.flatMap(path).map((i) => LAYOUT.at[i]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

export default video({
  hook: 'Stack your coins to knock rivals back',
  caption: 'Players in Tibet race stacks of coins around a spiral. Every stack you build or knock out earns another roll.',
  takes: { a: shot(279, 10, 2, { len: 4.6, tail: 0.4 }), b: shot(279, 31, 2, { len: 4.8, tail: 0.8 }), c: shot(279, -3, 3, { len: 5, tail: 1.3 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', aspect: 0.95, cap: 'Land on your own coins to stack them', cam: [{ at: 0, z: 1.35, x: 0.3, y: 0.64, over: 0 }, { at: 'm1-0.4', z: 1.35, x: 0.3, y: 0.38, over: 0.7 }] },
    { take: 'b', from: 0, to: 'end', aspect: 0.95, cap: 'Your stack sends four rivals back', cam: [{ at: 0, z: 1.35, x: 0.65, y: 0.35, over: 0 }, { at: 'm1-0.4', z: 1.3, x: 0.7, y: 0.42, over: 0.7 }] },
    { take: 'c', from: 0, to: 'end', aspect: 0.95, cap: 'Bring your last four coins home', cam: [{ at: 0, z: 1.25, x: 0.5, y: 0.4, over: 0 }, { at: 'm2+0.4', z: 1, x: 0.5, y: 0.3, over: 0.7 }] },
  ],
  find: {
    log: (s, seed) => tell(match, s, +seed, tag),
    story: (s, n = '1500') => stories(match, s, +n, tag, [
      [[2], (ms) => {
        const [x, y] = ms.map(last);
        if (!ours(ms) || x.from < 0 || y.from < 0 || !x.joins || ms.some((m) => last(m).hit.length || span([m]) > 6) || y.to >= SPACES || ms[0].i < 6 || span(ms) > 8.5) return 0;
        const theirs = ms[0].a.at.slice(ms[0].a.coins).filter((a: number) => a >= 0 && a < SPACES).length;
        if (theirs < 2) return 0;
        return (y.joins ? 8 : 0) + (y.from === x.to ? 4 : 0) + x.size + x.joins + y.joins + piles(ms[0]) * 0.5 - span(ms);
      }],
      [[2], (ms) => {
        const [x, y] = ms.map(last);
        if (!ours(ms) || x.from < 0 || y.from < 0 || x.hit.length < 2 || x.size < 2 || y.to >= SPACES || span([ms[0]]) > 6 || y.from !== x.to) return 0;
        return x.hit.length * 5 + y.hit.length * 4 + (y.joins ? 3 : 0) + x.size - span(ms);
      }],
      [[2, 3], (ms) => {
        const x = last(ms[0]), z = last(ms.at(-1)!);
        if (ms[0].seat || ms.some((m) => m.seat && last(m).hit.length) || z.to < SPACES || z.size < 2 || x.from < 0 || z.by > 9) return 0;
        return z.size * 3 + (ours(ms) ? 4 : 0) + (x.hit.length ? 5 : 0) + (x.joins ? 5 : 0) + (z.from === x.to ? 3 : 0) - z.by * 0.5;
      }],
    ]),
  },
});
