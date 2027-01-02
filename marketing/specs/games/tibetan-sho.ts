import { video } from 'kit';
import { race, LAYOUT, SPACES } from 'repo/games/tibetan-sho/race';
import { tell, racing, stories, last, ours, steer } from './shared/jan1-board';
import type { M } from './shared/paced';

// The first seat builds stacks and hunts rival ones.
const choose = steer(race, (s, m) => (m.hit.length >= 2 ? 20 + m.hit.length : m.joins && m.to < SPACES ? 5 + m.size + m.joins + (s.last?.seat === 0 && s.last.to === m.from ? 5 : 0) : 0));
const { match, shot } = racing(race, LAYOUT, { choose, open: { level: 'medium' }, weight: (m) => last(m).hit.length * 0.25 + (last(m).joins ? 0.2 : 0) });
const tag = (m: M) => { const l = last(m); return `${l.by}:${l.from}>${l.to}(${l.size})${l.hit.length ? 'X' + l.hit.length : ''}${l.joins ? '+' + l.joins : ''}`; };
const piles = (m: M) => new Set(m.a.at.map((a: number, i: number) => (a >= 0 && a < SPACES ? `${i < m.a.coins}:${a}` : '')).filter(Boolean)).size;

export default video({
  hook: 'Build a stack of coins that crushes rivals',
  caption: 'Players in Tibet race stacks of coins around a spiral. Every stack you build or knock out earns another roll.',
  takes: { a: shot(97, 12, 3, { len: 5 }), b: shot(97, 20, 3, { len: 5.2 }), c: shot(97, -3, 3, { len: 5.4, tail: 1.2 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Land on your own coins to stack them' },
    { take: 'b', from: 0, to: 'end', cap: 'Your stack sends four rivals back' },
    { take: 'c', from: 0, to: 'end', cap: 'Bring your last three coins home' },
  ],
  find: {
    log: (s, seed) => tell(match, s, +seed, tag),
    story: (s, n = '200') => stories(match, s, +n, tag, [
      [[3], (ms) => {
        const [x, y, z] = ms.map(last);
        if (!ours(ms) || ms.some((m) => last(m).hit.length) || !x.joins || !y.joins || z.joins || z.to >= SPACES || x.from < 0 || ms[0].i < 8) return 0;
        const theirs = ms[0].a.at.slice(ms[0].a.coins).filter((a: number) => a >= 0 && a < SPACES).length;
        if (theirs < 2) return 0;
        return piles(ms[0]) + theirs + y.size + y.joins + (y.from === x.to ? 3 : 0) + (z.from === y.to ? 2 : 0);
      }],
      [[2, 3], (ms) => {
        if (!ours(ms)) return 0;
        const k = ms.findIndex((m) => last(m).hit.length >= 2 && last(m).size >= 2);
        if (k < 0 || k === ms.length - 1 || last(ms.at(-1)!).again) return 0;
        const l = last(ms[k]);
        return l.hit.length * 4 + l.size + l.from * 0.2 + (k === 1 && last(ms[0]).joins ? 3 : 0) + piles(ms[0]) * 0.5;
      }],
      [[2, 3], (ms) => {
        const z = last(ms.at(-1)!);
        if (ms[0].seat || ms.some((m) => m.seat && last(m).hit.length) || z.to < SPACES) return 0;
        if (z.size < 2) return 0;
        return z.size * 3 + (ours(ms) ? 3 : 0) + ms.filter((m) => !m.seat && last(m).hit.length).length * 3 + (z.by > 4 ? 1 : 0);
      }],
    ]),
  },
});
