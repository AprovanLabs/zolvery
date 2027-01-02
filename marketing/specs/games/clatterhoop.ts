import { video, type Cap, type Take } from 'kit';
import { exact, linger } from './shared/sports';
import * as A from 'repo/games/clatterhoop/alley';

/** A roll aimed near (x, y) that drops into `ring`. */
type Roll = [x: number, y: number, ring: number];
type Scene = { before: number[]; rolls: Roll[]; gap?: number; after?: number };

/** The roll near the given spot that drops into the ring after a short rattle. */
function solve([x, y, ring]: Roll) {
  let best: any;
  for (let dx = -20; dx <= 20; dx += 4)
    for (let dy = -20; dy <= 20; dy += 4) {
      const shot = A.aimFor(x + dx, y + dy), f = A.fly(shot);
      const off = Math.abs(f.time - f.land - (ring < 3 ? 0.4 : 0.8));
      if (f.ring === ring && (!best || off < best.off)) best = { shot, off };
    }
  if (!best) throw new Error(`no roll into ring ${ring}`);
  return { shot: best.shot, f: A.fly(best.shot, true) };
}

/** Flicks up the lane with a finger that speeds up as it goes. */
async function flick(c: Cap, shot: any) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.hoop-stage svg') as any).getScreenCTM();
    return [t.a, t.e, t.f];
  });
  const x = m[1] + m[0] * (A.W / 2), y = m[2] + m[0] * A.START, far = m[0] * (150 + shot.power / 8), lean = A.leanOf(shot) / 0.8;
  const mouse = c.page.mouse, before = await c.ev(() => (window as any).cap.moved);
  await exact(c, ['roll', shot]);
  await mouse.move(x, y);
  await mouse.down();
  c.tap(x, y, true);
  c.finger(x, y, true);
  await c.rec(0.45, async (i, n) => {
    const up = far * ((i + 1) / n) ** 1.6;
    await mouse.move(x + lean * up, y - up);
    c.finger(x + lean * up, y - up);
  });
  await mouse.up();
  await mouse.move(1, 1);
  await c.settle();
  if (!(await c.recUntil(async () => (await c.ev(() => (window as any).cap.moved)) > before, 1))) throw new Error('the flick rolled no ball');
}

function scene(s: Scene): Take {
  let rolls: ReturnType<typeof solve>[];
  return {
    open: {
      seed: 1, count: 1, w: 480, h: 820, dpr: 2.4, speed: 'normal',
      patch: { rolls: [s.before], scores: [s.before.reduce((a, b) => a + b, 0)], replays: { count: s.before.length, recent: [] } },
    },
    crop: ['.hoop-head', '.hoop-stage'], pad: 6,
    prepare() { rolls = s.rolls.map(solve); },
    async setup(c) {
      // Flicks are timed by their events, so those follow the capture clock.
      await c.fev(() => Object.defineProperty(Event.prototype, 'timeStamp', { get: () => performance.now() }));
      await c.skip(500);
    },
    async play(c) {
      await c.rec(0.2);
      for (const [i, { shot, f }] of rolls.entries()) {
        await flick(c, shot);
        if (!i) c.mark('shot');
        await c.rec(i < rolls.length - 1 ? (s.gap ?? f.time / 1.15 + 0.3) : f.time / 1.15);
      }
      await linger(c, s.after ?? 1.2, 0.6);
    },
  };
}

const scenes: Record<string, Scene> = {
  a: { before: [20], rolls: [[200, 380, 5], [270, 220, 3]], after: 0.9 },
  b: { before: [20, 20, 40], rolls: [[150, 300, 4], [222, 150, 2]], gap: 0.55, after: 1.2 },
  c: { before: [20, 20, 40, 30, 50, 40, 20, 50], rolls: [[386, 66, 1]], after: 2 },
};

export default video({
  hook: 'Flick the ball up into the rings',
  caption: 'Roll nine balls up the ramp. The rings pay up to 50 points and each corner hole pays 100.',
  takes: { a: scene(scenes.a), b: scene(scenes.b), c: scene(scenes.c) },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Flick harder to reach the higher rings' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Keep two balls rolling at once' },
    { take: 'c', seg: [[0.1, 'shot'], ['shot', 'rest', 0.7], ['rest', 'end']], cap: 'Last ball in the corner for 100' },
  ],
  find: {
    scenes() {
      for (const [k, s] of Object.entries(scenes))
        for (const r of s.rolls) {
          try { const { shot, f } = solve(r); console.log(k, JSON.stringify(shot), f.points, f.land.toFixed(2), f.time.toFixed(2), f.at.map(Math.round)); } catch (e: any) { console.log(k, e.message); }
        }
    },
  },
});
