import { video, drag, type Take, type Cap } from 'kit';
import { toShot } from 'zolvery';
import * as K from 'repo/games/crokinole/board';
import { opening } from 'repo/games/crokinole/bot';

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

type Scene = { mine: number[][]; theirs: number[][]; left: number[]; scores: number[]; sunk: number[]; round: number; target: number[]; starts: number[]; want: (j: any, r: any, body: number) => boolean };

const spotsOf = (s: Scene) => {
  const spots: any[] = Array(12).fill(null);
  s.mine.forEach((p, i) => (spots[i * 2] = [K.C + p[0], K.C + p[1]]));
  s.theirs.forEach((p, i) => (spots[i * 2 + 1] = [K.C + p[0], K.C + p[1]]));
  return spots;
};

/** The first flick from the given starts that does what the scene wants. */
function solve(s: Scene) {
  const spots = spotsOf(s), body = (6 - s.left[0]) * 2;
  const to = [K.C + s.target[0], K.C + s.target[1]];
  for (const at of s.starts) {
    const o = K.spotAt(0, at), d = Math.hypot(to[0] - o[0], to[1] - o[1]);
    const a = Math.atan2(to[1] - o[1], to[0] - o[0]);
    spots[body] = o;
    for (const k of [0, 0.01, -0.01, 0.02, -0.02, 0.03, -0.03, 0.045, -0.045, 0.06, -0.06])
      for (const more of [55, 80, 150, 300, 450, 600, 800, 1000, 1200]) {
        const shot = toShot(Math.cos(a + k), Math.sin(a + k), Math.min(0.84, K.BOARD.powerFor(d + more) / 1000));
        const r = K.BOARD.roll(spots, body, shot), j = K.judge(spots, body, r);
        if (!j.foul && r.time < 3.2 && s.want(j, r, body)) return { from: spots.slice(), body, shot, at, r, j };
      }
  }
  throw new Error('no flick found');
}

function flick(s: Scene, after = 1): Take {
  let f: ReturnType<typeof solve>;
  return {
    open: {
      seed: 2, w: 480, h: 760, dpr: 2.4, speed: 'normal', hold: true,
      css: '.z-shots-tools{display:none!important}',
      patch: { spots: spotsOf(s), left: s.left, scores: s.scores, sunk: s.sunk, round: s.round, replays: { count: 12, recent: [] } },
    },
    prepare() { f = solve(s); },
    async setup(c) {
      await c.skip(600);
      const B = await c.box('.z-power'), T = await c.box('.z-shots-table');
      c.setClip({ x: 0, y: 0, width: c.w, height: Math.max(B.y + B.height, T.y + T.height) + 6 });
    },
    async play(c) {
      const at = await lens(c), o = f.from[f.body], st = await c.state();
      const plan = opening(st);
      await exact(c, ['flick', { ...f.shot, at: f.at }]);
      await c.rec(0.2);
      if (Math.abs(plan.at - f.at) > 4) {
        const path = [0, 0.25, 0.5, 0.75, 1].map((u) => at(K.spotAt(0, Math.round(plan.at + (f.at - plan.at) * u))));
        await drag(c, path, 0.6, { hold: 0.1, end: 0.1 });
      }
      const a = Math.atan2(f.shot.y, f.shot.x), far = 300;
      const aim = (k: number) => at([o[0] + Math.cos(a + k) * far, o[1] + Math.sin(a + k) * far]);
      await drag(c, [aim(0.25), aim(0.1), aim(-0.04), aim(0)], 0.7, { hold: 0.1, end: 0.1 });
      const bar = await c.box('.z-power'), bx = bar.x + bar.width / 2, by = bar.y + 24;
      const p = (f.shot.power / 1000 - 0.16) / 0.68;
      await drag(c, [{ x: bx, y: by }, { x: bx, y: by + bar.height * 0.72 * Math.max(0.2, p) }], 0.6, { end: 0.15 });
      c.mark('shot');
      await c.rec((0.12 + f.r.time) / 1.25);
      c.mark('rest');
      await c.rec(Math.min(after, 0.4));
      await c.fev(() => { (window as any).__clock.step = async () => 0; });
      await c.rec(after - 0.4);
    },
  };
}

const range = (a: number, b: number, by = 4) => Array.from({ length: Math.floor((b - a) / by) + 1 }, (_, i) => a + i * by);
const gone = (j: any, i: number) => !j.spots[i];

const scenes: Record<string, Scene> = {
  // Knock a rival disc off and stay in the inner ring.
  a: {
    mine: [[-95, -60]], theirs: [[30, -90]], left: [4, 4], scores: [0, 0], sunk: [0, 0], round: 1,
    target: [30, -90], starts: range(-50, 60),
    want: (j, r, b) => gone(j, 1) && !j.twenties.length && j.spots[b] && K.worth(j.spots[b]) === 15 && j.spots[0],
  },
  // Clip a rival disc and drop into the center.
  b: {
    mine: [[-150, -150]], theirs: [[-40, 110]], left: [4, 4], scores: [15, 0], sunk: [0, 0], round: 3,
    target: [-40, 110], starts: range(-70, 10, 2),
    want: (j, r, b) => j.twenties.length === 1 && j.twenties[0] === b && gone(j, 1),
  },
  // The last disc of the round takes the lead.
  c: {
    mine: [[-90, -70], [-200, 60], [90, -210]], theirs: [[40, 110], [-210, -170]], left: [1, 0], scores: [35, 25], sunk: [0, 1], round: 4,
    target: [40, 110], starts: range(-10, 70, 2),
    want: (j, r, b) => { const t = K.tally(j.spots, [1, 1]); return j.twenties.length === 1 && j.twenties[0] === b && gone(j, 1) && t.side === 0 && t.points >= 15; },
  },
};

export default video({
  hook: 'Flick your discs toward the middle',
  caption: 'Crokinole for two, or four playing in pairs. The rings are worth 5, 10, and 15.',
  takes: { a: flick(scenes.a), b: flick(scenes.b, 1.2), c: flick(scenes.c, 1.6) },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Knock your rival off the board' },
    { take: 'b', from: 0.1, to: 'end', cap: 'The center hole is worth 20' },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last disc wins the game' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes)) {
        try {
          const f = solve(s);
          console.log(k, f.at, JSON.stringify(f.shot), f.r.time.toFixed(1), JSON.stringify(K.tally(f.j.spots, [s.sunk[0] + f.j.twenties.length, s.sunk[1]])));
        } catch (e) { console.log(k, 'none'); }
      }
    },
  },
});
