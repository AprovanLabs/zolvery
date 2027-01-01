import { video, ease, type Take, type Cap } from 'kit';
import { EDGE, spotFor } from 'repo/games/darts/board';
import { wander } from 'repo/games/darts/target';

type Bed = [n: number, times: number];
const WAVER = 34;

/** A point in a bed, nudged sideways so darts in one bed don't stack. */
function spot([n, times]: Bed, k = 0) {
  const [x, y] = spotFor({ n, times });
  const d = Math.hypot(x, y) || 1;
  return [Math.round(x - (y / d) * k), Math.round(y + (x / d) * k)];
}
const toss = (at: number[], seat = 0) => ({ seat, move: ['throw', at] });

/** Earlier turns, three darts each. */
function before(mine: Bed[], theirs: Bed[]) {
  const log: any[] = [];
  for (let i = 0; i < mine.length; i += 3) {
    for (const b of mine.slice(i, i + 3)) log.push(toss(spot(b), 0));
    for (const b of theirs.slice(i, i + 3)) log.push(toss(spot(b), 1));
  }
  return log;
}

const markAt = (c: Cap) => c.fev(() => {
  const t = document.querySelector('.darts-target-mark')?.getAttribute('transform');
  return t ? t.match(/-?[\d.e-]+/g)!.map(Number) : null;
});

/** One turn of up to three darts. `lead` darts are already in the board. */
function turn(past: any[], darts: Bed[], o: { lead?: Bed[]; hold?: number; after?: number; nudge?: number[] } = {}): Take {
  const lead = (o.lead ?? []).map((b, i) => spot(b, o.nudge?.[i] ?? 0));
  return {
    open: { seed: 3, w: 440, h: 640, dpr: 2.4, speed: 'normal', hold: true, replay: [...past, ...lead.map((p) => toss(p))] },
    crop: ['.z-seats', '.darts-target'], pad: 8,
    setup: (c) => c.skip(800),
    async play(c) {
      const B = await c.box('.darts-target-face'), k = B.width / (2 * EDGE);
      const at = ([x, y]: number[]) => ({ x: B.x + (x + EDGE) * k, y: B.y + (y + EDGE) * k });
      const m = c.page.mouse;
      await c.rec(0.25);
      let clock = 0;
      for (const [i, bed] of darts.entries()) {
        const goal = spot(bed, o.nudge?.[lead.length + i] ?? 0);
        await c.ev((move) => {
          const rules = (window as any).cap.rules, call = (rules.plain ??= rules.call);
          rules.call = (op: string, a: any) => call.call(rules, op, op === 'move' && a.seat === 0 ? { ...a, move } : a);
        }, ['throw', goal]);
        // Aim from a little off target, then let the wavering mark cross it as the dart leaves.
        const seed = 11 + i * 7 + bed[0];
        await c.fev((v) => { const r = Math.random; Math.random = () => { Math.random = r; return v; }; }, (seed + 0.5) / 100);
        const hold = o.hold ?? 0.9, n = Math.round(hold * 30);
        clock += n / 30;
        const w = wander(clock, seed);
        const end = [goal[0] - w[0] * WAVER, goal[1] - w[1] * WAVER];
        const from = [end[0] + (i % 2 ? -50 : 50), end[1] + (goal[1] > 0 ? -45 : 45)];
        let p = at(from);
        await m.move(p.x, p.y); await m.down(); await c.settle();
        c.finger(p.x + 34, p.y + 46, true);
        await c.rec(hold, async (j) => {
          const u = ease(Math.min(1, (j + 1) / (n * 0.6)));
          p = at([from[0] + (end[0] - from[0]) * u, from[1] + (end[1] - from[1]) * u]);
          await m.move(p.x, p.y);
          c.finger(p.x + 34, p.y + 46);
        });
        if (!(await markAt(c))) throw new Error('darts: no aim shown');
        c.mark('d' + i);
        await m.up(); await m.move(1, 1); await c.settle();
        if (i < darts.length - 1) await c.recUntil(() => c.loc('.darts-target-face[data-live]').count(), 3);
        else {
          await c.rec(0.8);
          // Keep the darts in the board a moment longer.
          await c.fev(() => { (window as any).__clock.step = async () => 0; });
          await c.rec(o.after ?? 0.6);
        }
      }
    },
  };
}

// 301 down to 261, then to 60.
const first: Bed[] = [[20, 1], [5, 1], [15, 1]];
const third: Bed[] = [...first, [20, 3], [20, 3], [20, 3], [7, 1], [9, 1], [5, 1]];
const rival: Bed[] = [[20, 1], [1, 1], [18, 1], [20, 3], [19, 1], [5, 1], [20, 3], [18, 1], [12, 1]];

export default video({
  hook: 'Count down from 301 to exactly zero',
  caption: 'Darts for up to four players, starting from 101, 301, or 501.',
  takes: {
    a: turn(before(first, rival), [[20, 1], [19, 3]], { hold: 1.1, after: 0.5 }),
    b: turn(before(first, rival), [[20, 3], [20, 3]], { lead: [[20, 3]], nudge: [-11, 11, 0], hold: 1.1, after: 0.8 }),
    c: turn(before(third, rival), [[20, 1], [20, 2]], { hold: 1.1, after: 0.8 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Let go as the mark crosses your target' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Three triple 20s score 180' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Finish on a double to win' },
  ],
});
