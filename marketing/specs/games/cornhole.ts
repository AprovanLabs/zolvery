import { video, type Take } from 'kit';
import { exact, linger, push } from './shared/sports';
import { aimFor, HAND_AT } from 'repo/games/cornhole/aim';
import * as C from 'repo/games/cornhole/board';

type Scene = {
  mine: number[][];
  theirs: number[][];
  sunk: number[];
  left: number[];
  scores: number[];
  round: number;
  style: C.Style;
  /** The mark to aim near, and how far past it to try. */
  to: number[];
  reach?: number;
  want: (r: any, body: number) => boolean;
  after?: number;
};

const spotsOf = (s: Scene) => {
  const spots: any[] = Array(8).fill(null);
  s.mine.forEach((p, i) => (spots[i] = p));
  s.theirs.forEach((p, i) => (spots[4 + i] = p));
  return spots;
};

/** The middle of the throws near the given mark that do what the scene wants. */
function solve(s: Scene) {
  const spots = spotsOf(s), body = 4 - s.left[0];
  for (const k of [0, -4, 4, -8, 8, -14, 14]) {
    const hits = [];
    for (let d = 0; d <= (s.reach ?? 200); d += 6) {
      const mark: [number, number] = [s.to[0] + k, s.to[1] - d];
      const t = C.aimAt(mark, s.style), r = C.fly(spots, body, t);
      if (s.want(r, body)) hits.push({ t, r, mark });
      else if (hits.length > 2) break;
    }
    if (hits.length) return hits[hits.length >> 1];
  }
  throw new Error('no throw found');
}

function toss(s: Scene): Take {
  let f: ReturnType<typeof solve>;
  return {
    open: {
      seed: 2, w: 520, h: 900, dpr: 2.4, speed: 'normal', hold: true,
      patch: { spots: spotsOf(s), sunk: s.sunk, left: s.left, scores: s.scores, round: s.round, turn: 0, first: s.left[0] < s.left[1] ? 1 : 0, replays: { count: 12, recent: [] } },
    },
    prepare() { f = solve(s); },
    async setup(c) {
      await c.skip(600);
      if (s.style === 'lob') { await c.key('2'); await c.skip(300); }
      // Trim some of the grass around the board.
      const b = await c.box('.z-shots-table'), cut = b.width * 0.08, top = b.height * 0.04;
      c.setClip({ x: b.x + cut, y: b.y + top, width: b.width - 2 * cut, height: b.height - top });
    },
    async play(c) {
      await exact(c, ['toss', f.t]);
      await c.rec(0.2);
      const { toward, power } = aimFor(f.mark);
      await push(c, HAND_AT, toward, power, { sec: 1, swing: 0.08, end: 0.4 });
      const end = Math.max(f.r.time, ...f.r.drops.map((d) => d.t + 0.3));
      await c.rec((0.12 + end) / 1.2);
      await linger(c, s.after ?? 1.2, s.after ? 1.5 : 0.4);
    },
  };
}

const sunk = (r: any, i: number) => r.drops.some((d: any) => d.body === i && d.hole >= 0);

const scenes: Record<string, Scene> = {
  // A slide up the middle into the hole.
  a: {
    mine: [[60, 250]], theirs: [[205, 190]], sunk: [0, 0], left: [3, 3], scores: [2, 1], round: 2,
    style: 'slide', to: [130, 160], want: (r, b) => sunk(r, b),
  },
  // A lob over a rival bag in front of the hole.
  b: {
    mine: [[70, 330]], theirs: [[130, 190], [195, 300]], sunk: [0, 0], left: [3, 2], scores: [3, 3], round: 3,
    style: 'lob', to: [130, 130], reach: 50, want: (r) => r.touch === 'hole',
  },
  // The last bag pushes a friendly one in, follows it, and wins.
  c: {
    mine: [[128, 165], [60, 300], [75, 400]], theirs: [[200, 120], [80, 90], [195, 280], [190, 390]],
    sunk: [0, 0], left: [1, 0], scores: [3, 6], round: 5,
    style: 'slide', to: [128, 160], reach: 260, want: (r, b) => sunk(r, 0) && sunk(r, b) && r.drops.length === 2, after: 1.8,
  },
};

// The camera rises a little with each bag.
const follow = { from: 0.1, to: 'end', aspect: 0.55, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot', y: 0, over: 0.7 }] };

export default video({
  hook: 'Land a bag in the hole for three',
  caption: 'Backyard cornhole for two. A bag in the hole scores three and a bag on the board scores one.',
  takes: { a: toss(scenes.a), b: toss(scenes.b), c: toss(scenes.c) },
  parts: [
    { take: 'a', ...follow, cap: 'Let a low throw slide up the board' },
    { take: 'b', ...follow, cap: 'Lob over a bag blocking the way' },
    { take: 'c', ...follow, cap: 'Push yours in and follow it to win' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes)) {
        try { const f = solve(s); console.log(k, f.mark, f.r.touch, f.r.time.toFixed(2), JSON.stringify(f.r.drops)); } catch { console.log(k, 'none'); }
      }
    },
  },
});
