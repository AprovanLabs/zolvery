// Makes the valley for one match: a river of channels and the plots beside them.
import { generate, makeRiver, type Random, type River, type RiverNet, riverNet } from 'zolvery';

/** A plot as [channel, x, y]. */
export type Plot = [channel: number, x: number, y: number];

export interface Valley {
  river: River;
  plots: Plot[];
  width: number;
  height: number;
}

interface Size {
  length: number;
  across: number;
  forks: number;
  /** Fewest and most plots. */
  plots: [number, number];
  each: number;
}

const SIZES: Record<number, Size> = {
  2: { length: 6, across: 3, forks: 6, plots: [11, 14], each: 2 },
  3: { length: 6, across: 3, forks: 7, plots: [16, 18], each: 2 },
  4: { length: 7, across: 3, forks: 8, plots: [20, 22], each: 2 },
};

const STEP = 1.6;
const SPAN = 2.5;
const SIDE = 1.15;
const END = 0.6;

function lay(river: River, net: RiverNet, width: number, height: number, size: Size, r: Random) {
  const odds = net.odds().channels;
  // A channel that every way down uses would give points for free.
  const open = net.edges.filter((e) => odds[e] > 0.01 && odds[e] < 0.99);
  const find = (each: number) =>
    net.spots({
      channels: open,
      aside: 0.6,
      gap: 1,
      clear: 0.55,
      each,
      bounds: [0.5, 0.5, width - 0.5, height - 0.5],
      taken: net.forks.map((f) => river.at[f]),
    });
  let spots = find(1);
  if (spots.length < size.plots[0] && size.each > 1) spots = find(size.each);
  // Thins out extra plots, starting with channels that have two.
  const count = net.fillEdges(() => 0);
  for (const s of spots) count[s.channel]++;
  const drop = new Set<number>();
  const order = r.shuffle(spots.map((_, i) => i));
  for (const least of [2, 1])
    for (const i of order) {
      if (spots.length - drop.size <= size.plots[1]) break;
      const e = spots[i].channel;
      if (drop.has(i) || count[e] < least) continue;
      drop.add(i);
      count[e]--;
    }
  const plots = spots
    .filter((_, i) => !drop.has(i))
    .map(
      (s): Plot => [s.channel, Math.round(s.at[0] * 100) / 100, Math.round(s.at[1] * 100) / 100],
    );
  const valley: Valley = { river, plots, width, height };
  return { valley, count };
}

function judge(net: RiverNet, courses: number[][], count: number[], depth: number) {
  let low = Infinity;
  let high = 0;
  for (const c of courses) {
    let plots = 0;
    for (const e of c) plots += count[e];
    low = Math.min(low, plots);
    high = Math.max(high, plots);
  }
  if (low < 3) return null;
  const odds = net.odds().channels;
  const kinds = new Set<number>();
  for (const e of net.edges) if (count[e]) kinds.add(Math.round(odds[e] * 8));
  // Ways down of similar worth, many gates on each, and a mix of safe and risky plots.
  return Math.min(low, 7) * 2 - (high - low) * 1.5 + Math.min(kinds.size, 4) + depth * 1.5;
}

export function makeValley(random: Random, seats: number): Valley {
  const size = SIZES[seats] ?? SIZES[4];
  const width = (size.across - 1) * SPAN + 2 * SIDE;
  const height = Math.round((size.length * STEP + 2 * END) * 100) / 100;
  const bounds = [SIDE, END, width - SIDE, height - END] as const;
  const shape = { length: size.length, width: size.across, bounds, wobble: 0.5 };
  const made = generate(random, {
    tries: 8,
    enough: 21,
    make(r) {
      const river = makeRiver(r, {
        ...shape,
        mouths: r.int(1, 2),
        branching: 0.65,
        rejoining: 0.5,
        forks: size.forks,
      });
      const net = riverNet(river);
      if (net.below(0).length < 2 || !net.joins.length) return null;
      if (Math.abs(net.forks.length - size.forks) > 1) return null;
      const courses = net.courses(0, undefined, 16);
      let shallow = Infinity;
      let gates = 0;
      for (const c of courses) {
        let here = 0;
        for (const e of c) if (net.below(net.beside(e)[0]).length > 1) here++;
        shallow = Math.min(shallow, here);
        gates += here;
      }
      if (shallow < 2) return null;
      const { valley, count } = lay(river, net, width, height, size, r);
      if (valley.plots.length < size.plots[0]) return null;
      const score = judge(net, courses, count, shallow + gates / courses.length);
      return score === null ? null : { valley, score };
    },
    score: (m) => m.score,
    fallback: () => {
      const river = makeRiver(random, { ...shape, even: true, length: 4, mouths: 2 });
      const { valley } = lay(river, riverNet(river), width, height, { ...size, each: 2 }, random);
      return { valley, score: -1 };
    },
  });
  return made.valley;
}
