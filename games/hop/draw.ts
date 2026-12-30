// Draws Hop on a canvas. Nothing here affects the simulation.
import { CLOSE, COURSE, SIZE, type State, type Thing } from './course';

interface Ink {
  ink: string;
  paper: string;
  rule: string;
  used: string;
  faint: string;
  soft: string;
  hold: string;
  good: string;
  bad: string;
  hero: string;
  crate: string;
  ledge: string;
  flyer: string;
  font: string;
}

function readInk(): Ink {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(`--z-${n}`).trim();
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
    hero: v('seat-0'),
    crate: v('seat-1'),
    ledge: v('seat-2'),
    flyer: v('seat-3'),
    font: v('display'),
  };
}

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
}
interface Note {
  x: number;
  y: number;
  text: string;
  life: number;
  big: boolean;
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

const GROUND = 64;

export function createScene(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!;
  const k = readInk();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scale = 1;
  let W = 640;
  let H = 400;
  let bits: Bit[] = [];
  let notes: Note[] = [];
  let prev = { x: 0, y: 0 };
  let squash = 0;
  let shake = 0;
  let lift = 0;
  let clock = 0;
  let last = 0;
  let after = 0;
  let trail: { x: number; y: number }[] = [];
  let ring = 0;
  let ringAt = { x: 0, y: 0 };
  let left = 0;

  const X = (x: number) => x - left;
  const Y = (y: number) => H - GROUND - y + lift;

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // Narrow screens show a little less course, so the runner stays readable.
    W = w < 460 ? 520 : 640;
    scale = canvas.width / W;
    H = canvas.height / scale;
  }

  function burst(
    x: number,
    y: number,
    n: number,
    color: string,
    o: Partial<Bit> & { p?: number } = {},
  ) {
    if (calm) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2);
      const p = (o.p ?? 3) * rnd(0.4, 1.2);
      const max = rnd(18, 34);
      bits.push({
        x,
        y,
        vx: Math.cos(a) * p + (o.vx ?? 0),
        vy: Math.sin(a) * p + (o.vy ?? 0),
        life: max,
        max,
        size: (o.size ?? 4) * rnd(0.7, 1.3),
        color,
        fall: o.fall ?? 0.15,
      });
    }
  }

  function note(s: State, text: string, big = false) {
    notes = notes.filter((n) => n.big && !big);
    const lift0 = notes.length ? 26 : 0;
    notes.push({ x: s.x + 10, y: s.y + SIZE + 22 + lift0, text, life: 50, big });
  }

  let seen = { x: 0, y: 0 };

  function stepped(s: State) {
    prev = seen;
    seen = { x: s.x, y: s.y };
    const mid = s.y + SIZE / 2;
    for (const m of s.now) {
      if (m === 'jump') {
        squash = -1;
        burst(s.x, s.y + 2, 5, k.paper, { p: 2, vy: 1, vx: s.speed * 0.5, fall: 0.05, size: 4 });
      } else if (m === 'hop') {
        squash = -1;
        ring = 1;
        ringAt = { x: s.x, y: s.y };
      } else if (m === 'land') {
        squash = 1;
        burst(s.x, s.y + 2, 6, k.paper, { p: 2.5, vy: 1, vx: s.speed * 0.6, fall: 0.05 });
      } else if (m === 'star') {
        burst(s.x + 8, mid, 7, k.hold, { p: 3.5, vx: s.speed * 0.7, size: 4.5 });
        if (!s.now.includes('combo')) note(s, `+${s.won}`);
      } else if (m === 'combo') {
        note(s, s.combo > 1 ? `Combo ×${s.combo}  +${s.won}` : `+${s.won}`, true);
      } else if (m === 'close') {
        note(s, `Close! +${CLOSE}`, true);
      } else if (m === 'crash') {
        if (!calm) shake = 10;
        burst(s.x, mid, 16, k.hero, { p: 6, vy: 3, fall: 0.3, size: 6 });
        burst(s.x, mid, 8, k.bad, { p: 5, vy: 3, fall: 0.3, size: 5 });
      } else if (m === 'finish') {
        for (const col of [k.hold, k.hero, k.good, k.bad, k.flyer])
          burst(s.x + 60, s.y + 120, 10, col, { p: 8, vy: 4, fall: 0.2, size: 6 });
      }
    }
    if (s.t % 3 === 0) {
      trail.push({ x: s.x, y: mid });
      if (trail.length > 7) trail.shift();
    }
    if (s.ground && s.t % 9 === 0 && !calm)
      bits.push({
        x: s.x - 12,
        y: s.y + 3,
        vx: -0.5,
        vy: 0.6,
        life: 16,
        max: 16,
        size: 3,
        color: k.paper,
        fall: 0,
      });
  }

  function box(x: number, y: number, w: number, h: number, r: number, fill: string, line = 3) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (line) {
      c.lineWidth = line;
      c.strokeStyle = k.ink;
      c.stroke();
    }
  }

  function star(x: number, y: number, r: number, turn: number) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = turn + (i * Math.PI) / 5 - Math.PI / 2;
      const d = i % 2 ? r * 0.5 : r;
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    c.closePath();
    c.fillStyle = k.hold;
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = k.ink;
    c.stroke();
  }

  function cloud(x: number, y: number, s: number) {
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y - 11 * s, 11 * s, Math.PI / 2, Math.PI * 1.5);
    c.arc(x + 18 * s, y - 22 * s, 18 * s, Math.PI, 0);
    c.arc(x + 36 * s, y - 11 * s, 11 * s, Math.PI * 1.5, Math.PI / 2);
    c.closePath();
    c.fillStyle = k.paper;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = k.rule;
    c.stroke();
  }

  function backdrop() {
    c.fillStyle = k.paper;
    c.fillRect(-20, -20, W + 40, H + 40);
    // Clouds.
    const far = left * 0.08;
    for (let i = Math.floor(far / 220) - 1; i < (far + W) / 220 + 1; i++)
      cloud(
        i * 220 - far + hash(i) * 100,
        110 + hash(i + 50) * 80 + lift * 0.3,
        0.9 + hash(i + 9) * 0.6,
      );
    // Hills in two layers.
    const hills = (f: number, gap: number, tall: number, fill: string) => {
      const off = left * f;
      const base = Y(0) + 4;
      c.beginPath();
      c.moveTo(-10, H + 20);
      const first = Math.floor(off / gap) - 1;
      for (let i = first; i < (off + W) / gap + 2; i++) {
        const x = i * gap - off;
        const h = tall * (0.5 + hash(i + f * 100) * 0.7);
        c.lineTo(x, base - 20);
        c.quadraticCurveTo(x + gap / 2, base - h * 1.8, x + gap, base - 20);
      }
      c.lineTo(W + gap * 2, H + 20);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = k.rule;
      c.stroke();
    };
    hills(0.15, 260, 110, k.soft);
    hills(0.3, 170, 55, k.paper);
  }

  function ground(s: State) {
    const top = Y(0);
    const gaps = s.things.filter((o) => o.kind === 'gap').sort((a, b) => a.x - b.x);
    let from = left - 40;
    const spans: [number, number][] = [];
    for (const g of gaps) {
      spans.push([from, g.x]);
      from = g.x + g.w;
    }
    spans.push([from, left + W + 40]);
    for (const g of gaps) {
      c.fillStyle = k.ink;
      c.fillRect(X(g.x), top, g.w, H);
    }
    for (const [a, b] of spans) {
      if (b <= a) continue;
      const x = X(a);
      const w = b - a;
      box(x, top, w, H, 6, k.used);
      // Specks that show the speed.
      c.fillStyle = k.faint;
      for (let i = Math.ceil(a / 46); i * 46 < b - 16; i++) {
        const sx = X(i * 46 + hash(i) * 14);
        if (sx < x + 8) continue;
        c.beginPath();
        c.roundRect(sx, top + 18 + hash(i + 3) * 34, 10 + hash(i + 1) * 10, 5, 3);
        c.fill();
      }
      c.fillStyle = k.ink;
      c.fillRect(x, top - 1, w, 6);
    }
    // Distance posts.
    for (let m = Math.max(1, Math.floor(left / 4000)); m * 4000 < left + W + 40; m++) {
      const x = X(m * 4000);
      if (gaps.some((g) => m * 4000 > g.x - 20 && m * 4000 < g.x + g.w + 20)) continue;
      c.font = `800 15px ${k.font}`;
      c.textAlign = 'center';
      c.fillStyle = k.ink;
      c.fillText(`${m * 100}m`, x, top + 36);
    }
  }

  function finish() {
    const x = X(COURSE + 20);
    if (x > W + 20) return;
    const top = Y(0);
    box(x - 3, top - 170, 6, 170, 3, k.ink, 0);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (i + j) % 2 ? k.ink : k.paper;
        c.fillRect(x + 3 + i * 12, top - 170 + j * 12, 12, 12);
      }
    c.lineWidth = 3;
    c.strokeStyle = k.ink;
    c.strokeRect(x + 3, top - 170, 72, 48);
  }

  function thing(o: Thing) {
    const x = X(o.x);
    const y = Y(o.y + o.h);
    if (x > W + 10 || x + o.w < -10) return;
    if (o.kind === 'block') {
      const n = o.h > 60 ? 2 : 1;
      const h = o.h / n;
      for (let i = 0; i < n; i++) {
        const by = y + i * h;
        box(x, by, o.w, h, 6, k.crate);
        c.beginPath();
        c.roundRect(x + 8, by + 8, o.w - 16, h - 16, 3);
        c.moveTo(x + 10, by + h - 10);
        c.lineTo(x + o.w - 10, by + 10);
        c.lineWidth = 2.5;
        c.stroke();
      }
    } else if (o.kind === 'spikes') {
      const n = Math.max(1, Math.round(o.w / 24));
      const w = o.w / n;
      c.beginPath();
      c.moveTo(x, y + o.h);
      for (let i = 0; i < n; i++) {
        c.lineTo(x + w * (i + 0.5), y);
        c.lineTo(x + w * (i + 1), y + o.h);
      }
      c.closePath();
      c.fillStyle = k.bad;
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = k.ink;
      c.stroke();
    } else if (o.kind === 'ledge') {
      box(x, y + 5, o.w, o.h, 8, k.ink, 0);
      box(x, y, o.w, o.h, 8, k.ledge);
    } else if (o.kind === 'flyer') {
      const cx = x + o.w / 2;
      const cy = y + o.h / 2 + (calm ? 0 : Math.sin(clock / 12 + o.id) * 2);
      const flap = calm ? 0 : Math.sin(clock / 4 + o.id) * 7;
      c.lineWidth = 3;
      c.strokeStyle = k.ink;
      c.fillStyle = k.paper;
      c.beginPath();
      c.moveTo(cx + 2, cy - 6);
      c.quadraticCurveTo(cx + 14, cy - 30 + flap, cx + 26, cy - 18 + flap);
      c.quadraticCurveTo(cx + 20, cy - 4, cx + 8, cy);
      c.fill();
      c.stroke();
      box(cx - 20, cy - 13, 40, 26, 13, k.flyer);
      c.fillStyle = k.hold;
      c.beginPath();
      c.moveTo(cx - 19, cy - 3);
      c.lineTo(cx - 29, cy + 2);
      c.lineTo(cx - 19, cy + 6);
      c.closePath();
      c.fill();
      c.lineWidth = 2.5;
      c.stroke();
      c.fillStyle = k.ink;
      c.beginPath();
      c.arc(cx - 9, cy - 1, 3, 0, 7);
      c.fill();
      c.beginPath();
      c.moveTo(cx - 14, cy - 9);
      c.lineTo(cx - 5, cy - 5);
      c.stroke();
    }
  }

  function hero(s: State, px: number, py: number) {
    const crashed = s.over === 'crash' || s.over === 'fall';
    let x = X(px);
    let y = Y(py);
    let turn = 0;
    if (crashed) {
      const t = after;
      if (s.over === 'crash') {
        // Knocked back, then left lying on the ground.
        const up = py + 7 * t - 0.3 * t * t;
        const landed = up <= 0 && t > 5;
        const at = landed ? (7 + Math.sqrt(49 + 1.2 * py)) / 0.6 : t;
        x -= at * 1.6;
        y = Y(landed ? 0 : up);
        turn = -at * 0.14;
      } else y += t * 8;
    } else if (s.over === 'finish') {
      y -= Math.abs(Math.sin(after / 9)) * (after < 80 ? 26 : 0);
    } else if (!s.ground) turn = Math.max(-0.25, Math.min(0.25, -s.vy * 0.018));
    else if (s.t > 0) y -= Math.abs(Math.sin(s.x / 16)) * 2.5;

    const sx = 1 + squash * 0.2;
    const sy = 1 - squash * 0.2;
    c.save();
    c.translate(x, y - SIZE / 2);
    c.rotate(turn);
    c.scale(sx, sy);
    const r = SIZE / 2 + 1;
    // Feet.
    if (!crashed) {
      const stride = s.ground && s.t > 0 && !s.over ? Math.sin(s.x / 8) * 5 : 3;
      c.fillStyle = k.ink;
      for (const d of [stride, -stride]) {
        c.beginPath();
        c.ellipse(d + (d === stride ? 6 : -6), r + 1, 6, 4, 0, 0, 7);
        c.fill();
      }
    }
    box(-r, -r, r * 2, r * 2, 9, crashed ? k.bad : s.over === 'finish' ? k.good : k.hero);
    c.strokeStyle = k.ink;
    c.fillStyle = k.ink;
    c.lineWidth = 2.5;
    if (crashed) {
      for (const e of [-3, 8]) {
        c.beginPath();
        c.moveTo(e - 3, -6);
        c.lineTo(e + 3, 0);
        c.moveTo(e + 3, -6);
        c.lineTo(e - 3, 0);
        c.stroke();
      }
    } else {
      for (const e of [0, 9]) {
        c.beginPath();
        c.ellipse(e, -3, 2.6, 4, 0, 0, 7);
        c.fill();
      }
      c.beginPath();
      if (!s.ground && s.vy > 0) {
        c.arc(5, 6, 2.6, 0, 7);
        c.fill();
      } else {
        c.arc(4.5, 3, 4.5, 0.3, Math.PI - 0.3);
        c.stroke();
      }
    }
    c.restore();
  }

  function draw(s: State, alpha = 1, moving = false) {
    const now = performance.now();
    const dt = !moving ? 0 : last ? Math.min(3, (now - last) / 16.67) : 1;
    last = moving ? now : 0;
    clock += dt;
    if (s.over) after += dt;
    const a = moving && !s.over ? alpha : 1;
    const px = prev.x + (s.x - prev.x) * a;
    const py = prev.y + (s.y - prev.y) * a;
    left = px - W * 0.2;
    const want = Math.max(0, py - (H - GROUND - 130));
    lift += (want - lift) * Math.min(1, 0.15 * dt);

    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (shake > 0.3) {
      c.translate(rnd(-shake, shake), rnd(-shake, shake));
      shake *= Math.max(0, 1 - 0.14 * dt);
    }
    backdrop();
    finish();
    for (const o of s.things) thing(o);
    for (const st of s.stars) {
      const x = X(st.x);
      if (x > W + 20) continue;
      const bob = calm ? 0 : Math.sin(clock / 14 + st.id) * 2.5;
      star(x, Y(st.y) + bob, 11, calm ? 0 : Math.sin(clock / 20 + st.id) * 0.25);
    }
    if (s.combo > 1 && !s.over && !calm)
      trail.forEach((t, i) => {
        c.globalAlpha = (i / trail.length) * 0.5;
        c.fillStyle = k.hold;
        c.beginPath();
        c.arc(X(t.x), Y(t.y), 4 + i * 1.3, 0, 7);
        c.fill();
      });
    c.globalAlpha = 1;
    if (ring > 0.05) {
      c.globalAlpha = ring;
      c.beginPath();
      c.ellipse(X(ringAt.x), Y(ringAt.y), 10 + (1 - ring) * 22, 4 + (1 - ring) * 6, 0, 0, 7);
      c.lineWidth = 3;
      c.strokeStyle = k.ink;
      c.stroke();
      c.globalAlpha = 1;
      ring -= 0.07 * dt;
    }
    ground(s);
    hero(s, px, py);
    squash *= 1 - 0.2 * dt;

    for (const o of bits) o.life -= dt;
    bits = bits.filter((o) => o.life > 0 && (o.y > 0 || s.over === 'fall'));
    for (const b of bits) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy -= b.fall * dt;
      const r = b.size * (b.life / b.max) + 0.5;
      c.beginPath();
      c.arc(X(b.x), Y(b.y), r, 0, 7);
      c.fillStyle = b.color;
      c.fill();
      c.lineWidth = 1.8;
      c.strokeStyle = k.ink;
      c.stroke();
    }
    for (const o of notes) o.life -= dt;
    notes = notes.filter((o) => o.life > 0);
    c.textAlign = 'center';
    for (const n of notes) {
      n.x += s.speed * 0.9 * dt;
      n.y += 0.7 * dt;
      c.globalAlpha = Math.min(1, n.life / 15);
      c.font = `800 ${n.big ? 22 : 17}px ${k.font}`;
      const x = Math.max(70, X(n.x));
      const y = Math.max(70, Y(n.y));
      c.lineWidth = 5;
      c.strokeStyle = k.paper;
      c.strokeText(n.text, x, y);
      c.fillStyle = k.ink;
      c.fillText(n.text, x, y);
    }
    c.globalAlpha = 1;
  }

  return {
    resize,
    stepped,
    draw,
    /** Starts from `s`, at rest when that run is already over. */
    rest(s: State) {
      prev = seen = { x: s.x, y: s.y };
      if (s.over) after = 200;
      trail = [];
    },
  };
}

export type Scene = ReturnType<typeof createScene>;
