import { defineSummary, type SketchCell } from 'zolvery';
import { BEACONS, FAR, FOUND, foundIn, NEAR, SIZE, type View } from './rules';

export default defineSummary<View>((v, { result }) => {
  const cells: (SketchCell | null)[] = Array(SIZE * SIZE).fill(null);
  v.searches.forEach(({ seat, cell, reading }, i) => {
    cells[cell] = {
      piece:
        reading === FOUND
          ? { tone: 'hold', shape: 'diamond' }
          : { seat, label: reading === FAR ? '3+' : String(reading) },
      tint: reading === NEAR ? 'accent' : undefined,
      last: i === v.searches.length - 1,
    };
  });
  const found = `${foundIn(v.searches).length} of ${BEACONS} beacons`;
  return {
    note: result
      ? `${found} found`
      : v.phase === 'search'
        ? `${found} · ${v.budget - v.searches.length} searches left`
        : `${found} · Hunting the jammer`,
    board: { rows: SIZE, cols: SIZE, accent: 'lilac', cells },
  };
});
