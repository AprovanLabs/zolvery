// Draws Hop on a canvas. Nothing here affects the simulation.
import {
  box,
  clamp,
  curve,
  heartPath,
  type Ink,
  inkOf,
  oval,
  paint,
  Spring,
  seg,
  starPath,
  TAU,
  TOKENS,
} from './art';
import { COURSE, SIZE } from './body';
import { createBunny, type Mood, type Pose } from './bunny';
import { floorAt, type State, zoneOf } from './course';
import {
  BEE,
  BUBBLE,
  BUG,
  GAP,
  type Land,
  LEDGE,
  PAD,
  ROCK,
  THORN,
  type Thing,
  zoneStart,
} from './level';

export const LAND_NAMES: Record<Land, string> = {
  meadow: 'Clover Meadow',
  woods: 'Whisper Woods',
  dunes: 'Dune Flats',
  peaks: 'Frosty Peaks',
};

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  fall: number;
  shape: 'dot' | 'star' | 'chip' | 'puff' | 'ring' | 'heart';
  drag: number;
}
interface Note {
  x: number;
  y: number;
  text: string;
  life: number;
}

// Decoration only. Rules replace Math.random, and the view shares their Math.
let seed = 7;
const rnd = (a = 0, b = 1) => {
  seed = (seed * 16807) % 2147483647;
  return a + ((seed % 10000) / 10000) * (b - a);
};
const hash = (n: number) => {
  const h = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return h - Math.floor(h);
};

const HERO = 1.12;

export function createScene(
  canvas: HTMLCanvasElement,
  read: (el: Element, names: typeof TOKENS) => Record<(typeof TOKENS)[number], string>,
) {
  const c = canvas.getContext('2d')!;
  const k: Ink = inkOf(read(canvas, TOKENS));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bunny = createBunny(calm);
  let scale = 1;
  let W = 640;
  let H = 420;
  let base = 70;
  let bits: Bit[] = [];
  let notes: Note[] = [];
  let prev = { x: 0, y: 0 };
  let seen = { x: 0, y: 0 };
  let fallSpeed = 0;
  let shake = 0;
  let lift = 0;
  let clock = 0;
  let last = 0;
  let after = 0;
  let left = 0;
  let stride = 0;
  let soaring = false;
  let landMix = 1;
  let landWas: Land | null = null;
  let landNow: Land = 'meadow';
  let trail: { x: number; y: number }[] = [];
  const wobble = new Map<number, { at: number; kind: number }>();
  const endX = new Spring(0, 0.1, 0.8);
  let tumble = { x: 0, y: 0, vx: 0, vy: 0, turn: 0, down: false };

  const X = (x: number) => x - left;
  const Y = (y: number) => H - base - y + lift;

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // Narrow screens show a little less course, so the bunny stays readable.
    W = w < 480 ? 520 : clamp(w * 1.05, 680, 800);
    // Keep enough sky in view on short, wide screens.
    if ((h / w) * W < 400) W = (400 * w) / h;
    scale = canvas.width / W;
    H = canvas.height / scale;
    base = clamp(H * 0.17, 62, 130);
  }

  function bit(x: number, y: number, o: Partial<Bit> = {}) {
    if (bits.length > 160) bits.shift();
    const max = o.max ?? 30;
    bits.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: max,
      max,
      size: 4,
      color: k.paper,
      fall: 0,
      shape: 'dot',
      drag: 1,
      ...o,
    });
  }
  function burst(
    x: number,
    y: number,
    n: number,
    color: string,
    o: Partial<Bit> & { p?: number } = {},
  ) {
    const { p = 3, ...rest } = o;
    if (calm) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.3, 0.3);
      const v = p * rnd(0.6, 1.2);
      bit(x, y, {
        color,
        drag: 0.94,
        max: rnd(20, 32),
        ...rest,
        vx: Math.cos(a) * v + (o.vx ?? 0),
        vy: Math.sin(a) * v + (o.vy ?? 0),
        size: (o.size ?? 4) * rnd(0.7, 1.25),
      });
    }
  }
  function dust(s: State, n: number, power = 1) {
    if (calm) return;
    for (let i = 0; i < n; i++) {
      const d = i % 2 ? 1 : -1;
      bit(s.x + d * 8, s.y + 5, {
        vx: d * rnd(1, 2.6) * power + s.speed * 0.45,
        vy: rnd(0.2, 1.2),
        size: rnd(5, 8) * power,
        max: rnd(16, 24),
        shape: 'puff',
        drag: 0.93,
      });
    }
  }
  function note(s: State, text: string) {
    notes = [{ x: s.x + 16, y: s.y + 92, text, life: 60 }];
  }

  function stepped(s: State) {
    prev = seen;
    seen = { x: s.x, y: s.y };
    const things = s.level.things;
    const mid = s.y + SIZE / 2;
    const carry = s.speed * 0.8;
    if (!s.ground) fallSpeed = Math.max(fallSpeed, prev.y - s.y);
    if (s.ground) {
      stride += 0.16 + s.speed * 0.035;
      soaring = false;
    }
    for (const m of s.now) {
      const o = things[s.hit];
      if (m === 'jump') {
        bunny.kick('jump');
        dust(s, 4, 0.8);
        fallSpeed = 0;
      } else if (m === 'hop') {
        bunny.kick('hop');
        soaring = false;
        bit(s.x, s.y, { shape: 'ring', size: 26, max: 18, vx: carry * 0.6 });
        burst(s.x, s.y, 5, k.paper, { p: 2.5, vx: carry * 0.6, shape: 'puff', size: 5, max: 18 });
      } else if (m === 'land') {
        const f = clamp(fallSpeed / 12, 0.3, 1.2);
        bunny.kick('land', f);
        dust(s, f > 0.8 ? 6 : 4, 0.6 + f * 0.5);
        fallSpeed = 0;
        for (let i = s.ti; i < things.length && things[i][1] < s.x + 10; i++) {
          const t = things[i];
          if (t[0] === LEDGE && t[2] + t[4] === s.y && s.x < t[1] + t[3] + 8)
            wobble.set(i, { at: clock, kind: LEDGE });
        }
      } else if (m === 'spring') {
        bunny.kick('spring');
        soaring = true;
        wobble.set(s.hit, { at: clock, kind: PAD });
        burst(o[1] + o[3] / 2, o[2] + 20, 8, k.accent, { p: 4, vy: 3, vx: carry * 0.5 });
        if (s.won) note(s, `Boing! +${s.won}`);
      } else if (m === 'bounce') {
        bunny.kick('jump');
        bunny.kick('joy');
        wobble.set(s.hit, { at: clock, kind: BUG });
        burst(o[1] + o[3] / 2, o[2] + 16, 7, k.hold, {
          p: 4,
          shape: 'star',
          size: 6,
          vx: carry * 0.5,
        });
        note(s, `Boop! +${s.won}`);
      } else if (m === 'bubble') {
        bunny.kick('wow');
        bit(o[1], o[2], { shape: 'ring', size: 44, max: 16, color: k.deep });
        burst(o[1], o[2], 9, k.tint, { p: 4.5, vx: carry * 0.5, size: 4.5 });
      } else if (m === 'star') {
        bunny.kick('joy');
        burst(s.x + 14, mid + 6, 5, k.hold, {
          p: 3.4,
          vx: carry,
          shape: 'star',
          size: 5.5,
          max: 22,
        });
      } else if (m === 'combo') {
        bit(s.x + 10, mid, { shape: 'ring', size: 40, max: 20, vx: carry, color: k.hold });
        if (s.combo > 1) note(s, `+${s.won}`);
      } else if (m === 'close') {
        bunny.kick('wow');
        note(s, 'Close one!');
      } else if (m === 'hurt' || m === 'drop') {
        if (!calm) shake = s.over ? 9 : 6;
        soaring = false;
        bunny.kick('hurt');
        if (m === 'hurt') {
          burst(s.x + 10, mid, 8, k.bad, { p: 5, vx: carry * 0.5, shape: 'chip', size: 6 });
          if (o?.[0] === BUG) wobble.set(s.hit, { at: clock, kind: -1 });
        }
        if (!s.over) {
          bit(s.x, s.y + 70, {
            shape: 'heart',
            size: 11,
            max: 50,
            vx: s.speed,
            vy: 1.6,
            color: k.bad,
            drag: 0.99,
          });
          if (m === 'drop') note(s, 'Whoops!');
        } else {
          tumble = {
            x: s.x,
            y: s.y,
            vx: m === 'hurt' ? -1.2 : 0,
            vy: m === 'hurt' ? 9 : 4,
            turn: 0,
            down: false,
          };
        }
      } else if (m === 'finish') {
        for (let i = 0; i < 3; i++) confetti(s.x + 40 + i * 90, s.y + 200);
      }
    }
    if (s.t % 2 === 0) {
      trail.push({ x: s.x - 10, y: mid });
      if (trail.length > 10) trail.shift();
    }
    if (!calm && s.ground && s.t % 14 === 0)
      bit(s.x - 14, s.y + 4, { vx: -0.4, vy: 0.5, size: 4.5, max: 18, shape: 'puff' });
    if (!calm && soaring && s.vy > 4 && s.t % 3 === 0)
      bit(s.x + rnd(-14, 14), s.y, { vy: -2, vx: carry * 0.5, size: 3, max: 16, color: k.accent });
  }

  function confetti(x: number, y: number) {
    for (const col of [k.hold, k.accent, k.good, k.paper])
      burst(x, y, 7, col, { p: 7, vy: 3, fall: 0.18, shape: 'chip', size: 6, max: 80, drag: 0.96 });
  }

  // Scenery far behind, in quiet greys.

  function cloud(x: number, y: number, s: number) {
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x + 4 * s, y - 12 * s, 12 * s, Math.PI / 2, Math.PI * 1.45);
    c.arc(x + 26 * s, y - 22 * s, 19 * s, Math.PI * 1.05, Math.PI * 1.9);
    c.arc(x + 50 * s, y - 13 * s, 13 * s, Math.PI * 1.3, Math.PI / 2);
    c.closePath();
    paint(c, k.paper, k.rule, 2.5);
  }

  function layer(f: number, gap: number, each: (x: number, i: number) => void) {
    const off = left * f;
    for (let i = Math.floor(off / gap) - 1; i <= (off + W) / gap + 1; i++) each(i * gap - off, i);
  }

  function ridge(
    f: number,
    gap: number,
    tall: number,
    fill: string,
    sharp: boolean,
    floor: number,
  ) {
    const off = left * f;
    const first = Math.floor(off / gap) - 1;
    const lastI = Math.ceil((off + W) / gap) + 1;
    const hAt = (i: number) => tall * (0.55 + hash(i + f * 100) * 0.6);
    c.beginPath();
    c.moveTo(first * gap - off, H + 400);
    c.lineTo(first * gap - off, floor - 10);
    for (let i = first; i < lastI; i++) {
      const x = i * gap - off;
      if (sharp) {
        c.lineTo(x + gap * 0.5, floor - hAt(i));
        c.lineTo(x + gap, floor - 10 - hAt(i + 7) * 0.25);
      } else c.quadraticCurveTo(x + gap / 2, floor - hAt(i) * 1.9, x + gap, floor - 10);
    }
    c.lineTo(lastI * gap - off, H + 400);
    c.closePath();
    paint(c, fill, k.rule, 2.5);
    if (sharp)
      for (let i = first; i < lastI; i++) {
        const x = i * gap - off + gap / 2;
        const y = floor - hAt(i);
        const d = hAt(i) * 0.28;
        const lx = ((gap / 2) * d) / (hAt(i) - 10);
        const rx = ((gap / 2) * d) / (hAt(i) - 10 - hAt(i + 7) * 0.25);
        seg(
          c,
          x,
          y,
          x + rx,
          y + d,
          x + rx * 0.4,
          y + d * 0.75,
          x,
          y + d * 1.05,
          x - lx * 0.45,
          y + d * 0.75,
          x - lx,
          y + d,
        );
        c.closePath();
        paint(c, k.paper, k.rule, 2.5);
      }
  }

  function scenery(land: Land) {
    const floor = Y(0) + 6 - lift * 0.6;
    if (land === 'meadow') {
      ridge(0.12, 300, 120, k.soft, false, floor);
      layer(0.25, 190, (x, i) => {
        if (hash(i) < 0.35) return;
        const tx = x + hash(i + 1) * 80;
        const h = 50 + hash(i + 2) * 40;
        box(c, tx - 5, floor - h, 10, h + 200, 4);
        paint(c, k.paper, k.used, 2.5);
        oval(c, tx, floor - h - 14, 30, 32);
        paint(c, k.paper, k.used, 2.5);
      });
      ridge(0.35, 220, 40, k.paper, false, floor + 4);
    } else if (land === 'woods') {
      const pines = (f: number, gap: number, tall: number, fill: string, line: string) =>
        layer(f, gap, (x, i) => {
          const h = tall * (0.7 + hash(i + f * 10) * 0.5);
          const w = h * 0.3;
          const tx = x + hash(i) * gap * 0.5;
          c.beginPath();
          c.moveTo(tx, floor - h);
          for (let j = 1; j <= 3; j++) {
            c.lineTo(tx + (w * (j + 0.6)) / 3.6, floor - h + (h * j) / 3.4);
            if (j < 3) c.lineTo(tx + (w * j) / 7, floor - h + (h * j) / 3.4);
          }
          c.lineTo(tx + 8, floor - h * 0.12);
          c.lineTo(tx + 8, H + 400);
          c.lineTo(tx - 8, H + 400);
          c.lineTo(tx - 8, floor - h * 0.12);
          for (let j = 3; j >= 1; j--) {
            c.lineTo(tx - (w * (j + 0.6)) / 3.6, floor - h + (h * j) / 3.4);
            if (j > 1) c.lineTo(tx - (w * (j - 1)) / 7, floor - h + (h * (j - 1)) / 3.4);
          }
          c.closePath();
          paint(c, fill, line, 2.5);
        });
      pines(0.12, 130, 200, k.soft, k.rule);
      pines(0.28, 230, 130, k.paper, k.used);
    } else if (land === 'dunes') {
      oval(c, W * 0.74, 120 + lift * 0.2, 38, 38);
      paint(c, k.soft, k.rule, 2.5);
      layer(0.12, 340, (x, i) => {
        const h = 90 + hash(i) * 80;
        const w = 120 + hash(i + 4) * 80;
        seg(
          c,
          x - 40,
          H + 400,
          x - 40,
          floor,
          x,
          floor - h,
          x + w,
          floor - h,
          x + w + 30,
          floor - h * 0.5,
          x + w + 70,
          floor - h * 0.5,
          x + w + 100,
          floor,
          x + w + 100,
          H + 400,
        );
        c.closePath();
        paint(c, k.soft, k.rule, 2.5);
        seg(c, x + 14, floor - h + 22, x + w * 0.6, floor - h + 22);
        paint(c, null, k.rule, 2.5);
      });
      ridge(0.3, 320, 46, k.paper, false, floor + 4);
    } else {
      ridge(0.1, 280, 230, k.soft, true, floor);
      ridge(0.25, 200, 110, k.paper, true, floor + 4);
    }
  }

  function backdrop(s: State, dt: number) {
    c.fillStyle = k.paper;
    c.fillRect(-30, -30, W + 60, H + 60);
    layer(0.06, 260, (x, i) =>
      cloud(
        x + hash(i) * 120,
        70 + hash(i + 50) * Math.max(60, H - base - 260) + lift * 0.2,
        0.8 + hash(i + 9) * 0.6,
      ),
    );
    const land = s.level.lands[zoneOf(s)];
    if (land !== landNow) {
      landWas = landNow;
      landNow = land;
      landMix = 0;
    }
    landMix = Math.min(1, landMix + dt / 50);
    if (landWas && landMix < 1) {
      scenery(landWas);
      c.globalAlpha = landMix;
    }
    scenery(landNow);
    c.globalAlpha = 1;
  }

  // The course itself.

  function landAt(s: State, x: number): Land {
    let z = 0;
    while (z < s.level.lands.length - 1 && x >= zoneStart(z + 1)) z++;
    return s.level.lands[z];
  }

  function tuft(land: Land, x: number, y: number, i: number) {
    const h = hash(i * 3.1);
    if (land === 'meadow' || land === 'woods') {
      if (h < 0.3) {
        c.beginPath();
        c.moveTo(x - 7, y);
        c.quadraticCurveTo(x - 8, y - 8, x - 11, y - 11);
        c.moveTo(x, y);
        c.quadraticCurveTo(x, y - 10, x + 1, y - 15);
        c.moveTo(x + 7, y);
        c.quadraticCurveTo(x + 8, y - 7, x + 11, y - 9);
        paint(c, null, k.faint, 2.5);
      } else if (h < 0.42 && land === 'meadow') {
        seg(c, x, y, x, y - 16);
        paint(c, null, k.faint, 2.5);
        for (let j = 0; j < 5; j++) {
          oval(c, x + Math.cos((j * TAU) / 5) * 5, y - 20 + Math.sin((j * TAU) / 5) * 5, 3.6, 3.6);
          paint(c, k.paper, k.faint, 2);
        }
        oval(c, x, y - 20, 2.6, 2.6);
        paint(c, k.faint, null);
      }
    } else if (land === 'dunes' && h < 0.12) {
      const path = () => {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y - 40);
        c.moveTo(x, y - 16);
        c.lineTo(x - 12, y - 16);
        c.lineTo(x - 12, y - 28);
        c.moveTo(x, y - 22);
        c.lineTo(x + 12, y - 22);
        c.lineTo(x + 12, y - 32);
      };
      path();
      paint(c, null, k.faint, 13);
      paint(c, null, k.soft, 8);
    } else if (land === 'peaks' && h < 0.2) {
      seg(c, x - 10, y, x - 4, y - 16, x + 2, y - 8, x + 6, y - 12, x + 11, y);
      paint(c, k.soft, k.faint, 2.5);
    }
  }

  /**
   * A mass of earth from `a` to `b` whose top is at height `h`. Its sides run
   * down to `la` and `lb`, the heights of the ground beside it.
   */
  function earth(s: State, a: number, b: number, h: number, la = -1e4, lb = -1e4) {
    const x0 = Math.max(X(a), -40);
    const x1 = Math.min(X(b), W + 40);
    if (x1 <= x0) return;
    const y = Y(h);
    const land = landAt(s, (Math.max(a, left) + Math.min(b, left + W)) / 2);
    const bottom = H + 40;
    const r = 12;
    const side = (l: number) => (l < -1000 ? bottom : Y(l) + 2);
    const edge = () => {
      c.beginPath();
      c.moveTo(x0, side(la));
      c.arcTo(x0, y, x0 + r, y, r);
      c.arcTo(x1, y, x1, y + r, r);
      c.lineTo(x1, side(lb));
    };
    box(c, x0, y, x1 - x0, bottom - y, [r, r, 0, 0]);
    paint(c, k.soft, null);
    c.save();
    c.clip();
    // Marks in the soil show the speed.
    for (let i = Math.floor((x0 + left) / 90); i * 90 < x1 + left; i++)
      for (let j = 0; j < 6; j++) {
        const n = i * 7 + j * 131;
        if (hash(n) < 0.5) continue;
        const px = X(i * 90 + hash(n + 1) * 60);
        const py = Y(150 - j * 50 - hash(n + 2) * 24);
        if (py < y + 34) continue;
        if (py > H + 10) break;
        if (land === 'dunes' || land === 'woods') {
          seg(c, px, py, px + 16 + hash(n + 3) * 18, py);
          paint(c, null, k.used, 4);
        } else if (land === 'peaks') {
          seg(c, px, py + 8, px + 8, py, px + 16, py + 8);
          paint(c, null, k.used, 3.5);
        } else {
          oval(c, px, py, 7 + hash(n) * 5, 5);
          paint(c, k.used, null);
        }
      }
    // A cap along the top.
    const u = land === 'peaks' ? 36 : 44;
    c.beginPath();
    c.moveTo(x0 - 60, y - 5);
    c.lineTo(x1 + 60, y - 5);
    const start = Math.floor((x0 + left) / u) * u;
    if (land === 'meadow' || land === 'peaks') {
      const end = Math.ceil((x1 + left) / u) * u;
      c.lineTo(X(end), y + 12);
      for (let q = end; q > start; q -= u) {
        const dip = land === 'peaks' ? 18 + hash(q) * 16 : 22;
        c.quadraticCurveTo(X(q - u / 2), y + dip, X(q - u), y + 12);
      }
    } else {
      c.lineTo(x1 + 60, y + 13);
      c.lineTo(x0 - 60, y + 13);
    }
    c.closePath();
    paint(c, k.paper, k.faint, 2.5);
    c.restore();
    edge();
    paint(c, null, k.ink, 3.5);
  }

  function visible(s: State) {
    const out: number[] = [];
    const t = s.level.things;
    // Things are sorted by where they start; none is longer than this.
    let lo = 0;
    let hi = t.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[m][1] < left - 1600) lo = m + 1;
      else hi = m;
    }
    for (let i = lo; i < t.length && t[i][1] < left + W + 60; i++)
      if (t[i][1] + t[i][3] > left - 60) out.push(i);
    return out;
  }

  const isTerrain = (o: Thing) => o[0] === ROCK && o[3] > 40;

  function ground(s: State, near: number[]) {
    const t = s.level.things;
    let from = left - 100;
    const spans: [number, number][] = [];
    for (const i of near) {
      const o = t[i];
      if (o[0] !== GAP) continue;
      if (o[1] > from) spans.push([from, o[1]]);
      from = Math.max(from, o[1] + o[3]);
    }
    spans.push([from, left + W + 100]);
    const covered = (x: number) =>
      near.some(
        (i) =>
          t[i][0] !== GAP &&
          t[i][0] !== LEDGE &&
          t[i][0] !== BEE &&
          t[i][0] !== BUBBLE &&
          x > t[i][1] - 24 &&
          x < t[i][1] + t[i][3] + 24,
      );
    for (const [a, b] of spans) {
      for (
        let i = Math.ceil(Math.max(a + 20, left - 20) / 54);
        i * 54 < Math.min(b - 20, left + W + 20);
        i++
      )
        if (!covered(i * 54)) tuft(landAt(s, i * 54), X(i * 54), Y(0) + 2, i);
      earth(s, a, b, 0);
    }
    // Lower ground first, so taller steps cover its ends.
    const hills = near.filter((i) => isTerrain(t[i])).sort((m, n) => t[m][4] - t[n][4]);
    const beside = (x: number, h: number) => {
      let g = 0;
      for (const i of near) {
        const o = t[i];
        if (x < o[1] || x > o[1] + o[3]) continue;
        if (o[0] === GAP && g === 0) g = -1e4;
        if (isTerrain(o)) g = Math.max(g, o[4]);
      }
      return Math.min(g, h);
    };
    for (const i of hills) {
      const o = t[i];
      for (let j = Math.ceil((o[1] + 24) / 54); j * 54 < o[1] + o[3] - 24; j++) {
        const x = j * 54;
        if (
          !near.some(
            (q) =>
              q !== i &&
              !isTerrain(t[q]) &&
              t[q][2] === o[4] &&
              x > t[q][1] - 20 &&
              x < t[q][1] + t[q][3] + 20,
          )
        )
          tuft(landAt(s, x), X(x), Y(o[4]) + 2, j);
      }
      earth(s, o[1], o[1] + o[3], o[4], beside(o[1] - 2, o[4]), beside(o[1] + o[3] + 2, o[4]));
    }
  }

  function stone(x: number, y: number, w: number, h: number) {
    // A boulder, or a stack of two.
    const n = h > 56 ? 2 : 1;
    const each = h / n;
    for (let i = 0; i < n; i++) {
      const by = y + h - i * each;
      const inset = i ? 3 : 0;
      c.beginPath();
      c.moveTo(x + inset + 2, by);
      c.bezierCurveTo(x + inset - 3, by - each * 0.6, x + 6, by - each, x + w * 0.45, by - each);
      c.bezierCurveTo(
        x + w - 4,
        by - each,
        x + w - inset + 3,
        by - each * 0.5,
        x + w - inset - 2,
        by,
      );
      c.closePath();
      paint(c, k.used, k.ink, 3.2);
      curve(
        c,
        x + 9 + inset,
        by - each * 0.55,
        x + 11 + inset,
        by - each + 9,
        x + w * 0.45,
        by - each + 8,
      );
      paint(c, null, k.paper, 3.5);
      if (!i) {
        seg(c, x + w - 12, by - 2, x + w - 15, by - 10, x + w - 10, by - 14);
        paint(c, null, k.ink, 2.2);
      }
    }
  }

  function thorns(x: number, y: number, w: number, h: number) {
    const n = Math.max(1, Math.round(w / 24));
    const u = w / n;
    c.beginPath();
    c.moveTo(x + 1, y + h);
    for (let i = 0; i < n; i++) {
      const a = x + i * u;
      c.quadraticCurveTo(a + u * 0.35, y + h * 0.6, a + u / 2, y);
      c.quadraticCurveTo(a + u * 0.65, y + h * 0.6, a + u, y + h);
    }
    c.closePath();
    paint(c, k.bad, k.ink, 3);
    for (let i = 0; i < n; i++) {
      seg(c, x + i * u + u / 2 - 1, y + 10, x + i * u + u / 2 - 3, y + h - 6);
      paint(c, null, k.paper, 2.2);
    }
  }

  function ledge(x: number, y: number, w: number, dip: number) {
    const sag = dip * 7;
    plank(x, y, w, sag);
    paint(c, k.paper, null);
    c.save();
    c.clip();
    c.fillStyle = k.used;
    c.beginPath();
    c.moveTo(x, y + 8);
    c.quadraticCurveTo(x + w / 2, y + 8 + sag * 2, x + w, y + 8);
    c.lineTo(x + w, y + 40);
    c.lineTo(x, y + 40);
    c.fill();
    c.restore();
    plank(x, y, w, sag);
    paint(c, null, k.ink, 3.2);
    const n = Math.max(2, Math.round(w / 60));
    for (let i = 1; i < n; i++) {
      const u = i / n;
      const d = 4 * u * (1 - u) * sag;
      seg(c, x + w * u, y + 2 + d, x + w * u, y + 12 + d);
      paint(c, null, k.ink, 2.2);
    }
  }

  function plank(x: number, y: number, w: number, sag: number) {
    c.beginPath();
    c.moveTo(x + 7, y);
    c.quadraticCurveTo(x + w / 2, y + sag * 2, x + w - 7, y);
    c.arc(x + w - 7, y + 7, 7, -Math.PI / 2, Math.PI / 2);
    c.quadraticCurveTo(x + w / 2, y + 14 + sag * 2, x + 7, y + 14);
    c.arc(x + 7, y + 7, 7, Math.PI / 2, Math.PI * 1.5);
    c.closePath();
  }

  function since(i: number) {
    const w = wobble.get(i);
    return w ? clock - w.at : 1e9;
  }

  function mushroom(i: number, x: number, y: number, w: number, h: number) {
    const t = since(i);
    const q =
      t < 60 ? Math.cos(t / 3) * Math.exp(-t / 14) : calm ? 0 : Math.sin(clock / 20 + i) * 0.06;
    const cx = x + w / 2;
    const by = y + h;
    c.save();
    c.translate(cx, by);
    c.scale(1 + q * 0.18, 1 - q * 0.3 + 0.25);
    box(c, -9, -16, 18, 17, 5);
    paint(c, k.paper, k.ink, 3);
    c.beginPath();
    c.moveTo(-w / 2, -11);
    c.bezierCurveTo(-w / 2, -36, w / 2, -36, w / 2, -11);
    c.quadraticCurveTo(0, -7, -w / 2, -11);
    c.closePath();
    paint(c, k.accent, k.ink, 3);
    // An arrow on the cap says which way it throws.
    seg(c, -7, -16, 0, -23, 7, -16);
    paint(c, null, k.ink, 3.2);
    c.restore();
  }

  function bee(i: number, x: number, y: number, w: number, h: number, s: State) {
    const bob = calm ? 0 : Math.sin(clock / 12 + i) * 3;
    const cx = x + w / 2;
    const cy = y + h / 2 + bob;
    const flap = calm ? 0.5 : Math.abs(Math.sin(clock / 1.6 + i));
    c.save();
    c.translate(cx, cy);
    // Stinger.
    seg(c, 14, -4, 25, 2, 14, 6);
    c.closePath();
    paint(c, k.ink, k.ink, 2.5);
    oval(c, 6, -15 - flap * 3, 7, 6 + flap * 5, 0.4);
    paint(c, k.paper, k.ink, 2.5);
    oval(c, 0, 0, 19, 15);
    paint(c, k.bad, null);
    c.save();
    c.clip();
    c.fillStyle = k.ink;
    c.fillRect(3, -16, 6, 32);
    c.fillRect(13, -16, 8, 32);
    c.restore();
    oval(c, 0, 0, 19, 15);
    paint(c, null, k.ink, 3);
    oval(c, -2, -16 - flap * 3, 7, 6 + flap * 5, -0.2);
    paint(c, k.paper, k.ink, 2.5);
    const look = clamp((Y(s.y + 18) - cy) / 60, -1, 1);
    oval(c, -8, -1, 5.5, 6);
    paint(c, k.paper, k.ink, 2.2);
    oval(c, -10, -1 + look * 2, 2.4, 2.8);
    paint(c, k.ink, null);
    seg(c, -15, -10, -3, -5);
    paint(c, null, k.ink, 3);
    c.restore();
  }

  function bug(i: number, x: number, y: number, w: number, h: number, gone: boolean) {
    const t = since(i);
    const hitBy = wobble.get(i)?.kind;
    if (gone && (t > 40 || hitBy === undefined)) return;
    const cx = x + w / 2;
    const by = y + h;
    c.save();
    c.translate(cx, by);
    if (gone) {
      c.globalAlpha = clamp(1 - (t - 20) / 20, 0, 1);
      if (hitBy === BUG) c.scale(1.35, 0.35);
      else {
        c.translate(t * 3, -t * 6 + t * t * 0.4 - 14);
        c.rotate(t * 0.3);
        c.translate(0, 14);
      }
    }
    const step = calm || gone ? 0 : Math.sin(clock / 5 + i);
    for (const d of [-10, 0, 10]) {
      seg(c, d, -6, d + step * (d ? 3 : -3), -1);
      paint(c, null, k.ink, 4);
    }
    c.translate(0, -Math.abs(step) * 1.5);
    // Feelers.
    curve(c, -12, -18, -16, -30, -22, -30 + step * 2);
    paint(c, null, k.ink, 2.5);
    oval(c, -22, -30 + step * 2, 3, 3);
    paint(c, k.ink, null);
    c.beginPath();
    c.moveTo(-20, -5);
    c.bezierCurveTo(-22, -38, 22, -38, 20, -5);
    c.quadraticCurveTo(0, -2, -20, -5);
    c.closePath();
    paint(c, k.bad, k.ink, 3);
    curve(c, 2, -29, -2, -16, 2, -4);
    paint(c, null, k.ink, 2.5);
    for (const [a, b] of [
      [10, -18],
      [11, -10],
    ]) {
      oval(c, a, b, 3, 3);
      paint(c, k.ink, null);
    }
    if (gone) {
      seg(c, -13, -17, -7, -11);
      c.moveTo(-13, -11);
      c.lineTo(-7, -17);
      paint(c, null, k.ink, 2.4);
    } else {
      oval(c, -10, -14, 5.5, 6);
      paint(c, k.paper, k.ink, 2.2);
      oval(c, -12, -13, 2.4, 3);
      paint(c, k.ink, null);
    }
    c.restore();
  }

  function bubble(i: number, x: number, y: number) {
    const w = calm ? 0 : Math.sin(clock / 10 + i);
    oval(c, x, y, 22 + w * 1.2, 22 - w * 1.2);
    paint(c, k.tint, k.ink, 3);
    c.beginPath();
    c.arc(x, y, 15, Math.PI * 1.1, Math.PI * 1.4);
    paint(c, null, k.paper, 4);
    seg(c, x - 7, y + 5, x, y - 3, x + 7, y + 5);
    paint(c, null, k.deep, 3.5);
  }

  function thing(s: State, i: number) {
    const o = s.level.things[i];
    const [kind, ox, oy, w, h] = o;
    const x = X(ox);
    const y = Y(oy + h);
    const gone = s.used.includes(i) || (i < s.ti && wobble.has(i));
    if (kind === ROCK && !isTerrain(o)) stone(x, y, w, h);
    else if (kind === THORN) thorns(x, y, w, h);
    else if (kind === LEDGE) {
      const t = since(i);
      ledge(x, y, w, t < 40 ? Math.sin(t / 4) * Math.exp(-t / 10) : 0);
    } else if (kind === PAD) mushroom(i, x, y, w, h);
    else if (kind === BEE) bee(i, x, y, w, h, s);
    else if (kind === BUG) bug(i, x, y, w, h, gone);
    else if (kind === BUBBLE && !gone) bubble(i, x, Y(oy));
  }

  function finishLine() {
    const gx = X(COURSE + 10);
    if (gx > W + 20) return;
    const y = Y(0);
    const tall = 150;
    for (const d of [0, 150]) {
      box(c, gx + d - 5, y - tall, 10, tall, 4);
      paint(c, k.paper, k.ink, 3);
    }
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 2; j++) {
        c.fillStyle = (i + j) % 2 ? k.ink : k.paper;
        c.fillRect(gx + i * 15, y - tall + 8 + j * 15, 15, 15);
      }
    box(c, gx, y - tall + 8, 150, 30, 2);
    paint(c, null, k.ink, 3);
  }

  function poseOf(s: State, py: number): Pose {
    const p: Pose = { mood: 'run', vy: s.vy, stride, lookX: 0.8, lookY: 0, wary: false };
    if (s.t === 0) {
      p.mood = 'idle';
      return p;
    }
    let mood: Mood = 'run';
    if (!s.ground) {
      if (s.gliding) mood = 'glide';
      else if (s.y < -8 && s.vy < 0) mood = 'panic';
      else if (soaring && s.vy > -2) mood = 'soar';
      else mood = s.vy > 0 ? 'rise' : 'fall';
      p.lookY = clamp(-s.vy / 12, -1, 1);
    }
    p.mood = mood;
    const t = s.level.things;
    for (let i = s.ti; i < t.length; i++) {
      const o = t[i];
      const d = o[1] - s.x;
      if (d > 220) break;
      if (d < 0 || o[0] === LEDGE || o[0] === PAD || o[0] === BUBBLE || isTerrain(o)) continue;
      if (s.used.includes(i)) continue;
      p.lookY = clamp((py - (o[2] + (o[0] === GAP ? -40 : o[4]))) / 80, -1, 1);
      p.wary = s.ground && d < 150;
      break;
    }
    return p;
  }

  function hero(s: State, px: number, py: number, dt: number) {
    const p = poseOf(s, py);
    let x = px;
    let y = py;
    let turn = 0;
    if (s.over === 'finish') {
      p.mood = 'cheer';
      p.wary = false;
      p.lookX = 0;
      p.lookY = 0;
      const floor = Math.max(0, floorAt(s.level.things, s.ti, s.x, s.y + 1));
      const hopT = after % 34;
      const going = !calm && after < 170;
      endX.to(70, dt);
      x += endX.x;
      const drop = Math.max(floor, s.y - after * after * 0.4);
      y = drop + (going && drop === floor ? Math.sin((hopT / 34) * Math.PI) * 40 : 0);
    } else if (s.over) {
      p.wary = false;
      if (s.over === 'crash') {
        if (!tumble.down && dt > 0) {
          tumble.vy -= 0.6 * dt;
          tumble.x += tumble.vx * dt;
          tumble.y += tumble.vy * dt;
          tumble.turn -= 0.16 * dt;
          const f = floorAt(
            s.level.things,
            Math.max(0, s.ti - 5),
            tumble.x,
            Math.max(tumble.y, 0) + 20,
          );
          const floor = f < -1000 ? -2000 : f;
          if (tumble.vy < 0 && tumble.y <= floor) {
            tumble.y = floor;
            tumble.down = true;
            tumble.turn = 0;
            bunny.kick('land', 1.2);
          }
        }
        x = tumble.x;
        y = tumble.y;
        turn = tumble.turn;
        p.mood = tumble.down ? 'dizzy' : 'hurt';
      } else {
        p.mood = 'panic';
        y = s.y + (after < 20 ? Math.sin((after / 20) * Math.PI) * 30 : -(after - 20) * 9);
      }
    }
    bunny.update(p, dt);

    // A flat shadow shows where the bunny will come down.
    if (!s.over || s.over === 'finish') {
      const f = floorAt(s.level.things, s.ti, x, y + 1);
      if (f > -1000) {
        const hgt = clamp((y - f) / 250, 0, 1);
        oval(c, X(x), Y(f) + 1, 18 * (1 - hgt * 0.5), 3.5);
        c.globalAlpha = 0.22 * (1 - hgt * 0.6);
        paint(c, k.ink, null);
        c.globalAlpha = 1;
      }
    }
    if (s.safe > 0 && !s.over && s.safe < 70 && Math.floor(s.safe / 5) % 2) c.globalAlpha = 0.45;
    if (turn) {
      c.save();
      c.translate(X(x), Y(y) - 22);
      c.rotate(turn);
      bunny.draw(c, k, 0, 22, p, HERO);
      c.restore();
    } else bunny.draw(c, k, X(x), Y(y), p, HERO);
    c.globalAlpha = 1;
  }

  function effects(s: State, dt: number) {
    for (const b of bits) b.life -= dt;
    bits = bits.filter((b) => b.life > 0);
    for (const b of bits) {
      const dr = b.drag ** dt;
      b.vx *= dr;
      b.vy = b.vy * dr - b.fall * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const u = b.life / b.max;
      const x = X(b.x);
      const y = Y(b.y);
      if (b.shape === 'ring') {
        c.globalAlpha = u;
        oval(
          c,
          x,
          y,
          b.size * (1.1 - u * 0.7),
          b.size * (b.color === k.paper ? 0.3 : 1) * (1.1 - u * 0.7),
        );
        paint(c, null, b.color === k.paper ? k.ink : b.color, 3.5 * u + 1);
      } else if (b.shape === 'puff') {
        oval(c, x, y, b.size * (0.4 + u * 0.6), b.size * (0.4 + u * 0.6));
        paint(c, k.paper, k.faint, 2);
      } else if (b.shape === 'star') {
        starPath(c, x, y, b.size * (0.4 + u * 0.8), u * 3);
        paint(c, b.color, k.ink, 1.8);
      } else if (b.shape === 'chip') {
        c.save();
        c.translate(x, y);
        c.rotate(b.life / 6 + b.size);
        c.globalAlpha = Math.min(1, u * 3);
        box(c, -b.size / 2, -b.size / 2, b.size * 1.3, b.size * 0.8, 1.5);
        paint(c, b.color, k.ink, 1.6);
        c.restore();
      } else if (b.shape === 'heart') {
        c.globalAlpha = Math.min(1, u * 2.5);
        heartPath(c, x, y, b.size);
        paint(c, b.color, k.ink, 2.5);
        seg(c, x, y - 5, x - 3, y, x + 2, y + 3, x, y + 9);
        paint(c, null, k.ink, 2);
      } else {
        oval(c, x, y, b.size * u + 0.5, b.size * u + 0.5);
        paint(c, b.color, k.ink, 1.8);
      }
      c.globalAlpha = 1;
    }
    c.textAlign = 'center';
    for (const n of notes) n.life -= dt;
    notes = notes.filter((n) => n.life > 0);
    for (const n of notes) {
      n.x += (s.over ? 0 : s.speed) * dt;
      n.y += (Math.max(n.y, s.y + 88) - n.y) * 0.2 * dt + 0.4 * dt;
      const age = 60 - n.life;
      const pop = calm ? 1 : age < 8 ? 0.6 + (age / 8) * 0.55 : Math.max(1, 1.15 - (age - 8) / 40);
      c.globalAlpha = Math.min(1, n.life / 15);
      c.font = `800 21px ${k.font}`;
      const half = c.measureText(n.text).width / 2 + 10;
      c.save();
      c.translate(clamp(X(n.x), half, W - half), Math.max(40, Y(n.y)));
      c.scale(pop, pop);
      c.lineWidth = 6;
      c.strokeStyle = k.paper;
      c.strokeText(n.text, 0, 0);
      c.fillStyle = k.ink;
      c.fillText(n.text, 0, 0);
      c.restore();
    }
    c.globalAlpha = 1;
  }

  function draw(s: State, alpha = 1, moving = false) {
    const now = performance.now();
    const dt = !moving ? 0 : last ? Math.min(3, (now - last) / 16.67) : 1;
    last = moving ? now : 0;
    clock += dt;
    if (s.over) {
      const before = after;
      after += dt;
      if (
        s.over === 'finish' &&
        !calm &&
        before < 100 &&
        Math.floor(before / 30) !== Math.floor(after / 30)
      )
        confetti(s.x + rnd(0, 300), 260);
    }
    const a = moving && !s.over ? alpha : 1;
    const px = prev.x + (s.x - prev.x) * a;
    const py = prev.y + (s.y - prev.y) * a;
    left = px - W * (W < 600 ? 0.17 : 0.22);
    const want = Math.max(0, py - (H - base - 150));
    lift = moving ? lift + (want - lift) * Math.min(1, 0.12 * dt) : want;

    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (shake > 0.3) {
      c.translate(Math.sin(clock * 2.1) * shake, Math.cos(clock * 2.7) * shake);
      shake *= Math.max(0, 1 - 0.15 * dt);
    }
    backdrop(s, dt);
    finishLine();

    const near = visible(s);
    const t = s.level.things;
    ground(s, near);
    for (const i of near) if (t[i][0] !== BEE) thing(s, i);

    const stars = s.level.stars;
    for (let i = s.si; i < stars.length; i++) {
      const [sx, sy] = stars[i];
      if (sx > left + W + 20) break;
      if (s.got.includes(i)) continue;
      const ph = clock / 16 - sx / 60;
      const bob = calm ? 0 : Math.sin(ph) * 3;
      starPath(c, X(sx), Y(sy) + bob, 12.5, calm ? 0 : Math.sin(ph * 0.7) * 0.2, 0.55);
      paint(c, k.hold, k.ink, 2.8);
    }

    if ((s.combo > 2 || s.gliding) && !s.over && !calm && trail.length > 2) {
      c.beginPath();
      trail.forEach((q, i) => {
        if (i) c.lineTo(X(q.x), Y(q.y));
        else c.moveTo(X(q.x), Y(q.y));
      });
      c.setLineDash([2, 12]);
      paint(c, null, s.gliding ? k.accent : k.hold, 6);
      c.setLineDash([]);
    }
    hero(s, px, py, dt);
    for (const i of near) if (t[i][0] === BEE) thing(s, i);
    effects(s, dt);
  }

  return {
    resize,
    /** Reads the colors again after the player changes contrast. */
    recolor() {
      Object.assign(k, inkOf(read(canvas, TOKENS)));
    },
    stepped,
    draw,
    /** Starts from `s`, at rest when that run is already over. */
    rest(s: State) {
      prev = seen = { x: s.x, y: s.y };
      landNow = s.level.lands[zoneOf(s)];
      trail = [];
      if (s.over) {
        after = 400;
        endX.x = 70;
        const f = floorAt(s.level.things, s.ti, s.x - 36, s.y + 20);
        tumble = { x: s.x - 36, y: Math.max(0, f), vx: 0, vy: 0, turn: 0, down: true };
      }
      const p = poseOf(s, s.y);
      for (let i = 0; i < 30; i++) bunny.update(p, 1);
    },
  };
}

export type Scene = ReturnType<typeof createScene>;
