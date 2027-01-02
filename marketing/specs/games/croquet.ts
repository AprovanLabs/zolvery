import { video, type Take } from 'kit';
import { aimAndPull, linger } from './shared/sports';
import type { Point } from 'zolvery';
import * as L from 'repo/games/croquet/lawn';
import type { Garden } from 'repo/games/croquet/plan';

type Hit = {
  stroke: L.Stroke;
  /** Seconds of the roll to show, when the end of it drags. */
  cut?: number;
  swing?: number;
  far?: number;
};
/** A position in a garden the game generated, with strokes found ahead of time. */
type Scene = { garden: Garden; spots: Point[]; scores: number[]; round: number; left?: number; run?: number; hits: Hit[]; after?: number; live?: number };

/** Plays a scene through with the game's rules. */
function solve(sc: Scene) {
  const s = L.start('full', sc.spots.length);
  Object.assign(s, { garden: sc.garden, spots: sc.spots.map((p) => [...p]), scores: [...sc.scores], round: sc.round, left: sc.left ?? 1, run: sc.run ?? 0, replays: { count: 14, recent: [] } });
  const C = L.courseOf(s), patch = structuredClone(s);
  const hits = sc.hits.map((h, i) => {
    const { stroke } = h;
    if (s.turn !== 0 || s.over) throw new Error(`no turn for stroke ${i} in round ${sc.round}`);
    const from = s.spots[s.beside >= 0 ? s.beside : 0]!;
    const r = L.ready(s, stroke, stroke.kind), o = L.judge(s, r);
    if (i === sc.hits.length - 1 && !o.scored.length && !stroke.kind) throw new Error(`the last stroke in round ${sc.round} missed`);
    const l = Math.hypot(stroke.x, stroke.y), back: Point = [from[0] - (stroke.x / l) * 70, from[1] - (stroke.y / l) * 70];
    const seen: Point[] = [r.from[0]!, back, ...o.scored.map((p) => L.targetOf(C, p.n - 1))];
    const time = Math.min(o.roll.time, h.cut ?? Infinity), { frames, rate } = o.roll.track!;
    const shown = frames.slice(0, Math.round(time * rate) + 1);
    r.from.forEach((p, j) => {
      const way = shown.map((f): Point => [f[2 * j], f[2 * j + 1]]);
      if (L.dist(p!, way[way.length - 1]) > 5) seen.push(...way.filter((_, n) => n % 6 === 0), way[way.length - 1]);
    });
    L.strike(s, stroke);
    return { h, from, stroke, o, time, seen };
  });
  return { patch, hits };
}

const M = 22, ASPECT = 0.9, WIDE = L.H + 2 * M, TALL = L.W + 2 * M;
/** A camera on the upright lawn that holds these points. */
function view(ps: Point[]) {
  const xs = ps.map((p) => p[1] + M), ys = ps.map((p) => L.W - p[0] + M);
  const span = (v: number[]) => [Math.min(...v), Math.max(...v)];
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  const w = Math.max(x1 - x0 + 140, (y1 - y0 + 140) * ASPECT, 420);
  return { z: +Math.max(1, WIDE / w).toFixed(2), x: +((x0 + x1) / 2 / WIDE).toFixed(3), y: +((y0 + y1) / 2 / TALL).toFixed(3) };
}

function scene(sc: Scene, f: ReturnType<typeof solve>): Take {
  return {
    open: { seed: 3, count: sc.spots.length, w: 560, h: 1100, dpr: 3.2, speed: 'normal', hold: true, patch: f.patch },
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

const scenes: Record<string, Scene> = {
  // Curve off a slope around a rock, then through the hoop.
  a: {
    garden: {
      style: 'island', stake: [360, 360],
      hoops: [[289, 457, 1], [649, 487, 1], [739, 97, -1], [229, 157, -1], [709, 247, 1], [199, 277, -1]],
      solids: [[2, 419, 231, 541, 369, 52], [1, 343, 600, 362, 541, 13], [3, 607, 144, 607, 144, 24]],
      slopes: [[0, 401, 96, 450, 106, 85, -20, 98, 180], [1, 454, 479, 454, 479, 86, 0, 0, 120], [0, 817, 353, 848, 262, 81, -95, -32, 180]],
    },
    spots: [[616, 272], [260, 80], [320, 260], [580, 80]], scores: [3, 3, 1, 2], round: 5, left: 2, run: 1,
    hits: [{ stroke: { x: -7098, y: -10000, power: 448 }, far: 160, cut: 2.6 }, { stroke: { x: -10000, y: -2195, power: 235 }, swing: 0, cut: 0.9 }],
    after: 0.8,
  },
  // Bank off a wall into a rival, then send them away.
  b: {
    garden: {
      style: 'fort', stake: [540, 270],
      hoops: [[227, 144, 1], [797, 264, 1], [647, 504, -1], [257, 444, -1], [467, 144, 1], [617, 384, 1]],
      solids: [[1, 241, 231, 241, 369, 13], [1, 241, 231, 173, 231, 13], [1, 241, 369, 173, 369, 13], [1, 444, 232, 444, 346, 13], [1, 444, 289, 399, 289, 13], [1, 723, 203, 668, 203, 13], [1, 723, 203, 723, 163, 13], [2, 763, 405, 763, 405, 25]],
      slopes: [[0, 891, 395, 866, 450, 89, -91, -42, 180], [2, 430, 492, 430, 492, 87, 0, 0, 75], [2, 554, 112, 554, 112, 80, 0, 0, 75]],
    },
    spots: [[534, 436], [405, 166], [560, 200], [660, 320]], scores: [3, 2, 1, 2], round: 6,
    hits: [{ stroke: { x: -10000, y: -5271, power: 612 }, far: 160, swing: -0.3, cut: 1.5 }, { stroke: { x: -2679, y: 10000, power: 295, kind: 'knock' }, far: 140, swing: 0.35, cut: 1.3 }],
    after: 0.8, live: 0.3,
  },
  // Through the last hoop and across a slope into the stake.
  c: {
    garden: {
      style: 'gates', stake: [510, 300],
      hoops: [[256, 288, 1], [796, 228, 1], [766, 438, -1], [226, 498, -1], [286, 108, 1], [736, 108, -1]],
      solids: [[0, 357, 168, 357, 214, 13], [0, 357, 385, 357, 441, 13], [0, 624, 157, 624, 185, 13], [0, 624, 345, 624, 454, 13], [3, 137, 168, 137, 168, 21]],
      slopes: [[0, 541, 117, 470, 204, 79, 78, 63, 180], [2, 461, 402, 461, 402, 87, 0, 0, 75], [1, 597, 533, 597, 533, 80, 0, 0, 120]],
    },
    spots: [[826, 138], [600, 240], [740, 300], [860, 400]], scores: [5, 3, 1, 2], round: 10,
    hits: [{ stroke: { x: -10000, y: -3333, power: 243 }, far: 130, cut: 1.2 }, { stroke: { x: -10000, y: 2507, power: 355 }, swing: 0.3, cut: 2.05 }],
    after: 1.1, live: 0.1,
  },
};
const films = { a: solve(scenes.a), b: solve(scenes.b), c: solve(scenes.c) };

const part = (take: keyof typeof films, cap: string) => ({
  take, cap, aspect: ASPECT, cam: [{ at: 0, ...view(films[take].hits.flatMap((h) => h.seen)), over: 0 }],
  seg: [[0.1, 'shot', 1.3], ['shot', 'next1', 1.6], ['next1', 'shot1', 1.4], ['shot1', 'rest', 1.5], ['rest', 'end']] as any,
});

export default video({
  hook: 'Every game of croquet has its own garden',
  caption: 'Croquet for up to four, with fresh hedges, rocks, and slopes each time. Every hoop earns another shot.',
  takes: { a: scene(scenes.a, films.a), b: scene(scenes.b, films.b), c: scene(scenes.c, films.c) },
  parts: [
    part('a', 'Use a slope to curve around a rock'),
    part('b', 'Bank off a wall to reach a rival'),
    part('c', 'Hit the stake after the last hoop to win'),
  ],
});
