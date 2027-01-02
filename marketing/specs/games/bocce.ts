import { video, type Take } from 'kit';
import { aimAndPull, chance, linger } from './shared/sports';
import { toShot, type Point } from 'zolvery';
import * as G from 'repo/games/bocce/ground';
import * as B from 'repo/games/bocce/rules';

type Scene = {
  jack: Point; mine: Point[]; theirs: Point[]; scores: number[]; round: number;
  /** Where across the court the throw starts, and the point to aim near. */
  at: number; to: Point; lob?: boolean;
  /** How far past that point to try. */
  reach: [number, number];
  /** Lower is better. Infinity rules a throw out. */
  rate: (end: Point[], t: B.Tally, r: G.Thrown, body: number) => number;
  swing?: number; after?: number;
};

function solve(sc: Scene) {
  const spots: (Point | null)[] = Array(9).fill(null);
  spots[0] = sc.jack;
  sc.mine.forEach((p, i) => (spots[1 + i] = p));
  sc.theirs.forEach((p, i) => (spots[5 + i] = p));
  const body = 1 + sc.mine.length, from: Point = [G.START, sc.at], all = spots.slice();
  all[body] = from;
  const base = Math.atan2(sc.to[1] - from[1], sc.to[0] - from[0]), far = G.gap(from, sc.to);
  let best: { shot: B.Throw; v: number } | null = null;
  for (let k = -6; k <= 6; k++)
    for (let d = sc.reach[0]; d <= sc.reach[1]; d += 8) {
      const a = base + k * 0.006;
      const shot: B.Throw = { ...toShot(Math.cos(a), Math.sin(a), G.powerOf(far + d)), at: sc.at, ...(sc.lob ? { lob: true } : {}) };
      const r = G.play(all, body, shot), t = B.tally(r.spots);
      const v = t.side === 0 && t.points ? sc.rate(r.spots as Point[], t, r, body) : Infinity;
      if (v < (best?.v ?? Infinity)) best = { shot, v };
    }
  if (!best) throw new Error(`no throw in round ${sc.round}`);
  const s = B.start(5, 2, chance(1));
  // An earlier throw from the same place, so the ball waits there.
  const earlier = { seat: 0, from: all, shot: { ...best.shot, lob: undefined }, body: 1, round: sc.round, scores: sc.scores, left: [4, 4] };
  Object.assign(s, { spots, scores: sc.scores, left: [4 - sc.mine.length, 4 - sc.theirs.length], turn: 0, opener: 1, round: sc.round, replays: { count: 12, recent: [JSON.parse(JSON.stringify(earlier))] } });
  return { patch: s, shot: best.shot, from, body, r: G.play(all, body, best.shot, true) };
}

function toss(sc: Scene): Take {
  let f: ReturnType<typeof solve>;
  return {
    open: { seed: 2, count: 2, w: 520, h: 1200, dpr: 2.6, speed: 'normal', hold: true },
    prepare() { f = solve(sc); return { patch: f.patch }; },
    crop: '.z-shots-table', pad: 0,
    async setup(c) {
      await c.skip(600);
      if (sc.lob) { await c.key('2'); await c.skip(300); }
    },
    async play(c) {
      await c.rec(0.2);
      await aimAndPull(c, ['toss', f.shot], f.from, f.shot, { far: 330, swing: sc.swing ?? 0.2, sec: 0.7, pull: 0.5 });
      await c.rec((0.12 + f.r.time) / 1.15);
      await linger(c, sc.after ?? 1, 0.4);
    },
  };
}

const near = (e: Point[], i: number) => G.gap(e[0], e[i]);
const moved = (e: Point[], i: number, was: Point) => G.gap(e[i], was);

const scenes: Record<string, Scene> = {
  // A soft roll that stops beside the pallino.
  a: {
    jack: [560, 250], mine: [[450, 110]], theirs: [[650, 300]], scores: [0, 1], round: 2,
    at: 200, to: [560, 215], reach: [-60, 40],
    rate: (e, _t, r, b) => (r.hits.length ? Infinity : near(e, b)),
  },
  // Over a wall of rival balls.
  b: {
    jack: [760, 250], mine: [[620, 390]], theirs: [[560, 215], [560, 270], [840, 320]], scores: [1, 2], round: 3,
    at: 240, to: [740, 250], lob: true, reach: [-60, 60], swing: -0.2,
    rate: (e, _t, r, b) => (r.hits.some((h) => h.other > 0) || moved(e, 0, [760, 250]) > 30 ? Infinity : near(e, b)),
  },
  // The last ball knocks the leader away and wins.
  c: {
    jack: [620, 230], mine: [[700, 180], [690, 300], [560, 90]], theirs: [[585, 250], [760, 360], [800, 120], [500, 390]], scores: [3, 4], round: 5,
    at: 300, to: [585, 250], reach: [300, 800],
    rate: (e, t, r) => (r.first === 5 && t.points >= 2 && moved(e, 5, [585, 250]) > 150 ? -t.points * 100 + r.time * 20 + moved(e, 0, [620, 230]) : Infinity),
    after: 1.5,
  },
};

const follow = { seg: [[0.1, 'shot'], ['shot', 'rest', 1.4], ['rest', 'end']] as any, aspect: 0.68, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot+0.3', y: 0.3, over: 1.3 }] };

export default video({
  hook: 'Roll your ball closest to the little one',
  caption: 'Bocce for two, or four in pairs. Whoever is behind keeps throwing until they get closer.',
  takes: { a: toss(scenes.a), b: toss(scenes.b), c: toss(scenes.c) },
  parts: [
    { take: 'a', ...follow, cap: 'Get inside the ring to take the lead' },
    { take: 'b', ...follow, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot+0.15', y: 0.2, over: 0.8 }], cap: 'Lob over the balls in your way' },
    { take: 'c', ...follow, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot+0.15', y: 0.45, over: 0.8 }], cap: 'Knock theirs away with your last ball' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes)) {
        try { const f = solve(s); console.log(k, JSON.stringify(f.shot), f.r.time.toFixed(2), JSON.stringify(B.tally(f.r.spots)), JSON.stringify(f.r.spots.map((p) => p && p.map(Math.round)))); }
        catch (e: any) { console.log(k, e.message); }
      }
    },
  },
});
