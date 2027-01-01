// Finds the taps a player makes on a mini view to play a given move.
import type { MiniHeld, MiniShown } from 'zolvery/runtime';
import { fillMove, isDrafting, SPAN, type Later, type Pick, type Tap } from '../../packages/kit/src/runtime/mini/check';
import { atHand, choosing, CONTROL, enterMove, groupsMove, groupsOf, jumpOf, opened, orderOf, pickedOf, pickMove, rangeOf, STEPS, tapMini, toolOf, wayIn } from '../../packages/kit/src/runtime/mini/select';

export const key = (m: any) => JSON.stringify(m);
/** A move with the order inside its lists ignored, since bots and taps list a set differently. */
export const loose = (m: any): string => JSON.stringify(m, (_, v) => (Array.isArray(v) && v !== m ? v.slice().sort((a, b) => (key(a) < key(b) ? -1 : 1)) : v));
/** The cells a tap can land on while `h` is held. */
export type Live = (h: MiniHeld) => number[];

/** What stands where `template` has `$mini`, when `move` has its shape. */
function inputOf(template: any, move: any): { v: any } | null {
  let found: { v: any } | null = null;
  const walk = (t: any, m: any): boolean => {
    if (t === '$mini') { found = { v: m }; return m !== undefined; }
    if (typeof t === 'string' && t.startsWith('$mini.')) return true;
    if (Array.isArray(t)) return Array.isArray(m) && t.length === m.length && t.every((x, i) => walk(x, m[i]));
    if (t && typeof t === 'object') return !!m && typeof m === 'object' && Object.keys(t).every((k) => walk(t[k], m[k]));
    return t === m;
  };
  return walk(template, move) ? found : null;
}

/** The targets of a pick that make `move`. */
function setFor(p: Pick, move: any): number[] | null {
  const makes = (set: number[]) => { const m = pickMove(p, set)?.move; return !!m && loose(m) === loose(move); };
  if (p.sets) return p.sets.find((x) => makes(x.set))?.set ?? null;
  if (!p.move) return null;
  const want = inputOf(p.move, move)?.v;
  if (Array.isArray(want)) {
    const set: number[] = [];
    for (const v of want) {
      const t = p.from.find((t, i) => !set.includes(t) && key(p.values ? p.values[i] : t % SPAN) === key(v));
      if (t === undefined) break;
      set.push(t);
    }
    if (makes(set)) return set;
  }
  const one = p.from.find((t) => makes([t]));
  return one !== undefined ? [one] : makes([]) ? [] : null;
}

/** Walks a selection forward, turning pages to reach each target. */
function walker(s: MiniShown, from: MiniHeld, live: Live, move: any, same: (m: any) => string = key) {
  const w = {
    h: from, out: [] as number[], done: false,
    /** Taps `c`, paging to it first when it is out of sight. False when it can't be reached. */
    tap(c: number): boolean {
      if (w.done) return false;
      if (!live(w.h).includes(c) && !reach(c)) return false;
      return press(c);
    },
  };
  const press = (c: number) => {
    const r = tapMini(s, w.h, c);
    if (r.move) { if (same(r.move) !== same(move)) return false; w.done = true; }
    else if (key(r.held) === key(w.h)) return false;
    w.h = r.held; w.out.push(c);
    return true;
  };
  const reach = (c: number) => {
    const part = Math.floor(c / SPAN);
    const ways = choosing(s, w.h).length ? [CONTROL.page + 1, CONTROL.page] : [CONTROL.page + part * 2 + 1, CONTROL.cycle + part, CONTROL.page + part * 2];
    const start = w.h, n = w.out.length;
    for (const way of ways) {
      for (let k = 0; k < 12 && live(w.h).includes(way) && press(way); k++) if (live(w.h).includes(c)) return true;
      w.h = start; w.out.length = n;
    }
    return false;
  };
  return w;
}
type Walker = ReturnType<typeof walker>;

function follow(s: MiniShown, w: Walker, t: Tap): boolean {
  if (t.tool !== undefined && t.tool !== toolOf(s, w.h)) {
    const i = s.parts.findIndex((p: any) => p.kind === 'choices' && p.tool && p.items.some((c: any) => c.id === t.tool));
    if (i < 0 || !w.tap(i * SPAN + (s.parts[i] as any).items.findIndex((c: any) => c.id === t.tool))) return false;
  }
  for (const c of t.path) { if (w.done) break; if (!w.tap(c)) return false; }
  if (w.done) return true;
  const menu = choosing(s, w.h);
  if (menu.length) {
    const i = menu.findIndex((x) => (t.into ? x.into : key(x.move) === key(t.move)));
    return i >= 0 && w.tap(CONTROL.choose + i);
  }
  if (t.into && !opened(s, w.h) && wayIn(s, w.h)) return w.tap(CONTROL.via);
  return true;
}

/** `move` as taps make it, where the order inside a set doesn't matter. */
export function asTapped(s: MiniShown, move: any): any {
  for (const p of s.picks) { const set = setFor(p, move); if (set) return pickMove(p, set)!.move; }
  return move;
}
/** The move a run of taps ends in. */
export function played(s: MiniShown, held: MiniHeld, path: number[]): any {
  for (const c of path) { const r = tapMini(s, held, c); if (r.move) return r.move; held = r.held; }
  return null;
}

/** The taps that play `move` from `held`, or null when no taps do. */
export function tapsFor(s: MiniShown, held: MiniHeld, move: any, live: Live): number[] | null {
  const direct = live(held).find((c) => key(tapMini(s, held, c).move) === key(move));
  if (direct !== undefined) return [direct];
  const attempt = (fn: (w: Walker) => any, same = key) => {
    const w = walker(s, held, live, move, same);
    return fn(w) !== false && w.done ? w.out : null;
  };
  /** Opens input that waits behind taps. */
  const enter = (w: Walker, x: Later) => {
    if (atHand(s, w.h, x)) return true;
    const t = s.taps.find((t) => t.into && key(t.path) === key(x.after));
    return !!t && follow(s, w, t) && atHand(s, w.h, x);
  };

  for (const t of s.taps) if (t.move && key(t.move) === key(move)) {
    const r = attempt((w) => follow(s, w, t));
    if (r) return r;
  }
  for (const p of s.picks) {
    const want = setFor(p, move);
    if (!want) continue;
    const r = attempt((w) => {
      if (!enter(w, p)) return false;
      const makes = (h: MiniHeld) => key(pickMove(p, pickedOf(s, h))?.move) === key(move);
      // Choosing one target of a fixed set may choose others with it, so the way there is searched.
      const off = (h: MiniHeld) => { const now = pickedOf(s, h); return want.filter((t) => !now.includes(t)).length + now.filter((t) => !want.includes(t)).length + (makes(h) ? -1 : 0); };
      const queue = [{ h: w.h, way: [] as number[], off: off(w.h) }], seen = new Set([key(pickedOf(s, w.h))]);
      const order = [...want, ...p.from.filter((t) => !want.includes(t))];
      for (let n = 0; queue.length && n < 400; n++) {
        queue.sort((a, b) => a.off - b.off || a.way.length - b.way.length);
        const cur = queue.shift()!;
        if (makes(cur.h)) return cur.way.every((c) => w.tap(c)) && w.tap(p.submit);
        for (const c of order) {
          const h = tapMini(s, cur.h, c).held, k = key(pickedOf(s, h));
          if (!seen.has(k)) { seen.add(k); queue.push({ h, way: [...cur.way, c], off: off(h) }); }
        }
      }
      return false;
    });
    if (r) return r;
  }
  const e = s.enter, keys: any = e && s.parts[e.part];
  if (e && keys.kind === 'keys') {
    const want = inputOf(e.move, move)?.v;
    let seq: number[] | null = null;
    if (e.as === 'indexes') seq = Array.isArray(want) ? want : null;
    else if (typeof want === 'string' || typeof want === 'number') {
      seq = [];
      let rest = String(want).toLowerCase();
      while (rest && seq) {
        const i = keys.keys.reduce((b: number, k: any, i: number) => (!k.off && !(e.once && seq!.includes(i)) && rest.startsWith(k.key.toLowerCase()) && (b < 0 || k.key.length > keys.keys[b].key.length) ? i : b), -1);
        if (i < 0) seq = null; else { seq.push(i); rest = rest.slice(keys.keys[i].key.length); }
      }
    }
    if (seq && key(enterMove(s, e, seq)) === key(move)) {
      const r = attempt((w) => {
        if (w.h.keys?.length && !w.tap(CONTROL.clear)) while (w.h.keys?.length) if (!w.tap(CONTROL.erase)) return false;
        for (const i of seq!) if (!w.tap(e.part * SPAN + i)) return false;
        return w.done || w.tap(e.submit ?? CONTROL.enter);
      });
      if (r) return r;
    }
  }
  for (const [i, p] of s.parts.entries()) {
    if (p.kind === 'choices' && p.range) {
      const g = p.range, n = Math.round((g.max - g.min) / g.step);
      let v: number | null = null;
      for (let k = 0; k <= n && k < 5000; k++) if (key(fillMove(g.move, g.min + k * g.step)) === key(move)) { v = g.min + k * g.step; break; }
      if (v === null) continue;
      const r = attempt((w) => {
        if (!enter(w, p.range!)) return false;
        const k = (v! - g.min) / g.step;
        if (k < STEPS && live(w.h).includes(CONTROL.step + i * STEPS + k)) return w.tap(CONTROL.step + i * STEPS + k);
        for (let guard = 0; guard < 40; guard++) {
          const d = v! - rangeOf(s, w.h, i), up = d > 0 ? 1 : 0, jump = jumpOf(g);
          if (!d) return w.tap(CONTROL.range + i * 3 + 2);
          const far = CONTROL.jump + i * 2 + up;
          if (!w.tap(jump && Math.abs(d) >= jump && live(w.h).includes(far) ? far : CONTROL.range + i * 3 + up)) return false;
        }
        return false;
      });
      if (r) return r;
    }
    if (p.kind === 'groups' && p.move) {
      const want = inputOf(p.move, move)?.v;
      if (!Array.isArray(want)) continue;
      const of = groupsOf(p), used = new Set<number>(), goal: number[] = [];
      const flat = want.flat();
      for (const v of flat) {
        const x = p.items.findIndex((it, x) => !used.has(x) && key(it.value) === key(v));
        if (x < 0) break;
        used.add(x); goal.push(x);
      }
      // Groups keep their order, and only what is inside an unordered one may vary.
      const same = p.ordered ? key : (m: any) => key(inputOf(p.move, m)?.v?.map((g: any) => loose([0, g])) ?? null);
      if (goal.length !== p.items.length || same(groupsMove(p, goal)) !== same(move)) continue;
      const r = attempt((w) => {
        const fits = (x: number, at: number) => (p.ordered ? x === goal[at] : of[goal.indexOf(x)] === of[at]);
        for (let at = 0; at < goal.length; at++) {
          const o = orderOf(p, w.h);
          if (fits(o[at], at)) continue;
          const from = o.findIndex((x, j) => j > at && fits(x, at) && !fits(x, j));
          if (from < 0 || !w.tap(i * SPAN + o[at]) || !w.tap(i * SPAN + o[from])) return false;
        }
        return w.tap(CONTROL.range + i * 3 + 2);
      }, same);
      if (r) return r;
    }
  }
  return null;
}

/** Moves a view offers that `miniMoves` leaves out: short ranges and suggested picks. */
export function moreMoves(s: MiniShown): any[] {
  const out: any[] = [];
  for (const p of s.picks) if (!p.sets) for (const x of p.suggest ?? []) { const m = pickMove(p, x.set)?.move; if (m) out.push(m); }
  for (const p of s.parts) if (p.kind === 'choices' && p.range) {
    const { min, max, step, move } = p.range;
    for (let v = min, k = 0; v <= max && k < 12; v += step, k++) out.push(fillMove(move, v));
  }
  return out.filter((m) => !isDrafting(m));
}

/** Taps that only change a draft. */
export const draftMoves = (s: MiniShown): any[] => s.taps.filter((t) => t.path[0] !== CONTROL.menu && isDrafting(t.move)).map((t) => t.move);

/**
 * Moves on offer that make some of what a puzzle's bot did at once: a few cells of a solved grid
 * (`fill`) or the next steps of a solution (`step`). The largest come first.
 */
export function partsOf(move: any, offered: any[]): any[] {
  if (!Array.isArray(move) || !Array.isArray(move[1])) return [];
  const mine = offered.filter((m) => Array.isArray(m) && m[0] === move[0] && Array.isArray(m[1]) && m[1].length);
  const best = (l: (readonly [number, any])[]) => l.filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([, m]) => m);
  if (move[0] === 'step') {
    const [at, run] = move[1][0] ?? [];
    if (!Array.isArray(run)) return [];
    return best(mine.map((m) => {
      const [from, part] = m[1][0] ?? [];
      return [from === at && Array.isArray(part) && part.length < run.length && part.every((x, i) => key(x) === key(run[i])) ? part.length : 0, m] as const;
    }));
  }
  const want = new Map(move[1].filter(Array.isArray).map((f: any) => [key(f[0]), f[1]]));
  const exact = best(mine.map((m) => [m[1].every((f: any) => Array.isArray(f) && want.has(key(f[0])) && key(want.get(key(f[0]))) === key(f[1])) ? m[1].length : 0, m] as const));
  // A cell that counts up with each tap.
  const toward = best(mine.map((m) => [m[1].every((f: any) => Array.isArray(f) && typeof f[1] === 'number' && f[1] > 0 && f[1] < (want.get(key(f[0])) as number)) ? 1 : 0, m] as const));
  const single = move[0] === 'fill' && move[1].length > 1 ? move[1].slice(0, 12).map((f: any) => ['fill', [f]]) : [];
  return [...exact.slice(0, 6), ...toward.slice(0, 3), ...single];
}
