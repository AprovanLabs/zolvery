import { video, type Cap } from 'kit';
import { paced, type M, at, tap } from './shared/paced';
import { INN, choices, readValley, remaining } from 'repo/games/forkfoot/valley';

const V = (m: any) => readValley(m.a.forks);
const opts = (m: any) => choices(V(m), m.a.sides, m.seat, m.a.dice[0]);
const ch = (m: any) => opts(m).find((o) => o.from === m.mv[1].from && o.to === m.mv[1].to)!;
const hit = (m: any) => m.b.last.hit >= 0;
const inn = (m: any) => V(m).kind[m.mv[1].to] === INN;
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.b.passed.length);

const GAME = {
  open: { w: 460, h: 760, css: '.z-dice-foot,.z-status{display:none!important}' },
  crop: ['.ff-board', '.z-dice-row'],
  lead: 0.5,
  w: (m: any) => (m.seat ? 0.9 : 1.3),
  act: (c: Cap, m: any) => tap(c, m.mv[1].to),
};
const { shot, search } = paced(GAME as any);

/** Crops to the stretch of the valley these moves cross. */
const near = {
  lead: 0.4,
  async setup(c: Cap, ms: M[]) {
    const b = await c.box('.ff-board');
    const ys = await Promise.all(ms.flatMap((m) => [m.mv[1].from, m.mv[1].to]).map(async (i) => (await c.mid(at(i))).y));
    const h = Math.min(b.height, Math.max(b.width * 0.95, Math.max(...ys) - Math.min(...ys) + 130));
    const y = Math.max(b.y, Math.min(b.y + b.height - h, (Math.max(...ys) + Math.min(...ys)) / 2 - h / 2));
    c.setClip({ x: b.x, y, width: b.width, height: h });
  },
};

export default video({
  hook: 'Take the muddy shortcut or stop at an inn',
  caption: 'Race two travelers to the top with up to four players. Inns on the long road earn an extra roll.',
  takes: { a: shot(145, 6, 3), b: shot(85, 12, 3, near), c: shot(199, -3, 3, { ...near, len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Roll and pick a road at each fork' },
    { take: 'b', from: 0, to: 'end', cap: 'Rest at an inn, then knock a rival back' },
    { take: 'c', from: 0, to: 'end', cap: 'Get both travelers to the flag first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ok(ms) && ms[0].i >= 3 && ms[0].mv[1].from > 0 && new Set(opts(ms[0]).filter((o) => o.from === ms[0].mv[1].from).map((o) => o.way)).size === 2 && !ms.some(hit) && ms[2].seat === 1 && ms.reduce((n, m) => n + ch(m).path.length, 0)],
      b: [3, (ms) => ok(ms) && hit(ms[1]) && ms[1].seat === 0 && inn(ms[0]) && ms[2].seat === 1 && V(ms[1]).cost[0] - V(ms[1]).cost[ms[1].mv[1].to] + 1],
      end: [3, (ms) => ok(ms) && ms[2].seat === 0 && ms[2].b.sides[0].every((p: number) => p === V(ms[2]).end) && 20 - remaining(V(ms[2]), ms[2].b.sides[1]) + (inn(ms[1]) ? 3 : 0)],
    }, 200),
  },
});
