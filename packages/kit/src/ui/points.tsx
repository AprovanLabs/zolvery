/** A straight line between the centers of two cells. */
export type Link = readonly [from: number, to: number];

/** Joins each shown cell to the shown cells right of and below it. */
function lattice(rows: number, cols: number, shown: (i: number) => boolean): Link[] {
  const out: Link[] = [];
  for (let i = 0; i < rows * cols; i++) {
    if (!shown(i)) continue;
    if (i % cols < cols - 1 && shown(i + 1)) out.push([i, i + 1]);
    if (i + cols < rows * cols && shown(i + cols)) out.push([i, i + cols]);
  }
  return out;
}

/** The layer of lines under the cells of a board played on points. */
export function Points({
  points,
  rows,
  cols,
  flip,
  shown,
  trail,
}: {
  points: true | readonly Link[];
  rows: number;
  cols: number;
  flip?: boolean;
  shown: (i: number) => boolean;
  trail?: readonly (readonly number[])[];
}) {
  const at = (i: number) => {
    const p = flip ? rows * cols - 1 - i : i;
    return `${(p % cols) + 0.5} ${Math.floor(p / cols) + 0.5}`;
  };
  const links = points === true ? lattice(rows, cols, shown) : points;
  return (
    <svg
      className="z-points"
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={links.map(([a, b]) => `M${at(a)}L${at(b)}`).join('')} />
      {trail?.map((path, k) => {
        const p = path.filter((i) => i >= 0 && i < rows * cols);
        if (p.length < 2) return null;
        return <path key={k} data-trail="" d={`M${p.map(at).join('L')}`} />;
      })}
    </svg>
  );
}
