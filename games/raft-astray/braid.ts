// The river of Raft Astray in the form its state keeps. The kit's `makeRiver`
// makes it as a `journey`, where every fork is a real choice between two mouths.
import { type JourneyOptions, makeRiver, type Random, type RiverNet, riverNet } from 'zolvery';

/** One place on the river. */
export interface Fork {
  /** How far downstream, from 0 at the spring. */
  row: number;
  /** Across the valley, from 0 at the left bank to 100 at the right. */
  x: number;
  /** The places the left and right channels lead to. Empty at a mouth. */
  down: number[];
  /** Bends on the way down each channel, as [x, row] pairs. */
  via?: [number, number][][];
}

export interface Braid {
  /** In order downstream and from left to right. The spring is first and the mouths last. */
  forks: Fork[];
  /** Rows below the spring. */
  length: number;
}

/** A new river whose longest way down has `length` forks. */
export function braid(random: Random, length: number, journey: JourneyOptions): Braid {
  const river = makeRiver(random, { length, journey, bounds: [0, 0, 100, length] });
  const forks = river.at.map(([x, row]): Fork => ({ row, x, down: [] }));
  river.channels.forEach(([a, b], e) => {
    const f = forks[a];
    const via = river.bends?.[e] ?? [];
    if (via.length) {
      f.via ??= [[], []];
      f.via[f.down.length] = via;
    }
    f.down.push(b);
  });
  return { forks, length: forks[forks.length - 1].row };
}

/**
 * A value for every place, worked back up from the mouths. `mouth` gives
 * each mouth's value by its index from the left, and `join` combines the
 * values below a fork.
 */
export function upstream<T>(
  b: Braid,
  mouth: (index: number) => T,
  join: (below: T[], fork: number) => T,
): T[] {
  const first = b.forks.findIndex((f) => !f.down.length);
  return netOf(b).reckon(
    (i) => mouth(i - first),
    // Channel `2 * fork` goes left.
    (below, i, ways) => join(ways[0] % 2 ? [below[1], below[0]] : below, i),
  );
}

const nets = new WeakMap<Fork[], RiverNet>();

/** The same river as a kit `RiverNet`. Channel `2 * fork` goes left and the next goes right. */
export function netOf(b: Braid): RiverNet {
  const known = nets.get(b.forks);
  if (known) return known;
  const net = riverNet({
    at: b.forks.map((f) => [f.x, f.row]),
    channels: b.forks.flatMap((f, i) => f.down.map((d): [number, number] => [i, d])),
  });
  nets.set(b.forks, net);
  return net;
}
