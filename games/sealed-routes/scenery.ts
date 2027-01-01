// Draws the river or ridge beneath the roads of the map.
import { alongPath, type Point, pathLength } from 'zolvery';
import { type Atlas, crosses, levelAt } from './map';

/** The margin `EdgeBoard` leaves around the towns of a network, in hundredths. */
const MARGIN = 32;
/** Extra room at the sides for the names of towns. */
const SIDE = 14;

/** The corners of the area the board shows, in hundredths. */
export function frame(towns: Point[]): [number, number, number, number] {
  const xs = towns.map((p) => p[0]);
  const ys = towns.map((p) => p[1]);
  return [Math.min(...xs) - SIDE, Math.min(...ys), Math.max(...xs) + SIDE, Math.max(...ys)];
}

const f = (n: number) => Math.round(n * 10) / 10;
const pt = ([x, y]: Point) => `${f(x)} ${f(y)}`;

/** Eases the kinks out of a line. */
function soften(line: Point[]): Point[] {
  return line.map(([x, y], k) => {
    const a = line[Math.max(0, k - 1)][1];
    const b = line[Math.min(line.length - 1, k + 1)][1];
    return [x, (a + 2 * y + b) / 4];
  });
}

/** A smooth curve through every point. */
function curve(line: Point[]): string {
  let d = `M${pt(line[0])}`;
  for (let k = 1; k < line.length - 1; k++) {
    const [a, b] = [line[k], line[k + 1]];
    d += `Q${pt(a)} ${pt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])}`;
  }
  return `${d}L${pt(line[line.length - 1])}`;
}

const stroke = (d: string, color: string, w: number, more = '') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;

/** Where a road meets the divide. */
function meeting(line: Point[], a: Point, b: Point): Point {
  let lo = 0;
  let hi = 1;
  const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let k = 0; k < 12; k++) {
    const m = (lo + hi) / 2;
    const [x, y] = at(m);
    if (y < levelAt(line, x)) lo = m;
    else hi = m;
  }
  return at(lo);
}

function river(line: Point[], over: [Point, Point][]): string {
  const d = curve(line);
  let out = stroke(d, '#9dbfe0', 30) + stroke(d, '#d3e6f7', 25);
  out += stroke(d, '#ffffff', 2.5, ' stroke-dasharray="12 34" opacity="0.9"');
  // A deck under each bridge.
  for (const [a, b] of over) {
    const [x, y] = meeting(line, a, b);
    const turn = f((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
    out += `<g transform="translate(${f(x)} ${f(y)}) rotate(${turn})"><rect x="-22" y="-11" width="44" height="22" rx="3" fill="#efe6d6" stroke="#8a7a62" stroke-width="2"/><path d="M-11 -11v22M0 -11v22M11 -11v22" stroke="#c9b99f" stroke-width="1.5"/></g>`;
  }
  return out;
}

function ridge(line: Point[], over: [Point, Point][], left: number, right: number): string {
  const d = curve(line);
  let out = stroke(d, '#ece6db', 34);
  const gaps = over.map(([a, b]) => meeting(line, a, b)[0]);
  const total = pathLength(line);
  const peaks: Point[] = [];
  const count = Math.round(total / 20);
  for (let k = 0; k <= count; k++) {
    const p = alongPath(line, k / count);
    if (p[0] < left - 8 || p[0] > right + 8) continue;
    if (gaps.some((g) => Math.abs(g - p[0]) < 27)) continue;
    peaks.push(p);
  }
  peaks
    .map((p, k) => ({ p, h: [30, 23, 27, 21][k % 4] }))
    .sort((m, n) => m.p[1] - n.p[1])
    .forEach(({ p: [x, y], h }) => {
      const w = h * 0.68;
      const base = y + 13;
      const top = base - h;
      out += `<path d="M${pt([x - w, base])}L${pt([x, top])}L${pt([x + w, base])}Z" fill="#d9cfbd" stroke="#7d705c" stroke-width="2" stroke-linejoin="round"/>`;
      out += `<path d="M${pt([x + 1, top + 3])}L${pt([x + w - 3, base - 1])}L${pt([x + 2, base - 1])}Z" fill="#bcae95"/>`;
    });
  return out;
}

/** The divide as a CSS background that lines up with the `EdgeBoard` of the map. */
export function scenery({ towns, roads, divide }: Atlas): string {
  const box = frame(towns);
  const [l, t, r, b] = [box[0] - MARGIN, box[1] - MARGIN, box[2] + MARGIN, box[3] + MARGIN];
  const first = divide.line[0];
  const last = divide.line[divide.line.length - 1];
  // Carry both ends past the edges of the board.
  const line: Point[] = [[l - 40, first[1]], ...soften(divide.line), [r + 40, last[1]]];
  const over = roads
    .filter(([p, q]) => crosses(divide, p, q))
    .map(([p, q]): [Point, Point] =>
      divide.side[p] ? [towns[q], towns[p]] : [towns[p], towns[q]],
    );
  const body = divide.kind === 'river' ? river(line, over) : ridge(line, over, l, r);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${l} ${t} ${r - l} ${b - t}" preserveAspectRatio="none">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
