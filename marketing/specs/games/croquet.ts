import { video, type Cam, type Take } from 'kit';
import { aimAndPull, linger } from './shared/sports';
import { toShot, type Point } from 'zolvery';
import * as L from 'repo/games/croquet/lawn';

const C = L.COURSES.full;

type Hit = {
  /** Where to aim and how far the ball would roll on open grass. */
  to: Point | ((s: L.State) => Point);
  d: number;
  kind?: L.Kind;
  want: (o: L.Outcome, s: L.State) => boolean;
  /** Seconds of the roll to show, when the end of it drags. */
  cut?: number;
  swing?: number;
  far?: number;
  /** More of the lawn to keep in view. */
  also?: Point[];
};
type Scene = { spots: Point[]; scores: number[]; round: number; hits: Hit[]; still?: boolean; pan?: string; after?: number; live?: number };

/** Plays a scene through with the game's rules, nudging each stroke until it does what is wanted. */
function solve(sc: Scene) {
  const s = L.start('full', sc.spots.length);
  Object.assign(s, { spots: sc.spots.map((p) => [...p]), scores: [...sc.scores], round: sc.round, replays: { count: 14, recent: [] } });
  const patch = structuredClone(s);
  const hits = sc.hits.map((h, i) => {
    const from = s.spots[s.beside >= 0 ? s.beside : 0]!, to = typeof h.to === 'function' ? h.to(s) : h.to;
    const base = Math.atan2(to[1] - from[1], to[0] - from[0]);
    for (const turn of [0, 0.01, -0.01, 0.02, -0.02, 0.04, -0.04, 0.07, -0.07])
      for (const f of [1, 1.1, 0.9, 1.2, 0.8, 1.35, 1.5]) {
        const stroke: L.Stroke = toShot(Math.cos(base + turn), Math.sin(base + turn), C.lawn.powerFor(h.d * f) / 1000);
        if (h.kind) stroke.kind = h.kind;
        const r = L.ready(s, stroke, h.kind), o = L.judge(s, r);
        if (!h.want(o, s)) continue;
        const l = Math.hypot(stroke.x, stroke.y), back: Point = [from[0] - (stroke.x / l) * 70, from[1] - (stroke.y / l) * 70];
        const seen = [r.from[0]!, back, ...(h.also ?? []), ...o.scored.map((p) => L.targetOf(C, p.n - 1))];
        const roll = r.ground.roll(r.from, 0, r.shot, { record: true });
        const time = Math.min(roll.time, h.cut ?? Infinity);
        const row = roll.track!.frames[Math.min(roll.track!.frames.length - 1, Math.round(time * roll.track!.rate))];
        r.from.forEach((p, j) => { const q: Point = [row[2 * j], row[2 * j + 1]]; if (L.dist(p!, q) > 5) seen.push(p!, q); });
        L.strike(s, stroke);
        return { h, from, stroke, o, time, seen };
      }
    throw new Error(`no stroke ${i} in round ${sc.round}`);
  });
  return { patch, hits };
}

const M = 22, ASPECT = 0.9, WIDE = L.H + 2 * M, TALL = L.W + 2 * M;
/** A camera on the upright lawn that holds these points. */
function view(ps: Point[]) {
  const xs = ps.map((p) => p[1] + M), ys = ps.map((p) => L.W - p[0] + M);
  const span = (v: number[]) => [Math.min(...v), Math.max(...v)];
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  const w = Math.max(x1 - x0 + 130, (y1 - y0 + 130) * ASPECT, 360);
  return { z: +Math.max(1, WIDE / w).toFixed(2), x: +((x0 + x1) / 2 / WIDE).toFixed(3), y: +((y0 + y1) / 2 / TALL).toFixed(3) };
}
/** Follows the play from one stroke to the next, or holds both in one view. */
const camera = (sc: Scene, f: ReturnType<typeof solve>): Cam[] => sc.still
  ? [{ at: 0, ...view(f.hits.flatMap((h) => h.seen)), over: 0 }]
  : [{ at: 0, ...view(f.hits[0].seen), over: 0 }, { at: sc.pan ?? 'next1', ...view(f.hits[1].seen), over: sc.pan ? 1.1 : 0.6 }];

function scene(sc: Scene, f: ReturnType<typeof solve>): Take {
  return {
    open: { seed: 3, settings: { lawn: 'classic' }, count: sc.spots.length, w: 560, h: 1100, dpr: 3.2, speed: 'normal', hold: true, patch: f.patch },
    crop: '.z-shots-table', pad: 0,
    setup: (c) => c.skip(600),
    async play(c) {
      await c.rec(0.2);
      for (const [i, x] of f.hits.entries()) {
        const last = i === f.hits.length - 1;
        if (x.stroke.kind) { await c.key(String(L.KINDS.indexOf(x.stroke.kind) + 1)); await c.rec(0.15); }
        await aimAndPull(c, ['hit', x.stroke], x.from, x.stroke, { far: x.h.far ?? 180, swing: x.h.swing ?? 0.3, sec: i ? 0.5 : 0.7, pull: 0.45, mark: i ? `shot${i}` : 'shot' });
        await c.rec((0.12 + x.time) / 1.15);
        if (!last) {
          // Skip the pause before the next stroke.
          await c.skip(((x.o.roll.time - x.time + 1.1) / 1.15) * 1000);
          c.mark(`next${i + 1}`);
        }
      }
      await linger(c, sc.after ?? 1, sc.live ?? 0.5);
    },
  };
}

const [A, B, , , , F] = C.route;
const made = (o: L.Outcome) => o.scored.length === 1 && o.scored[0].ball === 0;
const rival = (i: number) => (s: L.State) => s.spots[i]!;

const scenes: Record<string, Scene> = {
  // Through the first hoop and on to the second.
  a: {
    spots: [[120, 165], [470, 230], [560, 420], [800, 320]], scores: [0, 1, 2, 1], round: 3,
    hits: [
      { to: [A.x, A.y], d: 380, far: 130, cut: 1.5, also: [[A.x, A.y - 60]], want: (o) => made(o) && o.hit < 0 && !o.roll.hits.length && o.spots[0]![0] > 470 },
      { to: [B.x, B.y], d: 290, swing: 0, want: (o) => made(o) && o.hit < 0 && !o.roll.hits.length },
    ],
    pan: 'shot+0.6', after: 0.8,
  },
  // Hit a rival waiting at their hoop, then send them away.
  b: {
    spots: [[560, 400], [770, 455], [400, 200], [640, 110]], scores: [4, 2, 1, 1], round: 6, still: true,
    hits: [
      { to: rival(1), d: 330, far: 160, swing: -0.3, want: (o) => o.hit === 1 && !o.scored.length },
      { to: (s) => [s.spots[1]![0] + 60, s.spots[1]![1] - 200], d: 200, kind: 'knock', far: 140, swing: 0.35, also: [[710, 450]], want: (o, s) => !o.scored.length && o.hit < 0 && o.roll.hits.length === 1 && L.dist(o.spots[1]!, s.spots[1]!) > 150 },
    ],
    after: 0.8, live: 0.3,
  },
  // Through the last hoop and into the stake.
  c: {
    spots: [[170, 285], [760, 330], [420, 420], [560, 190]], scores: [5, 4, 3, 2], round: 9, still: true,
    hits: [
      { to: [F.x, F.y], d: 190, far: 130, also: [[C.stake[0] + 70, C.stake[1]]], want: (o) => made(o) && o.hit < 0 && o.spots[0]![0] < 420 },
      { to: C.stake, d: 260, swing: 0, cut: 0.9, also: [[F.x, F.y]], want: (o) => o.home === 0 },
    ],
    after: 1.2, live: 0.1,
  },
};
const films = { a: solve(scenes.a), b: solve(scenes.b), c: solve(scenes.c) };

const part = (take: keyof typeof films, cap: string) => ({
  take, cap, aspect: ASPECT, cam: camera(scenes[take], films[take]),
  seg: [[0.1, 'shot', 1.2], ['shot', 'next1', 1.5], ['next1', 'shot1', 1.2], ['shot1', 'rest', 1.4], ['rest', 'end']] as any,
});

export default video({
  hook: 'Race your friends through the hoops',
  caption: 'Lawn croquet for up to four. Every hoop earns another shot, and hitting a rival earns two.',
  takes: { a: scene(scenes.a, films.a), b: scene(scenes.b, films.b), c: scene(scenes.c, films.c) },
  parts: [
    part('a', 'Each hoop earns you another shot'),
    part('b', 'Hit a rival, then knock them away'),
    part('c', 'Hit the stake after the last hoop to win'),
  ],
  find: {
    scenes() {
      console.log(JSON.stringify(C.route));
      for (const [k, s] of Object.entries(scenes)) {
        try { for (const x of solve(s).hits) console.log(k, JSON.stringify(x.stroke), x.o.roll.time.toFixed(2), JSON.stringify(x.o.scored), JSON.stringify(x.o.spots.map((p) => p!.map(Math.round)))); }
        catch (e: any) { console.log(k, e.message); }
      }
    },
  },
});
