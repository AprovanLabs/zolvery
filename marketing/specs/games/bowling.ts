import { video, drag, type Take } from 'kit';
import { exact, lens, linger, push } from './shared/sports';
import { suggest } from 'repo/games/bowling/bot';
import * as L from 'repo/games/bowling/lane';
import { makeShow } from 'repo/games/bowling/show';
import { onTable, RANGE, toward } from 'repo/games/bowling/swing';

type Scene = {
  rolls: number[][];
  /** Pins left standing for a spare, counted from 1 at the front. */
  left?: number[];
  /** Where the ball starts across the lane and where it arrives. */
  at: number;
  to: number[];
  hook?: number;
  after?: number;
};

const rackOf = (s: Scene) => (s.left ? s.left.reduce((r, n) => r | (1 << (n - 1)), 0) : L.FULL);

/** The first throw near the given line that clears the pins. */
function solve(s: Scene) {
  const rack = rackOf(s), hook = s.hook ?? 0;
  const front = L.SPOTS.find((_, i) => L.up(rack, i))!;
  for (let seed = 40; seed < 80; seed++)
    for (const power of [68, 62, 74])
      for (let d = 0; d <= s.to[1] - s.to[0]; d += 0.5) {
        const x = s.to[0] + d;
        const t = L.toThrow(s.at, L.through(s.at, x, front[1], hook, power), hook, power);
        if (L.gutterAt(t) >= 0 && L.gutterAt(t) < L.HEAD) continue;
        if (L.roll(rack, t, seed).left === 0) return { t, rack, seed, show: makeShow({ throw: t, rack, seed, knocked: L.count(rack), call: s.left ? 'spare' : 'strike', streak: 1 } as any) };
      }
  throw new Error('no throw found');
}

function bowl(s: Scene): Take {
  let f: ReturnType<typeof solve>;
  return {
    open: { seed: 3, w: 480, h: 1000, dpr: 2.4, speed: 'normal', hold: true },
    prepare() {
      f = solve(s);
      // The last ball at a full rack sets where this one waits.
      const start = L.toThrow(s.at, s.at, f.t.hook, 60);
      const prior = { seat: 0, throw: start, rack: L.FULL, seed: 7, n: 0, frame: 0, knocked: s.rolls[0][0], call: '', streak: 0 };
      return { patch: { rolls: s.rolls, rack: f.rack, seed: f.seed, turn: 0, replays: { count: 9, recent: [prior] } } };
    },
    crop: '.z-shots-table', pad: 0,
    setup: (c) => c.skip(600),
    async play(c) {
      const at = await lens(c), o = onTable(f.t.at / 10, 0);
      await exact(c, ['bowl', f.t]);
      await c.rec(0.2);
      if (s.left) {
        const was = onTable(suggest(f.rack, 0, 60).at / 10, 0);
        if (Math.abs(was[1] - o[1]) > 6) await drag(c, [at(was), at(o)], 0.5, { hold: 0.1, end: 0.1 });
      }
      const p = (f.t.power / 100 - RANGE[0]) / (RANGE[1] - RANGE[0]);
      await push(c, o, toward(f.t), p, { sec: 0.9 });
      await c.rec(0.12 + f.show.reveal);
      await linger(c, s.after ?? 1.1, f.show.time - f.show.reveal + f.show.rest - 0.2);
    },
  };
}

const scenes: Record<string, Scene> = {
  a: { rolls: [[8, 1], [7, 2]], at: 22, to: [6, 9], hook: -70, after: 1.6 },
  b: { rolls: [[8, 1, 10, 8], [7, 2, 9, 1]], left: [5, 10], at: -35, to: [-18, -6], after: 1.8 },
  c: { rolls: [[8, 1, 10, 8, 2, 10, 10], [7, 2, 9, 1, 10, 8, 1]], at: -22, to: [-9, -6], hook: 70, after: 1.4 },
};

// The lane is long, so the camera follows the ball up to the pins and stops with the call in view.
const follow = { from: 'shot-1.1', to: 'end', aspect: 0.54, cam: [{ at: 0, y: 1, over: 0 }, { at: 'shot-0.2', y: 0, over: 0.8 }] };

export default video({
  hook: 'Curve the ball into the pins',
  caption: 'Ten-pin bowling for up to four players, over three, five, or ten frames.',
  takes: { a: bowl(scenes.a), b: bowl(scenes.b), c: bowl(scenes.c) },
  parts: [
    // Opens with the ball on its way, so the first frame shows the pins.
    { take: 'a', aspect: follow.aspect, seg: [['shot+0.45', 'rest', 0.8], ['rest', 'end']], cam: [{ at: 0, y: 0.44, over: 0 }, { at: 'shot+0.45', y: 0, over: 0.6 }], cap: 'Hit beside the front pin for a strike' },
    { take: 'b', ...follow, from: 'shot+0.3', cam: [{ at: 0, y: 0, over: 0 }], cap: 'Send one pin across to clear a split' },
    { take: 'c', ...follow, cap: 'Three strikes in a row is a turkey' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes)) {
        try { const f = solve(s); console.log(k, f.seed, JSON.stringify(f.t), f.show.reveal.toFixed(2), f.show.time.toFixed(2)); } catch { console.log(k, 'none'); }
      }
    },
  },
});
