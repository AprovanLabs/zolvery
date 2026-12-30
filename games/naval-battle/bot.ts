// Aims using only what the shooter has been told.
import { bestOf, ORTHO, type Random, type Strength } from 'zolvery';
import { berths, FLEET, HIT, hull, marks, sea, sunkIn, UNKNOWN, type Waters } from './fleet';

/** Open cells beside hits on ships still afloat. */
function beside(m: number[]): number[] {
  const out = new Set<number>();
  for (const c of sea.cells)
    if (m[c] === HIT) for (const n of sea.neighbors(c)) if (m[n] === UNKNOWN) out.add(n);
  return [...out];
}

/** Open cells that continue a line of two or more hits. */
function ends(m: number[]): number[] {
  const out: number[] = [];
  for (const c of sea.cells) {
    if (m[c] !== UNKNOWN) continue;
    for (const d of ORTHO) {
      const a = sea.step(c, d);
      if (a >= 0 && m[a] === HIT && m[sea.step(c, d, 2)] === HIT) {
        out.push(c);
        break;
      }
    }
  }
  return out;
}

/** How many ways the remaining ships could cover each cell. */
function density(m: number[], lengths: number[]): number[] {
  const score = sea.fill(0);
  const chasing = m.includes(HIT);
  for (const length of lengths) {
    for (const b of berths(length)) {
      const cells = hull(b, length);
      let hits = 0;
      let ok = true;
      for (const c of cells) {
        if (m[c] === HIT) hits++;
        else if (m[c] !== UNKNOWN) {
          ok = false;
          break;
        }
      }
      if (!ok || (chasing && !hits)) continue;
      const w = chasing ? 20 ** hits : 1;
      for (const c of cells) if (m[c] === UNKNOWN) score[c] += w;
    }
  }
  return score;
}

export function aim(target: Waters, strength: Strength, random: Random): number {
  const m = marks(target);
  const open = sea.cells.filter((c) => m[c] === UNKNOWN);
  const near = beside(m);

  if (strength === 'easy') return random.pick(near.length && random.next() < 0.5 ? near : open);

  if (strength === 'medium') {
    const line = ends(m);
    if (line.length) return random.pick(line);
    if (near.length) return random.pick(near);
    const parity = open.filter((c) => sea.dark(c));
    return random.pick(parity.length ? parity : open);
  }

  const sunk = sunkIn(target);
  const score = density(
    m,
    FLEET.flatMap((s, i) => (sunk[i] ? [] : [s.length])),
  );
  const top = score[bestOf(open, (c) => score[c])!];
  if (!top) return random.pick(near.length ? near : open);
  // A little slack keeps the opening from being the same every game.
  const slack = near.length ? 1 : 0.9;
  return random.pick(open.filter((c) => score[c] >= top * slack));
}
