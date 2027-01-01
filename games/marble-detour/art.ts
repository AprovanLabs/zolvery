// Draws a course and its runs as scenes.
import {
  type Entry,
  type Point,
  placeShapes,
  type Scene,
  type ScenePaint,
  type SceneShape,
  sceneTrack,
  trackPath,
} from 'zolvery';
import {
  BUMP,
  BUMPER,
  type Course,
  CUP,
  ends,
  H,
  PADS,
  PEG,
  type Piece,
  R,
  RAMP,
  type Run,
  run,
  SPRINGS,
  W,
} from './course';

export const ACCENT = 'clay';

const r0 = (v: number) => Math.round(v) + 0;
const r2 = (v: number) => Math.round(v * 100) / 100;

const BELL_BODY = [0, -13, 7, -9, 9, 2, 14, 9, -14, 9, -9, 2, -7, -9];

/** A bell around its center. */
function bell(at: Point, rung: boolean): SceneShape[] {
  const line: ScenePaint = rung ? 'ink' : 'muted';
  return placeShapes(
    [
      { circle: [0, 12, 4], fill: line },
      {
        path: BELL_BODY,
        closed: true,
        smooth: true,
        fill: rung ? 'accent' : 'paper',
        line,
        width: 2.5,
      },
    ],
    { x: at[0], y: at[1] },
  );
}

function chime(at: Point): SceneShape[] {
  return placeShapes(
    [
      { path: [-17, -8, -20, -2, -18, 4], smooth: true, line: 'deep', width: 2.5 },
      { path: [17, -8, 20, -2, 18, 4], smooth: true, line: 'deep', width: 2.5 },
    ],
    { x: at[0], y: at[1] },
  );
}

function piece(p: Piece): SceneShape[] {
  const [, x, y, t] = p;
  if (p[0] === BUMP)
    return [
      { circle: [x, y, BUMPER - 1], fill: 'paper', line: 'ink', width: 3 },
      { circle: [x, y, 6], fill: 'ink' },
    ];
  const [a, b] = ends(p);
  if (p[0] === RAMP) {
    // A plank whose top face is the surface the marble rolls on.
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.sqrt(dx * dx + dy * dy);
    const ox = (-dy / l) * 3.5;
    const oy = (dx / l) * 3.5;
    const d = [r0(a[0] + ox), r0(a[1] + oy), r0(b[0] + ox), r0(b[1] + oy)];
    return [
      { path: d, line: 'ink', width: 10 },
      { path: d, line: 'paper', width: 5 },
    ];
  }
  // A spring: a pad on a coil, leaning the way it throws.
  const [px, py] = PADS[t];
  const l = Math.sqrt(px * px + py * py);
  const ux = px / l;
  const uy = py / l;
  const at = (u: number, v: number) => [r0(x + ux * u - uy * v), r0(y + uy * u + ux * v)];
  const [sx, sy] = SPRINGS[t];
  const s = Math.sqrt(sx * sx + sy * sy);
  const fx = sx / s;
  const fy = sy / s;
  const tip = (f: number, g: number) => [r0(x + fx * f - fy * g), r0(y + fy * f + fx * g)];
  return [
    {
      path: [...at(-8, 5), ...at(8, 8), ...at(-8, 11), ...at(8, 14)],
      line: 'ink',
      width: 2.5,
    },
    { path: [...at(-11, 17), ...at(11, 17)], line: 'ink', width: 4 },
    { path: [...at(-l, 3), ...at(l, 3)], line: 'ink', width: 8 },
    { path: [...tip(9, -6), ...tip(15, 0), ...tip(9, 6)], line: 'deep', width: 3.5 },
  ];
}

function flash(p: Piece): SceneShape[] {
  if (p[0] === BUMP) return [{ circle: [p[1], p[2], BUMPER + 6], line: 'accent', width: 4 }];
  const [a, b] = ends(p);
  return [{ path: [a[0], a[1], b[0], b[1]], line: 'accent', width: 7 }];
}

function ground(c: Course): SceneShape[] {
  const [sx, sy] = c.start;
  const out: SceneShape[] = [
    // The chute the marble drops from.
    { rect: [sx - 15, -8, 30, sy + 8, 6], fill: 'soft', line: 'ink', width: 2.5 },
  ];
  for (const l of c.ledges) out.push({ path: l.slice(), line: 'faint', width: 10 });
  for (const [x, y] of c.pegs) out.push({ circle: [x, y, PEG - 1], fill: 'faint' });
  return out;
}

function cupBack([x, y]: Point): SceneShape[] {
  return [
    // A handle, so the cup reads as a cup. It turns away from the replay button.
    { circle: [x + (x > 180 ? -1 : 1) * (CUP - 1), y + 8, 9], line: 'ink', width: 3.5 },
    {
      path: [x - CUP - 1, y - 8, x + CUP + 1, y - 8, x + CUP - 8, y + 24, x - CUP + 8, y + 24],
      closed: true,
      fill: 'soft',
      line: 'ink',
      width: 3,
    },
  ];
}

function cupFront([x, y]: Point, full: boolean): SceneShape {
  return {
    path: [x - CUP, y - 4, x + CUP, y - 4, x + CUP - 8, y + 24, x - CUP + 8, y + 24],
    closed: true,
    fill: full ? 'accent' : 'paper',
    line: 'ink',
    width: 3,
  };
}

function marble([x, y]: Point, move?: number[]): SceneShape {
  return { circle: [x, y, R], fill: 'accent', line: 'ink', width: 3, ...(move ? { move } : {}) };
}

const scene = (shapes: SceneShape[], label: string): Scene => ({
  width: W,
  height: H,
  accent: ACCENT,
  label,
  shapes,
});

/** How much to thin a track so it keeps at most `most` points. */
function slackFor(track: number[], slack: number, most: number) {
  let s = slack;
  while (sceneTrack(track, s).length > 3 * most) s *= 1.4;
  return s;
}

/** A thinned track, as t, x, y. */
function thinned(track: number[], slack: number, most: number): number[] {
  const m = sceneTrack(track, slackFor(track, slack, most));
  for (let i = 0; i < m.length; i += 3) {
    m[i + 1] = r0(track[1] + m[i + 1]);
    m[i + 2] = r0(track[2] + m[i + 2]);
  }
  return m;
}

export const rung = (r: Run) => r.bells.filter((t) => t >= 0).length;

function describe(r: Run) {
  const n = rung(r);
  const bells = `${n} of ${r.bells.length} bells`;
  if (r.end === 'cup') return `The marble rings ${bells} and lands in the cup`;
  if (r.end === 'out') return `The marble rings ${bells} and falls off the board`;
  return `The marble rings ${bells} and stops short of the cup`;
}

/** Marks the chosen piece. */
function halo(p: Piece): SceneShape {
  if (p[0] === BUMP) return { circle: [p[1], p[2], BUMPER + 8], fill: 'accent' };
  const [a, b] = ends(p);
  const o = p[0] === RAMP ? 3.5 : 7;
  return { path: [a[0], a[1] + o, b[0], b[1] + o], line: 'accent', width: p[0] === RAMP ? 24 : 32 };
}

/** The board while building, in layers around the path the marble would take. */
export function plan(
  c: Course,
  pieces: readonly Piece[],
  r: Run,
  held = -1,
): { under: Scene; over: Scene; path: number[] } {
  const path = trackPath(r.track, slackFor(r.track, 0.8, 120));
  const under: SceneShape[] = [...ground(c), ...cupBack(c.cup)];
  if (r.solved) under.push({ path, line: 'accent', width: 6 });
  if (pieces[held]) under.push(halo(pieces[held]));
  const over: SceneShape[] = [];
  for (const p of pieces) over.push(...piece(p));
  c.bells.forEach((b, i) => {
    const on = r.bells[i] >= 0;
    if (on) over.push(...chime(b));
    over.push(...bell(b, on));
  });
  over.push(cupFront(c.cup, r.end === 'cup'), marble(c.start));
  return {
    under: scene(under, ''),
    over: scene(over, describe(r)),
    path: r.solved ? [] : path,
  };
}

const shown = (list: SceneShape[], from: number, to: number): SceneShape[] =>
  list.map((h) => ({ ...h, show: [r2(from), r2(to)] }));

/**
 * The path behind the marble. A traced line grows at one speed, so the path
 * is cut wherever that would stray from the marble.
 */
function trail(m: number[]): SceneShape[] {
  const n = m.length / 3;
  const far = [0];
  for (let i = 1; i < n; i++) {
    const dx = m[3 * i + 1] - m[3 * i - 2];
    const dy = m[3 * i + 2] - m[3 * i - 1];
    far.push(far[i - 1] + Math.sqrt(dx * dx + dy * dy));
  }
  const keeps = (a: number, b: number) => {
    const span = m[3 * b] - m[3 * a];
    for (let i = a + 1; i < b; i++) {
      const at = far[a] + ((far[b] - far[a]) * (m[3 * i] - m[3 * a])) / span;
      if (Math.abs(at - far[i]) > 10) return false;
    }
    return true;
  };
  const out: SceneShape[] = [];
  let a = 0;
  while (a < n - 1) {
    let b = a + 1;
    while (b < n - 1 && (m[3 * b] <= m[3 * a] || keeps(a, b + 1))) b++;
    if (far[b] > far[a] && m[3 * b] > m[3 * a]) {
      const path: number[] = [];
      for (let i = a; i <= b; i++) path.push(m[3 * i + 1], m[3 * i + 2]);
      out.push({ path, line: 'accent', width: 5, trace: [m[3 * a], m[3 * b]] });
    }
    a = b;
  }
  return out;
}

/** Seconds the marble waits before it drops. */
export const LEAD = 0.5;

/** The run played out. Its last moment shows the whole path. */
export function replay(c: Course, pieces: readonly Piece[], r: Run): Scene {
  const lead = LEAD;
  const track = [0, c.start[0], c.start[1]];
  for (let i = 0; i < r.track.length; i += 3)
    track.push(r.track[i] + lead, r.track[i + 1], r.track[i + 2]);
  const m = thinned(track, 1.5, 50);
  const landed = r.time + lead;
  if (r.end === 'cup') {
    // Settle into the cup.
    m.push(r2(landed + 0.18), c.cup[0], c.cup[1] - 6);
  }
  const end = r2(landed + 0.5);
  const shapes: SceneShape[] = [...ground(c), ...cupBack(c.cup)];
  shapes.push(...trail(m));
  c.bells.forEach((b, i) => {
    const t = r.bells[i];
    if (t < 0) {
      shapes.push(...bell(b, false));
      return;
    }
    const on = t + lead;
    shapes.push(...shown(bell(b, false), 0, on - 0.01), ...shown(bell(b, true), on, end));
    shapes.push(...shown(chime(b), on, Math.min(on + 0.5, end - 0.01)));
  });
  for (const p of pieces) shapes.push(...piece(p));
  let flashes = 0;
  for (let i = 0; i < r.knocks.length && flashes < 8; i += 2) {
    const p = pieces[r.knocks[i]];
    if (p[0] === RAMP) continue;
    flashes++;
    shapes.push(
      ...shown(
        flash(p),
        r.knocks[i + 1] + lead,
        Math.min(r.knocks[i + 1] + lead + 0.15, end - 0.01),
      ),
    );
  }
  const move: number[] = [];
  for (let i = 0; i < m.length; i += 3)
    move.push(m[i], m[i + 1] - c.start[0], m[i + 2] - c.start[1]);
  shapes.push(marble(c.start, move), cupFront(c.cup, false));
  if (r.end === 'cup') shapes.push(...shown([cupFront(c.cup, true)], landed, end));
  return { ...scene(shapes, describe(r)), time: end };
}

/** One piece on its own, for the tray. */
export function icon(kind: number): Scene {
  const p: Piece =
    kind === BUMP ? [kind, 38, 26, 0] : kind === RAMP ? [kind, 38, 23, 4] : [kind, 38, 27, 2];
  return { width: 76, height: 52, accent: ACCENT, label: '', shapes: piece(p) };
}

export const piecesWord = (n: number) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
export const seconds = (t: number) => `${(Math.round(t * 10) / 10).toFixed(1)} s`;

export function entryOf(c: Course, pieces: readonly Piece[], r = run(c, pieces)): Entry {
  return {
    scene: replay(c, pieces, r),
    caption: `${piecesWord(pieces.length)} · ${seconds(r.time)}`,
  };
}
