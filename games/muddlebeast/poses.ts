// How a creature carries itself, and the marks around it that show what it does.
import type { Part } from './bodies';
import type { Legs, Stance } from './legs';
import type { Box } from './outline';
import { arc, bend, cut, dot, egg, fine, flat, line, patch, pen, type S } from './pen';
import type { Place } from './places';
import type { Trait } from './traits';

export interface Pose {
  stance: Stance;
  /** How far the feet are off the ground, or into it. */
  lift: number;
  sink: number;
  /** Room kept beside the creature for marks. */
  left: number;
  right: number;
  wet: boolean;
  how: 'fly' | 'swim' | 'wade' | 'dig' | 'hop' | 'run' | 'stand';
  marks: Trait[];
}

/** Traits shown by marks around the creature, in the order they are chosen. */
const SHOWN: Trait[] = ['glow', 'quick', 'loud', 'sniff', 'reach', 'sneak', 'steady', 'charm'];
const HOPPERS = ['springs', 'hoppers'];

/** A creature that can fly does, and otherwise shows what it does for the day. */
export function poseFor(parts: Part[], needs: Trait[], place: Place): Pose {
  const can = (t: Trait) => parts.some((p) => p.traits.includes(t));
  const does = (t: Trait) => needs.includes(t) && can(t);
  const legs = parts[1] as Legs;
  const how: Pose['how'] = can('fly')
    ? 'fly'
    : does('dig') && !(place === 'sea' && does('swim'))
      ? 'dig'
      : does('swim')
        ? place === 'sea'
          ? 'swim'
          : 'wade'
        : does('quick')
          ? 'run'
          : does('reach') && HOPPERS.includes(legs.id)
            ? 'hop'
            : 'stand';
  const marks = SHOWN.filter(does)
    .filter((t) => !(t === 'reach' && (how === 'fly' || how === 'hop')))
    .filter((t) => !(t === 'steady' && how !== 'stand'))
    .filter((t) => !(t === 'sneak' && (how === 'fly' || how === 'swim')))
    // The trumpet has marks of its own.
    .filter((t) => !(t === 'loud' && parts.some((p) => p.id === 'horn')))
    .slice(0, 2);
  const air = how === 'fly' || how === 'swim' || how === 'hop';
  return {
    how,
    marks,
    stance: air ? 'trail' : how === 'run' ? 'stride' : 'stand',
    lift: how === 'fly' ? 50 : how === 'swim' ? 40 : how === 'hop' ? 30 : 0,
    sink: how === 'dig' ? 8 : how === 'wade' ? Math.min(18, legs.tall * 0.6) : 0,
    wet: how === 'wade' || how === 'dig',
    left: marks.includes('quick') ? 40 : marks.includes('sneak') ? 30 : 0,
    right: marks.includes('loud') || marks.includes('sniff') || marks.includes('reach') ? 32 : 0,
  };
}

interface Where {
  /** The middle of the feet and half the width they cover. */
  x: number;
  half: number;
  all: Box;
  body: Box;
  ground: number;
}

const g = (h: S, w = 3.5) => pen(h, w, 'muted');
const sparkle = (x: number, y: number, r: number): S =>
  fine(
    cut(
      'paper',
      x,
      y - r,
      x + r * 0.3,
      y - r * 0.3,
      x + r,
      y,
      x + r * 0.3,
      y + r * 0.3,
      x,
      y + r,
      x - r * 0.3,
      y + r * 0.3,
      x - r,
      y,
      x - r * 0.3,
      y - r * 0.3,
    ),
  );

/** Shapes drawn behind and in front of a posed creature. */
export function posed(p: Pose, { x, half, all, body, ground }: Where) {
  const behind: S[] = [];
  const before: S[] = [];
  const [l, t, r, b] = all;
  const [bl, bt, br, bb] = body;
  const my = (bt + bb) / 2;
  const has = (m: Trait) => p.marks.includes(m);

  if (has('glow')) {
    const rx = (br - bl) / 2 + 22;
    const ry = (bb - bt) / 2 + 22;
    const cx = (bl + br) / 2;
    behind.push(patch(cx, my, rx, ry, 'tint'));
    for (const d of [200, 235, 270, 305, 340]) {
      const a = (d * Math.PI) / 180;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      behind.push(
        pen(
          bend(cx + c * (rx + 8), my + s * (ry + 8), cx + c * (rx + 20), my + s * (ry + 20)),
          4,
          'accent',
        ),
      );
    }
  }

  if (p.how === 'fly' || p.how === 'hop') {
    const y = Math.min(b + 12, ground - 14);
    const gap = Math.max(14, half * 0.4);
    behind.push(g(bend(x - gap, y, x - gap, y + 12)), g(bend(x + gap, y + 4, x + gap, y + 14)));
    if (p.how === 'fly') behind.push(g(bend(x, y + 8, x, y + 18)));
  }
  if (p.how === 'swim') {
    const bx = Math.min(br + 12, 344);
    const by = Math.max(bt, 30);
    behind.push(
      pen({ circle: [bx, by + 4, 6] }, 3, 'muted'),
      pen({ circle: [bx - 8, by - 14, 4] }, 3, 'muted'),
      g(line(l + 10, b + 10, l + 30, b + 6, l + 50, b + 10)),
    );
  }
  if (p.how === 'wade') {
    const w = Math.min(Math.max(half + 34, 84), 150);
    const y = ground + 2;
    const cx = Math.max(w + 6, Math.min(354 - w, x));
    const lip: number[] = [];
    for (let i = 0; i <= 8; i++) lip.push(cx - w + (w * i) / 4, y - (i % 2 ? 7 : 0));
    behind.push(egg(cx, y, w, 18, 'tint', 3.5));
    before.push(
      flat('tint', ...lip, ...arc(cx, y, w + 3, 21, 0, 180, 12)),
      pen(line(...arc(cx, y, w, 18, 0, 180, 10)), 3.5),
      pen(line(...lip.slice(2, -2)), 3.5),
      pen(line(cx - 40, y + 6, cx - 24, y + 10, cx - 8, y + 6), 3, 'paper'),
      pen(line(cx + 10, y + 7, cx + 24, y + 10, cx + 38, y + 6), 3, 'paper'),
      dot(cx + w * 0.8, y - 22, 4, 'muted'),
      dot(cx + w * 0.92, y - 32, 3, 'muted'),
    );
  }
  if (p.how === 'dig') {
    const w = Math.min(half + 16, 100);
    const y = ground + 10;
    before.push(
      fine({
        path: [
          x - w,
          y,
          x - w * 0.75,
          y - 12,
          x - w * 0.5,
          y - 20,
          x - w * 0.25,
          y - 18,
          x,
          y - 26,
          x + w * 0.3,
          y - 19,
          x + w * 0.55,
          y - 22,
          x + w * 0.8,
          y - 10,
          x + w,
          y,
          x,
          y + 8,
        ],
        closed: true,
        smooth: true,
        fill: 'muted',
      }),
      dot(x - w * 0.3, y - 6, 3, 'soft'),
      dot(x + w * 0.25, y - 9, 3.5, 'soft'),
      dot(x + w * 0.5, y - 2, 2.5, 'soft'),
    );
    const dx = Math.min(x + w + 6, 336);
    before.push(
      dot(dx, y - 26, 5, 'muted'),
      dot(dx + 12, y - 40, 4, 'muted'),
      dot(dx - 2, y - 46, 3, 'muted'),
    );
  }

  if (has('quick')) {
    const sx = l - 10;
    behind.push(
      g(bend(sx - 34, my - 22, sx, my - 22), 4),
      g(bend(sx - 40, my, sx - 8, my), 4),
      g(bend(sx - 28, my + 22, sx, my + 22), 4),
    );
    if (p.how === 'run')
      behind.push(dot(l - 8, ground - 4, 8, 'faint'), dot(l - 22, ground - 10, 5, 'faint'));
  }
  if (has('sneak')) {
    const sx = Math.max(l - 6, 48);
    for (let i = 0; i < 4; i++)
      behind.push(patch(sx - i * 12, ground + (i % 2 ? 2 : 10), 5, 3, 'faint'));
  }
  if (has('steady')) {
    for (const d of [-1, 1]) {
      const ex = x + d * (half + 4);
      behind.push(
        g(bend(ex, ground - 2, ex + d * 10, ground - 10)),
        g(bend(ex + d * 4, ground + 6, ex + d * 16, ground + 6)),
      );
    }
  }
  const rx = Math.min(r + 6, 326);
  if (has('loud')) {
    const y = bt + (bb - bt) * 0.55;
    behind.push(
      g(line(...arc(rx - 6, y, 14, 16, -50, 50, 4)), 4),
      g(line(...arc(rx - 6, y, 28, 30, -45, 45, 4)), 4),
    );
  } else if (has('sniff')) {
    const y = bt + (bb - bt) * 0.6;
    for (const d of [-10, 8])
      behind.push(g(line(rx, y + d, rx + 8, y + d - 5, rx + 16, y + d + 3, rx + 26, y + d - 4)));
  } else if (has('reach')) {
    const y = Math.max(t + 20, 40);
    for (const d of [0, 16])
      behind.push(g(bend(rx + 2, y + d, rx + 12, y + d - 10, rx + 22, y + d), 4));
  }
  if (has('charm')) {
    before.push(
      sparkle(Math.min(br + 12, 344), Math.max(bt + 4, 18), 11),
      sparkle(Math.max(bl - 10, 16), Math.max(bt + 10, 18), 7),
    );
  }
  return { behind, before };
}
