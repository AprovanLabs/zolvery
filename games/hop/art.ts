// Paints and small drawing helpers shared by the scene and the bunny.

export interface Ink {
  ink: string;
  paper: string;
  rule: string;
  used: string;
  faint: string;
  soft: string;
  hold: string;
  good: string;
  bad: string;
  accent: string;
  tint: string;
  deep: string;
  font: string;
}

const mix = (hex: string, share: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(255 + (((n >> s) & 255) - 255) * share);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

export function readInk(el: Element): Ink {
  const css = getComputedStyle(el);
  const v = (n: string) => css.getPropertyValue(`--z-${n}`).trim();
  const accent = v('accent') || '#7aa2ff';
  return {
    ink: v('ink'),
    paper: v('paper'),
    rule: v('rule'),
    used: v('used'),
    faint: v('faint'),
    soft: v('soft'),
    hold: v('hold'),
    good: v('good'),
    bad: v('bad'),
    accent,
    tint: mix(accent, 0.3),
    deep: v('deep'),
    font: v('display'),
  };
}

export type Pen = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;

export function paint(c: Pen, fill: string | null, line: string | null, w = 3) {
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (line) {
    c.lineWidth = w;
    c.strokeStyle = line;
    c.stroke();
  }
}

export function oval(c: Pen, x: number, y: number, rx: number, ry: number, turn = 0) {
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), turn, 0, TAU);
}

export function box(c: Pen, x: number, y: number, w: number, h: number, r: number | number[]) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

export function seg(c: Pen, ...p: number[]) {
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
}

export function curve(
  c: Pen,
  x: number,
  y: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
) {
  c.beginPath();
  c.moveTo(x, y);
  c.quadraticCurveTo(cx, cy, x2, y2);
}

/** A limb with an outline: a thick ink stroke under a thinner colored one. */
export function limb(c: Pen, k: Ink, fill: string, w: number, ...p: number[]) {
  const path = () => (p.length === 6 ? curve(c, p[0], p[1], p[2], p[3], p[4], p[5]) : seg(c, ...p));
  path();
  paint(c, null, k.ink, w + 5.5);
  paint(c, null, fill, w);
}

export function starPath(c: Pen, x: number, y: number, r: number, turn = 0, inner = 0.52) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = turn + (i * Math.PI) / 5 - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  c.closePath();
}

export function heartPath(c: Pen, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y + r * 0.9);
  c.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.9, y - r * 1.3, x, y - r * 0.45);
  c.bezierCurveTo(x + r * 0.9, y - r * 1.3, x + r * 1.5, y - r * 0.1, x, y + r * 0.9);
  c.closePath();
}

/** A value pulled toward a target on a spring. */
export class Spring {
  v = 0;
  constructor(
    public x: number,
    readonly stiff = 0.2,
    readonly damp = 0.75,
  ) {}
  to(target: number, dt: number) {
    for (let left = dt; left > 0; left -= 1) {
      const d = Math.min(1, left);
      this.v = (this.v + (target - this.x) * this.stiff * d) * this.damp ** d;
      this.x += this.v * d;
    }
    return this.x;
  }
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
