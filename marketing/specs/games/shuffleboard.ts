import { video, drag, type Take, type Cap } from 'kit';
import { toShot } from 'zolvery';
import * as S from 'repo/games/shuffleboard/table';

async function lens(c: Cap) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.z-shots-table > g') as any).getScreenCTM();
    return [t.a, t.b, t.c, t.d, t.e, t.f];
  });
  return ([x, y]: number[]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
}

const exact = (c: Cap, move: any) => c.ev((move) => {
  const rules = (window as any).cap.rules, call = (rules.plain ??= rules.call);
  rules.call = (op: string, a: any) => call.call(rules, op, op === 'move' && a.seat === 0 ? { ...a, move } : a);
}, move);

type Scene = { mine: number[][]; theirs: number[][]; left: number[]; scores: number[]; round: number; at: number; to: number[]; reach: [number, number]; want: (end: any[], body: number) => boolean };

const spotsOf = (s: Scene) => {
  const spots: any[] = Array(8).fill(null);
  s.mine.forEach((p, i) => (spots[i] = p));
  s.theirs.forEach((p, i) => (spots[4 + i] = p));
  return spots;
};

/** The softest slide along the given line that does what the scene wants. */
function solve(s: Scene) {
  const from = spotsOf(s), body = 4 - s.left[0];
  from[body] = [S.START, s.at];
  for (let d = s.reach[0]; d <= s.reach[1]; d += 4) {
    const shot = toShot(s.to[0] - S.START, s.to[1] - s.at, S.TABLE.powerFor(d) / 1000);
    const r = S.TABLE.roll(from, body, shot);
    const end = r.spots.map((p) => (p && S.worth(p) ? p : null));
    if (s.want(end, body)) return { from, body, shot, r, end };
  }
  throw new Error('no slide found');
}

function slide(s: Scene, after = 1): Take {
  let f: ReturnType<typeof solve>;
  return {
    open: {
      seed: 2, w: 560, h: 1100, dpr: 2.4, speed: 'normal', hold: true,
      patch: { spots: spotsOf(s), left: s.left, scores: s.scores, round: s.round, replays: { count: 12, recent: [] } },
    },
    crop: '.z-shots-table', pad: 0,
    prepare() { f = solve(s); },
    setup: (c) => c.skip(600),
    async play(c) {
      const at = await lens(c), o = f.from[f.body];
      await exact(c, ['slide', { ...f.shot, at: s.at }]);
      await c.rec(0.2);
      await drag(c, [at([S.START, S.H / 2]), at([S.START, (S.H / 2 + s.at) / 2]), at(o)], 0.5, { hold: 0.1, end: 0.1 });
      const B = await c.box('.z-shots-table'), side = Math.max(B.width, B.height);
      const p = (f.shot.power / 1000 - 0.38) / 0.62;
      const len = 16 + Math.max(170, Math.min(300, side * 0.42)) * p;
      const a = at(o), b = at([o[0] + f.shot.x / 100, o[1] + f.shot.y / 100]), l = Math.hypot(b.x - a.x, b.y - a.y);
      const go = (k: number) => ({ x: a.x + ((b.x - a.x) / l) * len * k, y: a.y + ((b.y - a.y) / l) * len * k });
      await drag(c, [a, go(0.2), go(1)], 0.7, { hold: 0.1, end: 0.2 });
      c.mark('shot');
      await c.rec((0.12 + f.r.time) / 1.1 + 0.1);
      c.mark('rest');
      await c.rec(0.15);
      await c.fev(() => { (window as any).__clock.step = async () => 0; });
      await c.rec(after);
    },
  };
}

const scenes: Record<string, Scene> = {
  a: {
    mine: [[700, 110]], theirs: [[800, 150]], left: [3, 3], scores: [0, 0], round: 1,
    at: 290, to: [900, 300], reach: [800, 900], want: (e, b) => e[b] && e[b][0] > 910,
  },
  b: {
    mine: [[720, 320]], theirs: [[880, 170], [600, 90]], left: [2, 2], scores: [2, 0], round: 2,
    at: 130, to: [880, 165], reach: [1000, 1500], want: (e, b) => !e[4] && e[b] && S.worth(e[b]) >= 2 && e[0],
  },
  c: {
    mine: [[760, 330], [560, 150]], theirs: [[900, 90], [640, 370]], left: [1, 0], scores: [4, 5], round: 4,
    at: 260, to: [980, 200], reach: [880, 960], want: (e, b) => e[b] && e[b][0] > 985,
  },
};

// The table is long, so the camera follows the puck from the start to the far end.
const follow = { seg: [[0.1, 'shot'], ['shot', 'rest', 1.5], ['rest', 'end']] as any, aspect: 0.72, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot-0.3', y: 0, over: 0.9 }] };

export default video({
  hook: 'Slide your puck closest to the far end',
  caption: 'Table shuffleboard for two. After all eight pucks, only the player in front scores.',
  takes: { a: slide(scenes.a, 0.8), b: slide(scenes.b, 0.8), c: slide(scenes.c, 1.2) },
  parts: [
    { take: 'a', ...follow, cap: 'Drag farther for a harder slide' },
    { take: 'b', ...follow, cap: 'Knock your rival off the table' },
    { take: 'c', ...follow, cap: 'A puck over the edge scores 4' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes)) {
        try { const f = solve(s); console.log(k, JSON.stringify(f.shot), f.r.time.toFixed(1), JSON.stringify(f.end), JSON.stringify(S.tally(f.end))); }
        catch { console.log(k, 'none'); }
      }
    },
  },
});
