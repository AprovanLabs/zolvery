// Generates Scoop and Spill hillsides: moves random scoops of earth, puts
// fields where water arrived and cottages where it left, then adds more until
// few answers remain and each needs every scoop.
import { generate, type Random, type Strength, scatter } from 'zolvery';
import {
  type Answer,
  apart,
  g,
  HIGH,
  type Hill,
  heightsAfter,
  isOpen,
  LOW,
  NEAR,
  type Scoop,
  SIZE,
  search,
  troubles,
  wetness,
  write,
} from '../../games/scoop-and-spill/hill';
import { fill, sameBoard } from './bank';
import { hillside } from './scoop-and-spill/terrain';

interface Level {
  scoops: number;
  /** Fewest fields. */
  fields: number;
  /** Most fields and cottages together. */
  goals: number;
  /** Most different ways the water can end up. */
  ways: number;
  /** Most different sets of changes that solve it. */
  answers: number;
  /** Fewest of the lowerings and raisings the water must depend on. */
  needed: number;
  /** Whether every change must be a plain one: digging a channel or building a dam. */
  plain: boolean;
  /** Whether one square may change twice. */
  twice: boolean;
  /** The share of greedy players that may win. */
  greedy: [number, number];
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    scoops: 2,
    fields: 1,
    goals: 4,
    ways: 4,
    answers: 10,
    needed: 3,
    plain: true,
    twice: false,
    greedy: [0.5, 1],
  },
  medium: {
    scoops: 2,
    fields: 2,
    goals: 5,
    ways: 2,
    answers: 4,
    needed: 3,
    plain: false,
    twice: true,
    greedy: [0, 0.25],
  },
  hard: {
    scoops: 3,
    fields: 2,
    goals: 7,
    ways: 4,
    answers: 12,
    needed: 4,
    plain: false,
    twice: true,
    greedy: [0, 0.25],
  },
};

const NODES = 30000;
const LIMIT = 40;
const count = (wet: Uint8Array) => wet.reduce((a, b) => a + b, 0);
const keyOf = (wet: Uint8Array) => wet.join('');

/** Whether lowering opened a channel or raising built a dam. */
const isPlain = (by: number, was: number, is: number) => (by < 0 ? !was && !!is : !!was && !is);

/** Cells whose change by `by` alters the water. */
function telling(o: Level, base: number[], now: number[], spring: number, by: number): number[] {
  const wet = wetness(now, spring);
  const was = keyOf(wet);
  return g.cells.filter((i) => {
    const v = now[i] + by;
    if (i === spring || v < LOW || v > HIGH || (now[i] - base[i]) * by < 0) return false;
    if (!o.twice && now[i] !== base[i]) return false;
    now[i] = v;
    const next = wetness(now, spring);
    now[i] -= by;
    if (o.plain && !isPlain(by, wet[i], next[i])) return false;
    return keyOf(next) !== was;
  });
}

/** The share of players who win by always taking the scoop that helps most at once. */
function greedyWins(h: Hill, random: Random, runs = 8): number {
  const open = g.cells.filter((i) => isOpen(h, i));
  let wins = 0;
  for (let r = 0; r < runs; r++) {
    const now = h.heights.slice();
    for (let k = 0; k < h.scoops; k++) {
      const wet = wetness(now, h.spring);
      const near = open.filter((i) => wet[i] || NEAR[i].some((j) => wet[j]));
      const far = open.find((i) => !near.includes(i) && now[i] > LOW && now[i] < HIGH);
      const pool = far === undefined ? near : [...near, far];
      let best = troubles(h, wet);
      let picks: Scoop[] = [];
      for (const a of pool) {
        if (now[a] <= LOW) continue;
        now[a]--;
        for (const b of pool) {
          if (a === b || now[b] >= HIGH) continue;
          now[b]++;
          const t = troubles(h, wetness(now, h.spring));
          now[b]--;
          if (t < best) {
            best = t;
            picks = [[a, b]];
          } else if (t === best && picks.length) picks.push([a, b]);
        }
        now[a]++;
      }
      if (!picks.length) break;
      const [a, b] = random.pick(picks);
      now[a]--;
      now[b]++;
      if (!best) {
        wins++;
        break;
      }
    }
  }
  return wins / runs;
}

interface Made {
  hill: Hill;
  answer: Answer;
}

function attempt(o: Level, random: Random): Made | null {
  const { heights, source: spring } = hillside(random, {
    rows: SIZE,
    cols: SIZE,
    low: LOW,
    high: HIGH,
  });
  const before = wetness(heights, spring);
  const start = count(before);
  if (start < 5 || start > 15) return null;

  const now = heights.slice();
  for (let k = 0; k < o.scoops; k++) {
    for (const by of random.shuffle([-1, 1])) {
      const cells = telling(o, heights, now, spring, by);
      if (!cells.length) return null;
      now[random.pick(cells)] += by;
    }
  }
  const after = wetness(now, spring);
  const end = count(after);
  if (end < 5 || end > 18) return null;
  const free = g.cells.filter((i) => i !== spring && now[i] === heights[i]);
  const came = free.filter((i) => after[i] && !before[i]);
  const went = free.filter((i) => !after[i] && before[i]);
  if (!came.length || !went.length) return null;

  const fields = scatter(random, o.fields, { from: came, gap: 2, apart });
  if (fields.length < o.fields) {
    // A field the water already reaches has to keep it.
    const stays = free.filter((i) => after[i] && before[i]);
    fields.push(
      ...scatter(random, o.fields - fields.length, { from: stays, gap: 2, apart, taken: fields }),
    );
  }
  if (fields.length < o.fields) return null;
  const cottages = scatter(random, 1, { from: went, gap: 2, apart, taken: fields });
  if (!cottages.length) return null;
  const hill: Hill = { heights, spring, fields, cottages, scoops: o.scoops };
  const target = keyOf(after);

  for (;;) {
    const short = search(hill, o.scoops - 1, 12, NODES);
    if (short.cut) return null;
    const found = short.list.length ? short : search(hill, o.scoops, LIMIT, NODES);
    if (found.cut || !found.list.length) return null;
    const ways = new Map<string, Answer>();
    for (const a of found.list) {
      const key = keyOf(a.wet);
      const had = ways.get(key);
      if (!had || a.needed > had.needed) ways.set(key, a);
    }
    if (!short.list.length && ways.size <= o.ways && found.list.length <= o.answers) {
      const fits = [...ways.values()].filter((a) => {
        if (a.needed < o.needed) return false;
        const last = heightsAfter(hill, a.steps);
        return g.cells.every((i) => {
          const by = last[i] - heights[i];
          if (!by) return true;
          if (!o.twice && Math.abs(by) > 1) return false;
          // Spare earth changes nothing, so only judge changes beside the water.
          const idle = before[i] === a.wet[i] && !NEAR[i].some((j) => before[j] || a.wet[j]);
          return !o.plain || idle || isPlain(by, before[i], a.wet[i]);
        });
      });
      const answer = fits.sort((a, b) => b.needed - a.needed)[0];
      return answer ? { hill, answer } : null;
    }
    const taken = [...fields, ...cottages];
    if (taken.length >= o.goals) return null;
    // Adds the goal that rules out the most other answers.
    let pick = -1;
    let top = 0;
    for (const i of random.shuffle(free)) {
      if (taken.includes(i)) continue;
      if (!after[i] && cottages.length > fields.length) continue;
      let score = 0;
      for (const [key, a] of ways) if (key !== target && a.wet[i] !== after[i]) score++;
      if (!score) continue;
      if (before[i] !== after[i]) score *= 1.5;
      if (taken.some((t) => apart(t, i) < 2)) score *= 0.4;
      if (score > top) [pick, top] = [i, score];
    }
    if (pick < 0) return null;
    (after[pick] ? fields : cottages).push(pick);
  }
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const made = generate<Made | null>(random, {
    tries: 1000,
    fallback: null,
    make: (r) => attempt(o, r),
    playable: (m) => {
      const share = greedyWins(m!.hill, random);
      return share >= o.greedy[0] && share <= o.greedy[1];
    },
  });
  return made && write(made.hill, made.answer.steps);
}

await fill('scoop-and-spill', { make, same: (p) => sameBoard(p.slice(0, g.size)) });
