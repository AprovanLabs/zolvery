import { useId } from 'react';
import { cellOutline } from 'zolvery';
import { WALL } from './yard';

const LIP = 0.1;

/** Staggered joints, two courses to a cell, running on across joined walls. */
function joints(floor: readonly number[], cols: number): string {
  let s = '';
  floor.forEach((f, c) => {
    if (f !== WALL) return;
    const x = c % cols;
    const y = Math.floor(c / cols);
    const mid = y + 0.45;
    s += `M${x} ${mid - 0.5}h1M${x} ${mid}h1`;
    s += `M${x + 0.3} ${mid - 0.5}v0.5M${x + 0.7} ${mid}v0.5`;
  });
  return s;
}

/** Every wall of the yard, drawn as joined stone beneath the cells. */
export function Walls({ floor, cols }: { floor: readonly number[]; cols: number }) {
  const id = `oh${useId().replace(/\W/g, '')}`;
  const d = cellOutline(floor.length / cols, cols, (c) => floor[c] === WALL, {
    round: 0.26,
    inner: 0.14,
    inset: 0.06,
  });
  const up = `translate(0 ${-LIP})`;
  return (
    <g className="oh-walls">
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      <clipPath id={`${id}t`}>
        <path d={d} transform={up} />
      </clipPath>
      <path d={d} className="oh-wall-lip" />
      <g clipPath={`url(#${id})`}>
        <path d={d} transform={up} className="oh-wall-top" />
        <g clipPath={`url(#${id}t)`}>
          <path d={joints(floor, cols)} className="oh-wall-joint" />
          <path d={d} transform="translate(0 0.035)" className="oh-wall-shine" />
        </g>
      </g>
      <path d={d} className="oh-wall-edge" />
    </g>
  );
}
