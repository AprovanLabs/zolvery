import { colOf, H, isFinish, rowOf, W } from './course';

const ROUND = 0.22;

/** The outline of the road as one SVG path, with gently rounded corners. */
export function outline(map: string): string {
  const road = (r: number, c: number) =>
    r >= 0 && r < H && c >= 0 && c < W && map[r * W + c] === '.';
  // Edges run clockwise around each road square, keyed by where they start.
  const next = new Map<number, number[]>();
  const v = (r: number, c: number) => r * (W + 1) + c;
  const edge = (a: number, b: number) => next.set(a, [...(next.get(a) ?? []), b]);
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      if (!road(r, c)) continue;
      if (!road(r - 1, c)) edge(v(r, c), v(r, c + 1));
      if (!road(r, c + 1)) edge(v(r, c + 1), v(r + 1, c + 1));
      if (!road(r + 1, c)) edge(v(r + 1, c + 1), v(r + 1, c));
      if (!road(r, c - 1)) edge(v(r + 1, c), v(r, c));
    }
  const xy = (k: number): [number, number] => [k % (W + 1), Math.floor(k / (W + 1))];
  const f = (n: number) => Math.round(n * 100) / 100;
  let d = '';
  for (const first of next.keys()) {
    const loop: [number, number][] = [];
    let at = first;
    let was = -1;
    while (next.get(at)?.length) {
      const outs = next.get(at)!;
      // Where two squares touch at a corner, turn right to stay on one.
      let pick = 0;
      if (outs.length > 1 && was >= 0) {
        const [x0, y0] = xy(was);
        const [x1, y1] = xy(at);
        pick = outs.findIndex((o) => {
          const [x2, y2] = xy(o);
          return (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1) > 0;
        });
        if (pick < 0) pick = 0;
      }
      loop.push(xy(at));
      was = at;
      at = outs.splice(pick, 1)[0];
    }
    const n = loop.length;
    const corners = loop.filter(([x, y], k) => {
      const [ax, ay] = loop[(k + n - 1) % n];
      const [bx, by] = loop[(k + 1) % n];
      return (x - ax) * (by - y) !== (y - ay) * (bx - x);
    });
    const m = corners.length;
    corners.forEach(([x, y], k) => {
      const [ax, ay] = corners[(k + m - 1) % m];
      const [bx, by] = corners[(k + 1) % m];
      const inX = f(x + Math.sign(ax - x) * ROUND);
      const inY = f(y + Math.sign(ay - y) * ROUND);
      const outX = f(x + Math.sign(bx - x) * ROUND);
      const outY = f(y + Math.sign(by - y) * ROUND);
      d += `${k ? 'L' : 'M'}${inX} ${inY}Q${x} ${y} ${outX} ${outY}`;
    });
    if (m) d += 'Z';
  }
  return d;
}

/** The road, its dots, and the checkered finish. */
export function Ground({ map }: { map: string }) {
  const d = outline(map);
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
