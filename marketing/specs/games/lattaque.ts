import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { fight, rankOf } from 'repo/games/lattaque/rules';

const F = (m: any): [number, number] | null => (m.mv[0] === 'move' ? m.b.recent.at(-1).fight : null);
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'move');
const beats = (m: any) => { const f = F(m); return !!f && f[1] <= 6 && f[0] > 1 && fight(...f) === 1; };
const upset = (m: any) => F(m)?.[0] === 1 && F(m)?.[1] === 6 && !!m.a.shown[m.mv[1].to];

const GAME = {
  open: { css: '.la-hint,.la-foot,.z-reference{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 120,
  w: (m: any) => (m.seat ? 0.8 : 1.2) + (F(m) ? 0.8 : 0),
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Your weakest soldier can beat their strongest',
  caption: "Hide your flag and hunt for theirs. Based on the French game L'Attaque by Hermance Edan.",
  takes: { a: shot(103, 28, 3), b: shot(28, 28, 3, { w: (m) => (m.k === 1 ? 1.6 : m.k ? 1.4 : 0.8) }), c: shot(10, -3, 3, { open: { css: '.la-foot,.z-reference{display:none!important}' }, crop: ['.z-seats', '.la-hint'] }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'A higher number wins the attack' },
    { take: 'b', from: 0, to: 'end', cap: 'Your 1 beats their 6 when it attacks' },
    { take: 'c', from: 0, to: 'end', cap: 'Find their flag in the back row' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ok(ms) && ms[0].i >= 6 && !F(ms[0]) && !F(ms[1]) && beats(ms[2]) && !ms[2].a.shown[ms[2].mv[1].to] && F(ms[2])![1] + ms[0].i / 10],
      b: [3, (ms) => ok(ms) && (upset(ms[0]) || upset(ms[2])) && ms.filter(upset).length * 5 + (upset(ms[2]) ? 2 : 0) + (F(ms[1]) ? 0 : 1)],
      end: [3, (ms) => ok(ms) && ms[2].b.over === 'flag' && rankOf(ms[2].a.board[ms[2].mv[1].from]) + (beats(ms[0]) ? 6 : 0) + Math.min(ms[0].i, 30) / 10],
    }, 300),
  },
});
