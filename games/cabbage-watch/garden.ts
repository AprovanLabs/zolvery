// Rules and solver for Cabbage Watch. A garden is written as three groups
// split by `/`: goats in charging order with the way each faces (^ > v <),
// cabbage patches, and gardeners, such as `a6> c5v / e6 c2 / b3 d1`. One way
// to save it may follow after `=`, such as `1b4 2d3:1`: gardener 1 walks to
// b4, then gardener 2 walks to d3 and nudges goat 1.
import { budget, grid, ORTHO, turnBoard } from 'zolvery';

export const SIZE = 6;
export const WALK = 3;
export const g = grid(SIZE);
export const WAYS = ['up', 'right', 'down', 'left'];
const MARKS = '^>v<';

/** The next square from each square in each direction, or -1. */
export const NEXT: number[][] = ORTHO.map((d) => g.fill((i) => g.step(i, d)));

export interface Garden {
  /** Where each goat starts, in charging order. */
  goats: number[];
  /** The way each goat faces, as an index into `ORTHO`. */
  faces: number[];
  cabbages: number[];
  gardeners: number[];
}

/** Gardener `who` walks to `to` and nudges `goat`, or -1 for none. */
export type Act = [who: number, to: number, goat: number];
export type Step = Act | 'go';

export interface Plot extends Garden {
  steps: Step[];
}

/** Where everyone stands before the goats charge. */
export interface Stand {
  goats: number[];
  gardeners: number[];
  /** Gardeners who have acted. */
  acted: boolean[];
  /** The gardener who has just walked and may still nudge, or -1. */
  open: number;
}

export interface Charge {
  goat: number;
  from: number;
  to: number;
  /** The cabbage eaten, or -1. */
  ate: number;
  /** The square of whatever stopped it, or -1 at the fence or on a cabbage. */
  wall: number;
}

export const acts = (steps: readonly Step[]): Act[] => steps.filter((s): s is Act => s !== 'go');
export const went = (steps: readonly Step[]) => steps[steps.length - 1] === 'go';

/** The direction from `a` to a neighboring `b`, or -1. */
export function toward(a: number, b: number): number {
  for (let d = 0; d < 4; d++) if (NEXT[d][a] === b) return d;
  return -1;
}

export function stand(p: Garden, steps: readonly Step[] = []): Stand {
  const s: Stand = {
    goats: p.goats.slice(),
    gardeners: p.gardeners.slice(),
    acted: p.gardeners.map(() => false),
    open: -1,
  };
  for (const a of steps) if (a !== 'go') apply(s, a);
  return s;
}

/** Applies an act in place. */
export function apply(s: Stand, [who, to, goat]: Act) {
  s.gardeners[who] = to;
  s.acted[who] = true;
  s.open = goat < 0 ? who : -1;
  if (goat >= 0) s.goats[goat] = NEXT[toward(to, s.goats[goat])][s.goats[goat]];
}

export const free = (p: Garden, s: Stand, i: number) =>
  i >= 0 && !p.cabbages.includes(i) && !s.goats.includes(i) && !s.gardeners.includes(i);

/** Every square a gardener can walk to, with the square before it on the way. */
export function reach(p: Garden, s: Stand, who: number): Map<number, number> {
  const from = s.gardeners[who];
  const back = new Map<number, number>([[from, -1]]);
  let edge = [from];
  for (let n = 0; n < WALK; n++) {
    const next: number[] = [];
    for (const i of edge) {
      for (let d = 0; d < 4; d++) {
        const j = NEXT[d][i];
        if (back.has(j) || !free(p, s, j)) continue;
        back.set(j, i);
        next.push(j);
      }
    }
    edge = next;
  }
  return back;
}

/** The squares walked through to reach `to`. */
export function route(back: Map<number, number>, to: number): number[] {
  const out: number[] = [];
  for (let i = to; i >= 0 && back.has(i); i = back.get(i)!) out.unshift(i);
  return out;
}

/** Where a gardener on `at` would nudge `goat`, or -1. */
export function nudged(p: Garden, s: Stand, at: number, goat: number): number {
  const d = toward(at, s.goats[goat]);
  if (d < 0) return -1;
  const j = NEXT[d][s.goats[goat]];
  return free(p, s, j) ? j : -1;
}

/** Goats a gardener standing on `at` could nudge. */
export function nudgeable(p: Garden, s: Stand, who: number, at = s.gardeners[who]): number[] {
  const there = at === s.gardeners[who] ? s : { ...s, gardeners: s.gardeners.slice() };
  there.gardeners[who] = at;
  return s.goats.flatMap((_, k) => (nudged(p, there, at, k) >= 0 ? [k] : []));
}

/** Runs the goats in order. */
export function charge(p: Garden, s: Stand): Charge[] {
  const taken = g.fill(0);
  for (const c of p.cabbages) taken[c] = 2;
  for (const c of s.gardeners) taken[c] = 1;
  for (const c of s.goats) taken[c] = 1;
  return s.goats.map((from, goat) => {
    const next = NEXT[p.faces[goat]];
    let to = from;
    let j = next[to];
    while (j >= 0 && !taken[j]) {
      to = j;
      j = next[to];
    }
    const ate = j >= 0 && taken[j] === 2 ? j : -1;
    if (ate >= 0) to = ate;
    taken[from] = 0;
    taken[to] = 1;
    return { goat, from, to, ate, wall: ate >= 0 ? -1 : j };
  });
}

export const eaten = (run: readonly Charge[]) => run.filter((c) => c.ate >= 0).length;

export function problem(p: Plot, step: unknown): string {
  if (went(p.steps)) return 'The goats have charged. Go back to try again';
  if (step === 'go') return '';
  if (!Array.isArray(step) || step.length !== 3) return 'Choose a gardener';
  const [who, to, goat] = step;
  if (!Number.isInteger(who) || who < 0 || who >= p.gardeners.length) return 'Choose a gardener';
  if (!g.isCell(to)) return 'Choose a square';
  if (!Number.isInteger(goat) || goat < -1 || goat >= p.goats.length) return 'Choose a goat';
  const s = stand(p, p.steps);
  if (s.acted[who]) {
    if (s.open !== who || to !== s.gardeners[who] || goat < 0) {
      return 'That gardener has already moved';
    }
  } else if (to === s.gardeners[who] && goat < 0) return 'Walk somewhere or nudge a goat';
  else if (!reach(p, s, who).has(to)) return `A gardener walks up to ${WALK} squares`;
  if (goat >= 0 && !nudgeable(p, s, who, to).includes(goat)) return "That goat can't be nudged";
  return '';
}

export function finished(p: Plot): boolean {
  return went(p.steps) && !eaten(charge(p, stand(p, p.steps)));
}

/** Joins each walk to the nudge that followed it. */
export function joined(steps: readonly Step[]): Act[] {
  const out: Act[] = [];
  for (const a of acts(steps)) {
    const last = out[out.length - 1];
    if (last && last[0] === a[0]) out[out.length - 1] = a;
    else out.push(a);
  }
  return out;
}

const sameAct = (a: Act, b: Act) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** Keeps the right acts so far and adds the next. */
export function help(p: Plot & { solution: Step[] }): Step[] {
  if (!eaten(charge(p, stand(p, p.steps)))) return [...acts(p.steps), 'go'];
  const want = acts(p.solution);
  const mine = joined(p.steps);
  let k = 0;
  while (k < mine.length && k < want.length && sameAct(mine[k], want[k])) k++;
  return k < want.length ? want.slice(0, k + 1) : [...want, 'go'];
}

// Fast search over whole acts.

const CABBAGE = 1;
const PERSON = 2;
const EATEN = 3;
const GOAT = 10;

/** One position changed in place, for searching. */
export class Field {
  at = new Int8Array(g.size);
  goats: number[];
  people: number[];
  faces: number[];
  used = 0;
  private queue = new Int8Array(g.size);
  private ends = new Int8Array(g.size);
  private far = new Int8Array(g.size);

  constructor(p: Garden, s: Stand = stand(p)) {
    this.goats = s.goats.slice();
    this.people = s.gardeners.slice();
    this.faces = p.faces;
    for (const c of p.cabbages) this.at[c] = CABBAGE;
    for (const c of this.people) this.at[c] = PERSON;
    this.goats.forEach((c, k) => {
      this.at[c] = GOAT + k;
    });
    s.acted.forEach((a, k) => {
      if (a) this.used |= 1 << k;
    });
  }

  /** How many cabbages the charge would eat. */
  lost(): number {
    const { at, goats, faces, ends } = this;
    const n = goats.length;
    let lost = 0;
    for (let k = 0; k < n; k++) {
      const next = NEXT[faces[k]];
      let c = goats[k];
      let j = next[c];
      while (j >= 0 && at[j] === 0) {
        c = j;
        j = next[c];
      }
      at[goats[k]] = 0;
      if (j >= 0 && at[j] === CABBAGE) {
        c = j;
        at[c] = EATEN;
        lost++;
      } else at[c] = GOAT + k;
      ends[k] = c;
    }
    for (let k = 0; k < n; k++) at[ends[k]] = at[ends[k]] === EATEN ? CABBAGE : 0;
    for (let k = 0; k < n; k++) at[goats[k]] = GOAT + k;
    return lost;
  }

  /** Every act open to gardener `who`. */
  options(who: number, out: Act[] = []): Act[] {
    const { at, queue, far } = this;
    far.fill(0);
    const from = this.people[who];
    let n = 1;
    queue[0] = from;
    far[from] = 1;
    for (let h = 0; h < n; h++) {
      const c = queue[h];
      if (h) out.push([who, c, -1]);
      for (let d = 0; d < 4; d++) {
        const j = NEXT[d][c];
        if (j < 0) continue;
        const v = at[j];
        if (v >= GOAT) {
          const t = NEXT[d][j];
          if (t >= 0 && at[t] === 0) out.push([who, c, v - GOAT]);
        } else if (v === 0 && !far[j] && far[c] <= WALK) {
          far[j] = far[c] + 1;
          queue[n++] = j;
        }
      }
    }
    return out;
  }

  all(): Act[] {
    const out: Act[] = [];
    for (let w = 0; w < this.people.length; w++) if (!(this.used & (1 << w))) this.options(w, out);
    return out;
  }

  /** Plays an act and returns where the gardener stood. */
  play([who, to, goat]: Act): number {
    const from = this.people[who];
    this.at[from] = 0;
    this.at[to] = PERSON;
    this.people[who] = to;
    this.used |= 1 << who;
    if (goat >= 0) {
      const c = this.goats[goat];
      const t = NEXT[toward(to, c)][c];
      this.at[c] = 0;
      this.at[t] = GOAT + goat;
      this.goats[goat] = t;
    }
    return from;
  }

  undo([who, to, goat]: Act, from: number) {
    if (goat >= 0) {
      const c = this.goats[goat];
      const back = g.row(c) === g.row(to) ? (c > to ? 3 : 1) : c > to ? 0 : 2;
      const t = NEXT[back][c];
      this.at[c] = 0;
      this.at[t] = GOAT + goat;
      this.goats[goat] = t;
    }
    this.at[to] = 0;
    this.at[from] = PERSON;
    this.people[who] = from;
    this.used &= ~(1 << who);
  }

  key(): string {
    return `${this.used}|${this.people.join()}|${this.goats.join()}`;
  }
}

/** Acts that save every cabbage from here, trying the most helpful first. */
export function search(p: Garden, nodes = 20000, from: Stand = stand(p)): Act[] | null {
  const f = new Field(p, from);
  const work = budget(nodes);
  const path: Act[] = [];
  const seen = new Set<string>();
  const look = (left: number, lost: number): boolean => {
    if (!lost) return true;
    if (!left) return false;
    const scored: [number, Act][] = [];
    for (const a of f.all()) {
      if (!work.spend()) return false;
      const was = f.play(a);
      const n = f.lost();
      f.undo(a, was);
      if (!n) {
        path.push(a);
        return true;
      }
      if (left > 1) scored.push([n, a]);
    }
    scored.sort((x, y) => x[0] - y[0]);
    for (const [n, a] of scored) {
      if (work.done) return false;
      const was = f.play(a);
      const key = f.key();
      if (!seen.has(key)) {
        seen.add(key);
        path.push(a);
        if (look(left - 1, n)) return true;
        path.pop();
      }
      f.undo(a, was);
    }
    return false;
  };
  return look(from.acted.filter((a) => !a).length, f.lost()) ? path : null;
}

// Text form

const HELP = 'Write goats, cabbages, and gardeners, like "a6> c5v / e6 c2 / b3 d1"';

export function parse(text: string): { garden: Garden; answer: Act[] } {
  const [body, tail, extra] = text.split('=');
  const groups = body.split('/').map((x) => x.trim().split(/\s+/).filter(Boolean));
  if (extra !== undefined || groups.length !== 3) throw new Error(HELP);
  const garden: Garden = { goats: [], faces: [], cabbages: [], gardeners: [] };
  const seen = new Set<number>();
  const cell = (name: string) => {
    const i = /^[a-f][1-6]$/.test(name) ? g.parse(name) : -1;
    if (i < 0) throw new Error(`"${name.slice(0, 8)}" isn't a square from a1 to f6`);
    if (seen.has(i)) throw new Error(`${name} is used twice`);
    seen.add(i);
    return i;
  };
  for (const x of groups[0]) {
    const d = MARKS.indexOf(x[2] ?? '?');
    if (x.length !== 3 || d < 0) throw new Error('Give each goat a way to face: ^ > v <');
    garden.goats.push(cell(x.slice(0, 2)));
    garden.faces.push(d);
  }
  garden.cabbages = groups[1].map(cell);
  garden.gardeners = groups[2].map(cell);
  const { goats, cabbages, gardeners } = garden;
  if (!goats.length || goats.length > 5) throw new Error('A garden has 1 to 5 goats');
  if (!cabbages.length || cabbages.length > 6) throw new Error('A garden has 1 to 6 cabbages');
  if (!gardeners.length || gardeners.length > 4) throw new Error('A garden has 1 to 4 gardeners');
  if (!eaten(charge(garden, stand(garden)))) throw new Error('No cabbage is in danger');
  const plot: Plot = { ...garden, steps: [] };
  for (const x of (tail ?? '').trim().split(/\s+/).filter(Boolean)) {
    const m = /^([1-4])([a-f][1-6])(?::([1-5]))?$/.exec(x);
    if (!m) throw new Error('Write each move like 1b4 or 2d3:1');
    const a: Act = [Number(m[1]) - 1, g.parse(m[2]), m[3] ? Number(m[3]) - 1 : -1];
    const why = problem(plot, a);
    if (why) throw new Error(`${x}: ${why}`);
    plot.steps.push(a);
  }
  const answer = acts(plot.steps);
  if (answer.length && !finished({ ...garden, steps: [...answer, 'go'] })) {
    throw new Error("Those moves don't save every cabbage");
  }
  return { garden, answer };
}

export function write(p: Garden, answer: readonly Act[] = []): string {
  const names = (l: number[]) => l.map((i) => g.name(i)).join(' ');
  const goats = p.goats.map((i, k) => g.name(i) + MARKS[p.faces[k]]).join(' ');
  const body = `${goats} / ${names(p.cabbages)} / ${names(p.gardeners)}`;
  if (!answer.length) return body;
  const moves = answer.map(([w, to, k]) => `${w + 1}${g.name(to)}${k < 0 ? '' : `:${k + 1}`}`);
  return `${body} = ${moves.join(' ')}`;
}

/** The same garden turned or mirrored. */
export function turn(text: string, way: number): string {
  const { garden: p, answer } = parse(text);
  const to = g.fill(0);
  turnBoard(g.cells, SIZE, SIZE, way).forEach((c, i) => {
    to[c] = i;
  });
  const mid = g.at(2, 2);
  const faces = p.faces.map((d) => toward(to[mid], to[NEXT[d][mid]]));
  const map = (l: number[]) => l.map((i) => to[i]);
  return write(
    { goats: map(p.goats), faces, cabbages: map(p.cabbages), gardeners: map(p.gardeners) },
    answer.map(([w, c, k]) => [w, to[c], k]),
  );
}

// The answer read with a garden, kept beside it so the view never shows it.
const known = new WeakMap<Garden, Act[]>();

/** Reads gardens and finds their answers in a bank of solved ones. */
export function solver(bank: string) {
  const read = (text: string): Garden => {
    const { garden, answer } = parse(text);
    const found = answer.length ? answer : search(garden);
    if (!found) throw new Error('No way to save this garden was found. Add one after =');
    known.set(garden, found);
    return garden;
  };
  const solve = (p: Garden): Step[] | null => {
    let found = known.get(p) ?? null;
    if (!found) {
      const key = `${write(p)} = `;
      const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
      if (at > 0 || bank.startsWith(key)) {
        const end = bank.indexOf('\n', at);
        found = parse(bank.slice(at, end < 0 ? undefined : end)).answer;
      } else found = search(p);
    }
    return found && [...found, 'go'];
  };
  return { read, solve };
}
