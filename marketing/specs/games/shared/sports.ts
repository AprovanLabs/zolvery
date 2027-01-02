// Shared by sports games.
import { type Cap, drag, ease } from 'kit';

/** Maps table units to the page. */
export async function lens(c: Cap) {
  const m: number[] = await c.fev(() => {
    const t = (document.querySelector('.z-shots-table > g') as any).getScreenCTM();
    return [t.a, t.b, t.c, t.d, t.e, t.f];
  });
  return ([x, y]: number[]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
}

/** Makes the next shot the controls send the exact one chosen. */
export const exact = (c: Cap, move: any) => c.ev((move) => {
  const rules = (window as any).cap.rules, call = (rules.plain ??= rules.call);
  rules.call = (op: string, a: any) => call.call(rules, op, op === 'move' && a.seat === 0 ? { ...a, move } : a);
}, move);

/** Seeded randomness for playing matches offline. */
export function chance(seed: number): any {
  let a = (seed * 2654435761) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (x: number, y: number) => x + Math.floor(next() * (y - x + 1)), pick: (l: any[]) => l[Math.floor(next() * l.length)] };
}

/**
 * Drags forward on a `push` table from `from` along `toward`, both in table units, and lets go.
 * `power` runs from 0 to 1 across the table's range. The finger swings in from `swing` radians aside.
 */
export async function push(c: Cap, from: readonly number[], toward: readonly number[], power: number, o: { sec?: number; swing?: number; end?: number } = {}) {
  const at = await lens(c), B = await c.box('.z-shots-table');
  const len = 16 + Math.max(170, Math.min(300, Math.max(B.width, B.height) * 0.42)) * power;
  const a = at([...from]), b = at([from[0] + toward[0], from[1] + toward[1]]);
  const way = Math.atan2(b.y - a.y, b.x - a.x), k = o.swing ?? 0.15;
  const go = (turn: number, f: number) => ({ x: a.x + Math.cos(way + turn) * len * f, y: a.y + Math.sin(way + turn) * len * f });
  await drag(c, [a, go(0, 0.2), go(k, 0.7), go(-k / 3, 1.05), go(0, 1)], o.sec ?? 1, { hold: 0.1, end: o.end ?? 0.25 });
  c.mark('shot');
  if (!(await c.recUntil(() => c.loc('.z-shots-table[data-rolling]').count(), 1))) throw new Error(`${c.slug}: the drag sent no shot`);
}

/** Rests on the outcome of a shot for `sec` seconds, stopping the game's clock after `live` so the view stays. */
export async function linger(c: Cap, sec: number, live = 0.4) {
  c.mark('rest');
  await c.rec(Math.min(sec, live));
  if (sec <= live) return;
  await c.fev(() => { (window as any).__clock.step = async () => 0; });
  await c.rec(sec - live);
}

/**
 * On a `cue` or `flick` table, swings the aim from `from` onto the line of `shot` and pulls the
 * power bar, which lies outside the frame. The game receives `move` exactly. `far` is how far
 * along the line the finger works, in table units. `swing: 0` leaves the aim as it stands.
 */
export async function aimAndPull(c: Cap, move: any, from: readonly number[], shot: { x: number; y: number; power: number }, o: { far?: number; swing?: number; sec?: number; pull?: number; mark?: string } = {}) {
  const at = await lens(c), a = Math.atan2(shot.y, shot.x), far = o.far ?? 200, k = o.swing ?? 0.25;
  const aim = (d: number) => at([from[0] + Math.cos(a + d) * far, from[1] + Math.sin(a + d) * far]);
  await exact(c, move);
  if (k) await drag(c, [aim(k), aim(k / 2), aim(-k / 6), aim(0)], o.sec ?? 0.7, { hold: 0.08, end: 0.1 });
  const bar = await c.box('.z-power'), m = c.page.mouse, x = bar.x + bar.width / 2, y = bar.y + 20;
  const len = Math.max(80, bar.height * 0.72) * Math.max(0.12, shot.power / 1000);
  await m.move(x, y); await m.down();
  await c.rec(o.pull ?? 0.5, (i, n) => m.move(x, y + len * ease((i + 1) / n)));
  await c.rec(0.12);
  c.mark(o.mark ?? 'shot');
  await m.up(); await m.move(1, 1); await c.settle();
  if (!(await c.recUntil(() => c.loc('.z-shots-table[data-rolling]').count(), 1))) throw new Error(`${c.slug}: the power bar sent no shot`);
}
