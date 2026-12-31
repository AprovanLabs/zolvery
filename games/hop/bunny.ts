// The bunny: a small rig of springs that reacts to how the run is going.
import {
  clamp,
  curve,
  type Ink,
  limb,
  oval,
  type Pen,
  paint,
  Spring,
  seg,
  starPath,
  TAU,
} from './art';

export type Mood =
  'idle' | 'run' | 'rise' | 'fall' | 'glide' | 'soar' | 'hurt' | 'panic' | 'dizzy' | 'cheer';

export interface Pose {
  mood: Mood;
  /** Upward speed. */
  vy: number;
  /** Phase of the stride. */
  stride: number;
  /** Where the eyes look, each from -1 to 1, with y downward. */
  lookX: number;
  lookY: number;
  wary: boolean;
}

export function createBunny(calm: boolean) {
  const squash = new Spring(0, 0.22, 0.78);
  const lean = new Spring(0, 0.15, 0.8);
  // Each ear has an angle at its root and a bend toward its tip.
  const ears = [0, 1].map(() => ({ a: new Spring(-0.2, 0.12, 0.84), b: new Spring(0, 0.1, 0.86) }));
  const spread = new Spring(0, 0.2, 0.75);
  const arms = new Spring(0, 0.18, 0.8);
  const lookX = new Spring(0.6, 0.2, 0.7);
  const lookY = new Spring(0, 0.2, 0.7);
  let flip = 0;
  let joy = 0;
  let ouch = 0;
  let wow = 0;
  let clock = 0;
  let twitch = 0;

  function kick(what: 'jump' | 'hop' | 'land' | 'spring' | 'joy' | 'hurt' | 'wow', force = 1) {
    if (what === 'jump') {
      squash.x = -0.9;
      squash.v = 0;
      for (const e of ears) e.a.v -= 0.25;
    } else if (what === 'hop') {
      squash.x = -0.6;
      if (!calm) flip = 1;
    } else if (what === 'land') {
      squash.x = 0.5 + 0.6 * force;
      squash.v = 0;
      for (const e of ears) e.a.v += 0.3 * force;
    } else if (what === 'spring') {
      squash.x = -1.3;
      wow = 40;
      flip = 0;
    } else if (what === 'joy') joy = 26;
    else if (what === 'wow') wow = 24;
    else {
      ouch = 40;
      flip = 0;
      lean.x = -0.3;
      squash.x = 0.8;
    }
  }

  function update(p: Pose, dt: number) {
    clock += dt;
    flip = Math.max(0, flip - dt / 24);
    joy = Math.max(0, joy - dt);
    ouch = Math.max(0, ouch - dt);
    wow = Math.max(0, wow - dt);
    twitch = Math.max(0, twitch - dt);
    if (p.mood === 'idle' && Math.floor(clock) % 170 === 100) twitch = 16;

    const m = p.mood;
    const air = m === 'rise' || m === 'fall' || m === 'soar' || m === 'panic';
    squash.to(air ? clamp(-Math.abs(p.vy) / 30, -0.5, 0) : m === 'dizzy' ? 0.5 : 0, dt);
    lean.to(
      m === 'run'
        ? 0.14
        : m === 'glide'
          ? 0.22
          : air
            ? clamp(-p.vy * 0.018, -0.22, 0.25)
            : m === 'dizzy'
              ? Math.sin(clock / 12) * 0.1
              : 0,
      dt,
    );
    spread.to(m === 'glide' ? 1 : 0, dt);
    arms.to(
      m === 'cheer' || m === 'soar' || m === 'panic' ? 1 : m === 'glide' ? 0.7 : air ? 0.45 : 0,
      dt,
    );

    let lx = p.lookX;
    let ly = p.lookY;
    if (m === 'idle') {
      const beat = Math.floor(clock / 110) % 4;
      lx = [0.7, 0.1, 0.8, -0.5][beat];
      ly = [0, 0.1, -0.6, 0][beat];
    }
    lookX.to(lx, dt);
    lookY.to(ly, dt);

    ears.forEach((e, i) => {
      // Negative angles lean back.
      let a = -0.15 - i * 0.35;
      let b = -0.1;
      if (m === 'idle') {
        a += Math.sin(clock / 40 + i) * 0.06;
        if (i === 0 && twitch > 0) a += Math.sin(twitch) * 0.25;
      } else if (m === 'run') {
        a = -0.75 - i * 0.3 + Math.sin(p.stride + i) * 0.12;
        b = -0.5 + Math.sin(p.stride + i - 1) * 0.3;
      } else if (air) {
        const up = clamp(p.vy / 12, -1, 1);
        a = -0.6 - up * 0.75 - i * 0.3;
        b = -up * 0.7;
        if (m === 'panic') a = -0.1 - i * 0.3 + Math.sin(clock / 2 + i * 2) * 0.2;
      } else if (m === 'dizzy' || m === 'hurt') {
        a = i ? -1.5 : 1.3;
        b = i ? -0.8 : 0.9;
      } else if (m === 'cheer') {
        a = (i ? -0.5 : 0.3) + Math.sin(clock / 5 + i * 3) * 0.2;
        b = Math.sin(clock / 5 + i * 3 - 1) * 0.4;
      }
      if (joy > 0 && m === 'run') a += 0.4;
      e.a.to(a, dt);
      e.b.to(b, dt);
    });
  }

  function ear(c: Pen, k: Ink, i: number) {
    const e = ears[i];
    const g = clamp(spread.x, 0, 1.2);
    // Gliding opens the ears wide like a little canopy.
    const flap = Math.sin(clock / 5) * 0.12;
    const open = i ? -0.75 - flap : 0.7 + flap;
    const a = e.a.x + (open - e.a.x) * g;
    const b = e.b.x + ((i ? -1.5 : 1.6) - e.b.x) * g;
    const x0 = i ? -6 : 4;
    const y0 = -38;
    const len = 13 + g * 6;
    const x1 = x0 + Math.sin(a) * len;
    const y1 = y0 - Math.cos(a) * len;
    const x2 = x1 + Math.sin(a + b) * len;
    const y2 = y1 - Math.cos(a + b) * len;
    const w = 9 + g * 4;
    limb(c, k, k.accent, w, x0, y0, x1, y1, x2, y2);
    curve(c, x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.6, x1, y1, x2, y2);
    paint(c, null, i ? k.tint : k.paper, 3.5 + g * 2);
  }

  function face(c: Pen, k: Ink, p: Pose) {
    const m = p.mood;
    const fx = 4 + lookX.x * 2;
    const fy = -25 + lookY.x * 2;
    const blink = clock % 190 < 7 && !calm;
    const eyes = [fx - 7.5, fx + 7.5];
    const hurt = ouch > 0 || m === 'hurt';

    // Cheeks.
    for (const [i, x] of eyes.entries()) {
      oval(c, x + (i ? 4.5 : -4.5), fy + 7, 3.4, 2.3);
      paint(c, k.tint, null);
    }

    for (const [i, x] of eyes.entries()) {
      const s = i ? -1 : 1;
      if (m === 'dizzy') {
        c.beginPath();
        for (let j = 0; j < 14; j++) {
          const a = j * 0.8 + clock / 6;
          const r = j * 0.33;
          c.lineTo(x + Math.cos(a) * r, fy + Math.sin(a) * r);
        }
        paint(c, null, k.ink, 1.8);
      } else if (hurt) {
        seg(c, x - 3 * s, fy - 3.5, x + 2.5 * s, fy, x - 3 * s, fy + 3.5);
        paint(c, null, k.ink, 2.6);
      } else if (m === 'cheer' || (joy > 0 && m !== 'panic')) {
        curve(c, x - 3.6, fy + 1.5, x, fy - 5, x + 3.6, fy + 1.5);
        paint(c, null, k.ink, 2.8);
      } else if (m === 'panic' || m === 'soar' || wow > 0) {
        oval(c, x, fy - 0.5, 4.6, 5.4);
        paint(c, k.paper, k.ink, 2);
        oval(c, x + lookX.x * 1.4, fy + lookY.x * 1.6, 2.1, 2.4);
        paint(c, k.ink, null);
      } else if (blink) {
        seg(c, x - 3, fy, x + 3, fy);
        paint(c, null, k.ink, 2.4);
      } else {
        oval(c, x, fy, 2.9, m === 'glide' ? 3.4 : 4.3);
        paint(c, k.ink, null);
        oval(c, x + 0.9, fy - 1.5, 1.1, 1.2);
        paint(c, k.paper, null);
        if (p.wary) {
          seg(c, x - 3.5 * s, fy - 6.5, x + 3 * s, fy - 9);
          paint(c, null, k.ink, 2.2);
        }
      }
    }

    const my = fy + 7;
    if (hurt || m === 'dizzy') {
      c.beginPath();
      c.moveTo(fx - 5, my + 2);
      c.quadraticCurveTo(fx - 2.5, my - 1, fx, my + 2);
      c.quadraticCurveTo(fx + 2.5, my + 5, fx + 5, my + 2);
      paint(c, null, k.ink, 2.2);
    } else if (m === 'panic' || m === 'soar' || wow > 0) {
      oval(c, fx, my + 2.5, 3, m === 'panic' ? 4 : 3.2);
      paint(c, k.ink, null);
    } else if (m === 'cheer' || joy > 0 || m === 'rise') {
      c.beginPath();
      c.moveTo(fx - 5, my);
      c.quadraticCurveTo(fx, my + 1, fx + 5, my);
      c.quadraticCurveTo(fx + 4, my + 8, fx, my + 8);
      c.quadraticCurveTo(fx - 4, my + 8, fx - 5, my);
      paint(c, k.ink, k.ink, 1.5);
      oval(c, fx, my + 5.6, 2.4, 1.4);
      paint(c, k.bad, null);
    } else if (p.wary) {
      seg(c, fx - 3, my + 2.5, fx + 3, my + 1.5);
      paint(c, null, k.ink, 2.2);
    } else {
      // A small "w" mouth.
      c.beginPath();
      c.moveTo(fx - 5, my);
      c.quadraticCurveTo(fx - 2.5, my + 4.5, fx, my + 0.5);
      c.quadraticCurveTo(fx + 2.5, my + 4.5, fx + 5, my);
      paint(c, null, k.ink, 2.2);
    }
  }

  function paw(c: Pen, k: Ink, x: number, y: number) {
    oval(c, x, y, 5.2, 4.6);
    paint(c, k.accent, k.ink, 2.6);
  }

  function foot(c: Pen, k: Ink, x: number, y: number, turn: number) {
    oval(c, x, y, 7, 4.2, turn);
    paint(c, k.paper, k.ink, 2.8);
  }

  /** Draws the bunny standing on (x, y). */
  function draw(c: Pen, k: Ink, x: number, y: number, p: Pose, size = 1) {
    const m = p.mood;
    const run = m === 'run';
    const air = m === 'rise' || m === 'fall' || m === 'soar' || m === 'panic' || m === 'hurt';
    const bob = run ? -Math.abs(Math.sin(p.stride)) * 4 : 0;
    const breathe = m === 'idle' && !calm ? Math.sin(clock / 22) * 0.12 : 0;
    const q = squash.x + breathe + (run ? Math.cos(p.stride * 2) * 0.12 : 0);
    const sx = 1 + q * 0.2;
    const sy = 1 - q * 0.2;

    c.save();
    c.translate(x, y + bob);
    c.scale(size, size);
    if (flip > 0) {
      const u = 1 - flip;
      const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      c.translate(0, -22);
      c.rotate(e * TAU);
      c.translate(0, 22);
    }
    c.rotate(lean.x);
    c.scale(sx, sy);

    // Feet behind the body.
    const st = Math.sin(p.stride);
    const ct = Math.cos(p.stride);
    const tuck = flip > 0;
    let back: [number, number, number] = [-8, -4, 0];
    let front: [number, number, number] = [10, -3.5, 0];
    if (run) {
      back = [-5 + st * 10, -4 - Math.max(0, ct) * 6, st * 0.5];
      front = [6 - st * 10, -4 - Math.max(0, -ct) * 6, -st * 0.5];
    } else if (tuck) {
      back = [-6, -6, 0.3];
      front = [9, -5, -0.3];
    } else if (m === 'panic') {
      const w = Math.sin(clock / 2.2) * 5;
      back = [-9 + w, -2, 0.4];
      front = [10 - w, -2, -0.4];
    } else if (air) {
      const up = clamp(p.vy / 10, -1, 1);
      back = [-12, -3 - up * 2, 0.5 + up * 0.3];
      front = [12, -3 - up * 2, -0.2 - up * 0.3];
    } else if (m === 'glide') {
      const w = Math.sin(clock / 8) * 2;
      back = [-10, -1 + w, 0.5];
      front = [9, -1 - w, 0.3];
    } else if (m === 'dizzy') {
      back = [-4, -4, 0];
      front = [17, -5, -0.5];
    }
    foot(c, k, ...back);

    ear(c, k, 1);
    ear(c, k, 0);

    // Tail.
    const wag = Math.sin(clock / (m === 'cheer' ? 3 : 9)) * 1.5;
    oval(c, -21, -22 + wag, 6.5, 6.5);
    paint(c, k.paper, k.ink, 2.8);

    const lift = arms.x;
    const wave = m === 'panic' || m === 'cheer' ? Math.sin(clock / 3) * 4 : 0;
    const swing = run ? st * 6 : 0;
    // Far arm.
    paw(c, k, 22 + swing * 0.5 + lift * 3, -13 - lift * 13 + wave);

    // Body: one soft bean, wider at the bottom.
    c.beginPath();
    c.moveTo(0, -43);
    c.bezierCurveTo(14, -43, 21, -32, 22, -20);
    c.bezierCurveTo(23, -8, 15, -4, 0, -4);
    c.bezierCurveTo(-15, -4, -23, -8, -22, -20);
    c.bezierCurveTo(-21, -32, -14, -43, 0, -43);
    c.closePath();
    paint(c, k.accent, null);
    c.save();
    c.clip();
    oval(c, 5, -4, 13, 8);
    paint(c, k.tint, null);
    c.restore();
    c.beginPath();
    c.moveTo(0, -43);
    c.bezierCurveTo(14, -43, 21, -32, 22, -20);
    c.bezierCurveTo(23, -8, 15, -4, 0, -4);
    c.bezierCurveTo(-15, -4, -23, -8, -22, -20);
    c.bezierCurveTo(-21, -32, -14, -43, 0, -43);
    c.closePath();
    paint(c, null, k.ink, 3);

    face(c, k, p);
    foot(c, k, ...front);
    // Near arm.
    paw(c, k, -15 - swing * 0.6 - lift * 9, -12 - lift * 13 - wave);
    c.restore();

    if (m === 'dizzy') {
      for (let i = 0; i < 3; i++) {
        const a = clock / 14 + (i * TAU) / 3;
        starPath(c, x + Math.cos(a) * 20 * size, y - 50 * size + Math.sin(a) * 5, 6, a);
        paint(c, k.hold, k.ink, 2);
      }
    }
  }

  return { kick, update, draw };
}
