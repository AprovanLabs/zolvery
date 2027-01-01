// A river or ridge drawn between the points of a network.
import type { Random } from '../api';
import type { EdgeNet } from './edges';
import { flood } from './flood';
import { generate } from './generate';
import { sway, unit } from './ground';
import type { Point } from './physics';

export interface DivideOptions {
  /** Which way the divide runs. By default across the longer side of the network. */
  lay?: 'across' | 'down';
  /** Edges left open over it. Defaults to 2. */
  crossings?: number;
  /** How much it bends, from 0 for straight to 1. Defaults to 0.5. */
  wander?: number;
  /** Share of the points on side 0. Defaults to 0.5. */
  share?: number;
}

export interface NetDivide {
  /** The side of each point: 0 above or left of the divide, 1 below or right. */
  side: number[];
  /** Edges kept open over the divide, spread along it. */
  crossings: number[];
  /** Edges the divide closes. */
  closed: number[];
  /** A line to draw between the two sides, from one end to the other. */
  line: Point[];
}

const tidy = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Divides an `edgeNet` in two, as a river or ridge between towns, and keeps
 * only a few well-spread edges over it. Each side stays joined within itself.
 * Returns null when the network can't be split that way. For cells of a
 * board use `makeBarrier`.
 */
export function divideNet(random: Random, net: EdgeNet, o: DivideOptions = {}): NetDivide | null {
  if (net.size < 2) return null;
  const xs = net.at.map((p) => p[0]);
  const ys = net.at.map((p) => p[1]);
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const flat = (o.lay ?? (r - l > b - t ? 'down' : 'across')) === 'across';
  const along = flat ? xs : ys;
  const across = flat ? ys : xs;
  const [a0, a1, c0, c1] = flat ? [l, r, t, b] : [t, b, l, r];
  const len = a1 - a0 || 1;
  const wide = c1 - c0 || 1;
  const want = Math.max(1, Math.round(o.crossings ?? 2));
  const share = Math.max(0.1, Math.min(0.9, o.share ?? 0.5));
  const wander = unit(o.wander, 0.5);
  const count = Math.max(1, Math.min(net.size - 1, Math.round(net.size * share)));
  let usual = 0;
  for (const e of net.edges) {
    const [p, q] = net.beside(e);
    usual += Math.sqrt((xs[p] - xs[q]) * (xs[p] - xs[q]) + (ys[p] - ys[q]) * (ys[p] - ys[q]));
  }
  usual = net.edgeCount ? usual / net.edgeCount : 1;

  return generate<NetDivide | null>(random, {
    tries: 12,
    fallback: null,
    make(rand, attempt) {
      const wave = sway(rand, 2 + rand.int(0, 1));
      const swing = wander * wide * 0.22 * (1 - attempt / 12);
      const tilt = (rand.next() - 0.5) * wander * wide * 0.3;
      const bend = (a: number) => {
        const u = (a - a0) / len;
        return swing * wave(u) + tilt * (u - 0.5);
      };
      const key = net.cells.map((i) => across[i] - bend(along[i]));
      const order = net.cells.slice().sort((p, q) => key[p] - key[q] || p - q);
      const side: number[] = new Array(net.size).fill(1);
      for (const i of order.slice(0, count)) side[i] = 0;
      for (const first of [order[0], order[net.size - 1]]) {
        const s = side[first];
        const size = s ? net.size - count : count;
        if (flood(net, first, (i) => side[i] === s).length !== size - 1) return null;
      }
      const over = net.edges.filter((e) => {
        const [p, q] = net.beside(e);
        return side[p] !== side[q];
      });
      if (over.length < want) return null;
      const mid = (e: number, v: number[]) => {
        const [p, q] = net.beside(e);
        return (v[p] + v[q]) / 2;
      };
      over.sort((e, f) => mid(e, along) - mid(f, along) || e - f);
      const crossings: number[] = [];
      const ends = new Set<number>();
      for (let k = 0; k < want; k++) {
        const from = Math.floor((k * over.length) / want);
        const to = Math.max(from + 1, Math.floor(((k + 1) * over.length) / want));
        const part = over.slice(from, to);
        const free = part.filter((e) => !net.beside(e).some((i) => ends.has(i)));
        // Leans toward the middle of each stretch.
        const pool = free.length ? free : part;
        const inner = pool.slice(Math.floor(pool.length / 4), Math.ceil((pool.length * 3) / 4));
        const e = rand.pick(inner.length ? inner : pool);
        crossings.push(e);
        for (const i of net.beside(e)) ends.add(i);
      }
      const level = (key[order[count - 1]] + key[order[count]]) / 2;
      const line: Point[] = [];
      const steps = 12;
      for (let k = 0; k <= steps; k++) {
        const a = a0 - usual / 2 + ((len + usual) * k) / steps;
        const c = level + bend(a);
        line.push(flat ? [tidy(a), tidy(c)] : [tidy(c), tidy(a)]);
      }
      return { side, crossings, closed: over.filter((e) => !crossings.includes(e)), line };
    },
  });
}
