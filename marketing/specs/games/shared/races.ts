// Films the race games built on `courseRace` and `CourseBoard`.
import { type Cap } from 'kit';
import { courseArgs, courseCell } from 'zolvery';
import { paced, movesOf, pick, tap, at, type G, type M } from './paced';

/** The move a step made. */
export const last = (m: M): any => m.b.last;
const cellOf = (race: any, layout: any, s: any, mv: any, step: number) => courseCell(race.course(s), layout, mv.owner, step);

/** Shows the path of a move as hovering does, then marks a touch where it lands. */
async function aim(c: Cap, cell: number, wait: number) {
  const p = await c.mid(at(cell));
  await c.page.mouse.move(p.x, p.y);
  await c.settle();
  c.tap(p.x, p.y);
  await c.rec(wait);
  await c.page.mouse.move(1, 1);
  await c.settle();
}

/** Takes and searches for one race game. `weight` gives a move more or less of the part. */
export function racing(race: any, layout: any, o: Partial<G> & { weight?: (m: M) => number } = {}) {
  const { weight, ...rest } = o;
  return paced({
    max: 600, len: 4.8, lead: 0.25, tail: 0.2,
    crop: ['.z-seats', '.z-course-track', '.z-dice-row'], pad: 12,
    w: (m) => (m.seat ? 0.8 : 1.2) + (weight?.(m) ?? (last(m).hit.length ? 0.4 : 0)),
    ...rest,
    open: { w: 480, h: 820, dpr: 2.4, css: '.z-dice-foot,.z-course-extra,.z-board > .z-status{display:none!important}', ...o.open },
    async act(c, m) {
      const l = last(m), from = cellOf(race, layout, m.a, l, l.from), to = cellOf(race, layout, m.a, l, l.to);
      const ways = race.moves(m.a).map((x: any) => cellOf(race, layout, m.a, x, x.from));
      const mine = ways.filter((f: number) => f === from).length;
      if (mine > 1) {
        if (new Set(ways).size > 1) await pick(c, from, to, 0.4);
        else await tap(c, to, 0.2);
      } else await aim(c, to, 0.3);
    },
  });
}

/** Whether the first seat made every move in `ms`. */
export const ours = (ms: M[]) => ms.every((m) => m.seat === 0);

type Rate = [number[], (ms: M[]) => number];
/**
 * Lists the matches that hold a good stretch for each part, in order. The last part ends the match
 * in a win for the first seat. `tag` describes one move.
 */
export async function stories(match: (s: any, seed: number) => Promise<any>, s: any, seeds: number, tag: (m: M) => string, rates: Rate[]) {
  const out: any[] = [], found: number[] = [];
  let wins = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = await match(s, seed), L = r.log.length;
    if (!r.match.result?.winners?.includes(0)) continue;
    const all = movesOf(r, 0, L);
    const best = rates.map(([ns, rate], p) => {
      let top: any = null;
      for (const n of ns) for (let i = p === rates.length - 1 ? L - n : 0; i + n <= (p === rates.length - 1 ? L : L - 1); i++) {
        if (i < 0) continue;
        const ms = all.slice(i, i + n), v = rate(ms);
        if (v > 0 && (!top || v > top.v)) top = { v, i, n, t: ms.map((m) => (m.seat ? 'b' : 'A') + tag(m)).join(' ') };
      }
      return top;
    });
    best.forEach((b, p) => { if (b) found[p] = (found[p] ?? 0) + 1; });
    wins++;
    // A match may lack one of the earlier stretches, which then comes from another.
    if (!best.at(-1) || best.filter(Boolean).length < rates.length - 1) continue;
    const got = best.map((b, p) => b && { ...b, p }).filter(Boolean);
    if (got.some((b, p) => p && b.i < got[p - 1].i + got[p - 1].n)) continue;
    out.push({ seed, L, v: got.reduce((a, b) => a + b.v, 0) + got.length * 20, best: got });
  }
  out.sort((a, b) => b.v - a.v);
  console.log(`${wins} wins; matches with each part: ${found.join(', ')}`);
  for (const o of out.slice(0, 8)) console.log(`${o.v.toFixed(1)} seed ${o.seed} of ${o.L}\n` + o.best.map((b: any) => `   part ${b.p + 1}: ${b.i} x${b.n} (${b.v.toFixed(1)}): ${b.t}`).join('\n'));
}

/** Lets the first seat take the legal move `rate` likes best, and leaves the rest to the bot. */
export const steer = (race: any, rate: (s: any, m: any) => number) => (match: any, seat: number) => {
  if (seat) return null;
  let top: any = null, v = 0;
  for (const m of race.moves(match.state)) { const x = rate(match.state, m); if (x > v) { v = x; top = m; } }
  return top && ['move', courseArgs(top)];
};

/** Prints a match move by move. */
export async function tell(match: (s: any, seed: number) => Promise<any>, s: any, seed: number, tag: (m: M) => string) {
  const r = await match(s, seed);
  movesOf(r, 0, r.log.length).forEach((m) => console.log(m.i, (m.seat ? 'b' + m.seat : 'A ') + ' ' + tag(m), JSON.stringify(m.a.at), m.a.king !== undefined ? `king ${m.a.king}/${m.a.lord}` : ''));
}
