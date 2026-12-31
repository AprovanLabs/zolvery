// Smooths numbers in state between steps and across corrections.

/** Which numbers in state to draw smoothly. */
export interface Glide {
  /** Paths to numbers, such as `ball.x` or `cars.*.d`, where `*` stands for every entry. */
  paths: readonly string[];
  /** A change larger than this in one step is a jump and isn't smoothed. */
  jump?: number;
}

interface Leaf {
  keys: string[];
}

function leaves(state: any, path: string): Leaf[] {
  let found: string[][] = [[]];
  for (const part of path.split('.')) {
    const next: string[][] = [];
    for (const keys of found) {
      const at = keys.reduce((o, k) => o?.[k], state);
      if (at == null || typeof at !== 'object') continue;
      if (part === '*') for (const k of Object.keys(at)) next.push([...keys, k]);
      else next.push([...keys, part]);
    }
    found = next;
  }
  return found.map((keys) => ({ keys }));
}

const read = (o: any, keys: string[]) => {
  for (const k of keys) o = o?.[k];
  return o as number;
};

/** Copies only the branches on the way to the leaves. */
function put(root: any, copied: Set<object>, keys: string[], v: number) {
  let o = root;
  for (let i = 0; i < keys.length - 1; i++) {
    let c = o[keys[i]];
    if (!copied.has(c)) {
      c = Array.isArray(c) ? c.slice() : { ...c };
      copied.add(c);
      o[keys[i]] = c;
    }
    o = c;
  }
  o[keys[keys.length - 1]] = v;
}

const FADE_MS = 90;

export function glider(g: Glide) {
  let list: Leaf[] | null = null;
  let before: number[] = [];
  let now: number[] = [];
  let off: number[] = [];
  let faded = 0;
  const jump = g.jump ?? Infinity;
  const all = (s: any) => (list ??= g.paths.flatMap((p) => leaves(s, p)));
  const values = (s: any) => all(s).map((l) => read(s, l.keys));
  return {
    /** Notes the state after a step. */
    step(s: any) {
      const next = values(s);
      before = now.length ? now : next;
      now = next;
    },
    /** Notes the state after a correction, keeping what was drawn. */
    correct(s: any) {
      const next = values(s);
      if (!now.length) {
        before = now = next;
        return;
      }
      off = next.map((v, i) => {
        const d = (off[i] ?? 0) + now[i] - v;
        return Math.abs(d) > jump || !Number.isFinite(d) ? 0 : d;
      });
      before = before.map((v, i) => v + next[i] - now[i]);
      now = next;
    },
    reset() {
      before = now = off = [];
    },
    /** The state to draw `alpha` of the way from the last step to this one. */
    draw(s: any, alpha: number, t: number) {
      if (!now.length || s == null) return s;
      const keep = Math.exp(-Math.max(0, t - faded) / FADE_MS);
      faded = t;
      const root = Array.isArray(s) ? s.slice() : { ...s };
      const copied = new Set<object>([root]);
      all(s).forEach((l, i) => {
        const a = before[i];
        const b = now[i];
        if (typeof a !== 'number' || typeof b !== 'number' || typeof read(s, l.keys) !== 'number')
          return;
        const o = Math.abs(off[i] ?? 0) > 1e-4 ? off[i] * keep : 0;
        off[i] = o;
        const v = Math.abs(b - a) > jump ? b : a + (b - a) * alpha;
        put(root, copied, l.keys, v + o);
      });
      return root;
    },
  };
}
