import { cellOutline } from 'zolvery';
import { colOf, H, isFinish, rowOf, W } from './course';

/** The road, its dots, and the checkered finish. */
export function Ground({ map }: { map: string }) {
  const d = cellOutline(H, W, (i) => map[i] === '.', { round: 0.22 });
  let checks = '';
  let dots = '';
  for (let i = 0; i < W * H; i++) {
    if (map[i] !== '.') continue;
    const x = colOf(i);
    const y = rowOf(i);
    if (isFinish(i)) checks += `M${x} 0h.5v.5h-.5zM${x + 0.5} .5h.5v.5h-.5z`;
    else dots += `M${x + 0.5} ${y + 0.5}h0`;
  }
  return (
    <g className="nd-ground">
      <clipPath id="nd-clip">
        <path d={d} />
      </clipPath>
      <path d={d} className="nd-fill" />
      <path d={checks} className="nd-checks" clipPath="url(#nd-clip)" />
      <path d={dots} className="nd-dots" />
      <path d={d} className="nd-edge" />
    </g>
  );
}

export const Cross = () => (
  <svg className="nd-shut" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M2 2l6 6M8 2l-6 6" />
  </svg>
);
