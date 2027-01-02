// Finds and labels targets for large boards and ciphers.
import type { MiniBoardCue } from '../../mini/areas/board-play';
import type { Coord } from '../coords';
import { LOCATE_LIMITS, type Sighting, type Spot } from '../wire';
import type { LocateArea, LocateScene } from './types';

const cueOf = (c: unknown) => c as MiniBoardCue;
const cx = (s: Spot) => s.x + s.w / 2;
const cy = (s: Spot) => s.y + s.h / 2;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The cells of the board on screen, by index. */
function cellsOf(seen: Sighting, size: number): Map<number, number> | null {
  let best: Map<number, number> | null = null;
  let tie = false;
  seen.groups.forEach((g, k) => {
    if (g.kind !== 'grid' && g.kind !== 'free') return;
    const map = new Map<number, number>();
    seen.spots.forEach((s, i) => {
      if (s.group === k && s.kind === 'cell' && /^\d+$/.test(s.id)) map.set(Number(s.id), i);
    });
    if (!map.size || Math.max(...map.keys()) >= size) return;
    if (!best || map.size > best.size) {
      best = map;
      tie = false;
    } else if (map.size === best.size) tie = true;
  });
  return tie ? null : best;
}

/** Letters laid out one by one, each called what its target is called. */
function lettersOf(s: LocateScene): Map<number, number> | null {
  const things = (s.desc.groups[0]?.things ?? []).filter((t) => t.target !== undefined);
  const head = (l: string) => l.split(',')[0].trim().toLowerCase();
  const heads = new Set(things.map((t) => head(t.label)));
  const spots = s.seen.spots.flatMap((x, i) =>
    x.kind !== 'key' && heads.has(head(x.label)) ? [i] : [],
  );
  if (!things.length || spots.length !== things.length) return null;
  const map = new Map<number, number>();
  for (let k = 0; k < things.length; k++) {
    if (head(things[k].label) !== head(s.seen.spots[spots[k]].label)) return null;
    map.set(things[k].target!, spots[k]);
  }
  return map;
}

const anchorsOf = (seen: Sighting, spots: number[]) => {
  const by = (f: (p: Spot) => number) =>
    spots.reduce((m, i) => (f(seen.spots[i]) < f(seen.spots[m]) ? i : m));
  return [...new Set([by((p) => p.x + p.y), by((p) => -(p.x + p.y))])].slice(0, LOCATE_LIMITS.held);
};

export const board: LocateArea = {
  name: 'board',

  pair(s) {
    const part = s.frame.shown.parts[0];
    if (!part || (part.kind !== 'grid' && part.kind !== 'track')) return null;
    if (part.kind === 'track' && !cueOf(s.cues).at) return lettersOf(s);
    return cellsOf(s.seen, part.cells.length);
  },

  find(s, a, targets) {
    const list = [...new Set(targets)];
    if (!list.length || list.some((t) => t >= 1000)) return undefined;
    const b = cueOf(s.cues);
    const at = list.map((t) => s.spot(t));
    if (at.some((i) => i === undefined)) return null;
    const spots = at as number[];
    const kind = b.play?.kind;
    if (kind === 'travel' && spots.length === 2)
      return { at: [[spots[0]], [spots[1]]], travels: true };
    if (spots.length === 1) return { at: [spots] };
    // Stretches come as pairs of ends.
    const stretch = kind === 'paint' || (kind === 'cipher' && /^Write /.test(a.label));
    if (stretch && spots.length % 2 === 0) {
      const out: number[][] = [];
      for (let k = 0; k < spots.length; k += 2) out.push([spots[k], spots[k + 1]]);
      return { at: out.slice(0, 6) };
    }
    return { at: spots.slice(0, 6).map((i) => [i]) };
  },

  labels(cues) {
    const b = cueOf(cues);
    return !!b.names || (b.play?.kind === 'cipher' && !!b.play.numbered);
  },

  prepare(s, memory) {
    const b = cueOf(s.cues);
    if (b.names !== 'squares' && b.names !== 'rows') return;
    // Moves here are worked out when spoken, so none names a cell beforehand.
    const key = `0:${b.names === 'squares' ? 'sq' : 'rc'}`;
    if (memory.used.has(`${key}:c`)) return;
    memory.used.add(`${key}:c`).add(`${key}:r`);
    for (const side of b.sides ?? [])
      memory.sides.set(`${key}:${side === 'top' || side === 'bottom' ? 'c' : 'r'}`, side);
  },

  coords(s, base) {
    const b = cueOf(s.cues);
    const { seen } = s;
    const p = b.play;
    if (p?.kind === 'cipher') {
      if (!p.numbered || !p.spans) return null;
      const labels: Coord[] = [];
      const used: number[] = [];
      p.spans.forEach((span, w) => {
        const first = s.spot(span[0]);
        const last = s.spot(span[span.length - 1]);
        if (first === undefined || last === undefined) return;
        const A = seen.spots[first];
        const Z = seen.spots[last];
        used.push(first, last);
        labels.push({
          text: `${w + 1}`,
          x: r1((A.x + Z.x + Z.w) / 2),
          y: r1(A.y + A.h + 7),
          at: 'bottom',
        });
      });
      return labels.length ? { ...base, labels, anchors: anchorsOf(seen, used) } : null;
    }
    if (b.names === 'numbers') {
      const labels: Coord[] = [];
      const used: number[] = [];
      (b.numbered ?? []).forEach((t, k) => {
        const i = s.spot(t);
        if (i === undefined) return;
        used.push(i);
        labels.push({
          text: `${k + 1}`,
          x: r1(cx(seen.spots[i])),
          y: r1(cy(seen.spots[i])),
          at: 'in',
        });
      });
      return labels.length
        ? { ...base, labels, anchors: anchorsOf(seen, used) }
        : { ...base, labels: [] };
    }
    return null;
  },
};
