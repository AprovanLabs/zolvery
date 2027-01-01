import { clampTo, type PadInput, type Seat, type Strength } from 'zolvery';
import { at, CX, depth, H, HOME, M, MID, MOUTH, R, type State, table, way } from './table';

const SKILL = {
  easy: {
    move: 400,
    guard: 300,
    strike: 560,
    react: 26,
    miss: 125,
    wait: 55,
    smart: 0.1,
    bank: 0.15,
    rush: 0.1,
    slop: 1.6,
  },
  medium: {
    move: 600,
    guard: 500,
    strike: 800,
    react: 15,
    miss: 58,
    wait: 28,
    smart: 0.55,
    bank: 0.3,
    rush: 0.3,
    slop: 1.2,
  },
  hard: {
    move: 850,
    guard: 760,
    strike: 1050,
    react: 9,
    miss: 38,
    wait: 14,
    smart: 0.9,
    bank: 0.4,
    rush: 0.4,
    slop: 1,
  },
};
const D = table.reach;
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

export function choose(s: State, seat: Seat, strength: Strength): PadInput {
  const k = SKILL[strength] ?? SKILL.medium;
  const m = s.m[seat];
  const o = s.m[1 - seat];
  const b = s.puck;
  const [lean, pick, style] = s.luck;
  const miss = seat ? -lean : lean;
  const w = way(seat);
  const go = (d: number, y: number, speed = k.move) => table.toward(m, at(seat, d), y, speed);
  const md = depth(seat, m.x);
  const bd = depth(seat, b.x);
  const bv = b.vx * w; // negative comes toward this goal
  const v = len(b.vx, b.vy);

  if (s.phase !== 'play') return go(HOME, MID, k.move * 0.7);

  // Where to stand guard: on the line from the goal to the puck.
  const out = Math.max(60, bd);
  const off = b.y - MID;
  const far = len(out, off);
  const guardD = HOME - 20 + clampTo((bd - 300) * 0.08, 0, 40);
  const guardY = MID + clampTo((off / far) * 150, -MOUTH + 20, MOUTH - 20);
  const guard = (speed = k.move * 0.8) => go(guardD, guardY, speed);

  // A shot on its way in, or any puck rolling at the goal.
  const theirs = s.by !== seat;
  const onGoal = bv < -60 && bd > M && Math.abs(table.crossing(b, at(seat, 0)) - MID) < MOUTH + R;
  if (bd < md && bd < 200 && v > 150 && Math.abs(b.y - MID) > MOUTH) {
    // The puck is loose behind: cover the goal and leave it be.
    return go(HOME - 20, MID + clampTo(off, -60, 60), k.guard);
  }
  if (bv < -320 || (onGoal && bd < 300 && (theirs || bv < -200))) {
    if (theirs && s.age < k.react) return go(md, m.y);
    const line = md > HOME + 80 ? md : HOME - 25;
    const cross = table.crossing(b, at(seat, Math.min(line, bd) + D * 0.8));
    const tired = 1 + Math.min(1.5, s.rally / 10);
    const y = cross + miss * k.miss * tired;
    if (bd < line + D * 0.5) {
      // Late: hold the line unless the puck is slow enough to chase.
      if (bv < -320) return go(md, y, k.guard);
      return go(Math.max(M, Math.min(md, bd - D * 0.7)), b.y, k.guard);
    }
    if (style < k.rush && bd < CX && Math.abs(y - m.y) < 20 && bd - md < 180 && bv < -320)
      return go(bd, y, k.strike);
    if (Math.abs(cross - MID) > MOUTH + 70 && bd > 260)
      return go(HOME - 10, MID + (y - MID) * 0.5, k.guard);
    return go(line, clampTo(y, MID - MOUTH - 30, MID + MOUTH + 30), k.guard);
  }

  if (bd > CX + R * 0.5) return guard();
  // Our own shot is leaving.
  if (bv > 250 && bd > md) return guard();
  if (bv > 450) return guard();

  // Take a moment before playing a puck.
  if (Math.min(s.held, s.age) < k.wait + (s.by < 0 ? 10 : -8)) return guard();

  // Choose where to shoot.
  const smart = pick < k.smart;
  const open = Math.abs(o.y - MID) < 12 ? (miss < 0 ? -1 : 1) : o.y < MID ? 1 : -1;
  const edge = MOUTH - R - 30;
  let ty = MID + (smart ? open * edge : miss * edge * k.slop);
  const tx = at(1 - seat, 0);
  if (style < k.bank) {
    const rail = smart ? (b.y < MID ? -1 : 1) : miss < 0 ? -1 : 1;
    const aim = table.bank({ x: tx, y: MID + (smart ? -rail * 30 : 0) }, rail);
    if (table.canStrike(seat, b, tx - b.x, aim - b.y)) ty = aim;
  }
  const n = len(tx - b.x, ty - b.y) || 1;
  const ux = (tx - b.x) / n;
  const uy = (ty - b.y) / n;

  // Look a little ahead of a moving puck.
  const lead = Math.min(0.15, len(b.x - m.x, b.y - m.y) / k.move);
  const px = b.x + b.vx * lead;
  const py = clampTo(b.y + b.vy * lead, R, H - R);
  const pd = depth(seat, px);

  const rx = (m.x - px) * w; // mallet relative to puck, forward positive
  const ry = m.y - py;

  if (pd < D + M + 10) {
    // Deep by the end rail, the puck drifts back out by itself.
    if (Math.abs(py - MID) < MOUTH + 20) {
      if (rx > -D * 0.7) {
        const around = py + (ry < 0 ? -1 : 1) * (D + 10);
        return go(Math.abs(ry) < D ? md : M, around, k.move);
      }
      return go(pd + D, py, k.strike);
    }
    return guard();
  }
  if (!table.canStrike(seat, { x: px, y: py }, ux, uy)) return attack(1, 0);
  return attack(ux * w, uy);

  function attack(au: number, av: number): PadInput {
    // Position of the mallet in the frame of the shot.
    const back = -(rx * au + ry * av);
    const side = -rx * av + ry * au;
    const to = (f: number, l: number, speed: number) =>
      go(pd + au * f - av * l, py + av * f + au * l, speed);
    const driving = m.vx * w * au + m.vy * av > k.strike * 0.8 && back < D + 60;
    if (back > D * 0.55 && Math.abs(side) < (driving ? 30 : 5 + v * 0.06)) {
      // Close on the point of contact, which sets where the puck goes.
      const ahead = Math.max(back - D, k.strike / 60);
      return to(-back + ahead * 2, -side, k.strike);
    }
    if (back < D * 0.4) {
      // Go round the puck without knocking it back.
      let l = side < 0 ? -1 : 1;
      const spotY = py + au * l * (D + 24);
      if (spotY < M || spotY > H - M) l = -l;
      if (Math.abs(side) < D + 10 && back < 0) return to(-back, l * (D + 24), k.move);
      return to(-D * 0.8, l * (D + 24), k.move);
    }
    const stage = table.keep(seat, at(seat, pd - au * (D + 45)), py - av * (D + 45));
    if (len(stage.x - m.x, stage.y - m.y) < 6) return to(D * 1.5, 0, k.strike);
    return table.toward(m, stage.x, stage.y, k.move);
  }
}
