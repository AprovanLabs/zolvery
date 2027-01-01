import type { Part } from './bodies';
import {
  at,
  ball,
  bend,
  blob,
  box,
  cut,
  dot,
  egg,
  fine,
  k,
  leaf,
  line,
  type Paint,
  pen,
  rod,
  type S,
  slab,
  tube,
} from './pen';
import type { Trait } from './traits';

/** Legs hang from the hips at y = 0 and stand on y = `tall`. */
export interface Legs extends Part {
  tall: number;
  /** One leg. `side` is -1 for the back leg and 1 for the front. */
  one?: (fill: Paint, side: number) => S[];
  /** Four legs, the far pair shaded. */
  four?: boolean;
  /** Legs drawn as a whole between the hips. */
  all?: (x0: number, x1: number) => S[];
}

const L = (
  id: string,
  name: string,
  cost: number,
  traits: Trait[],
  does: string,
  rest: Omit<Legs, keyof Part>,
): Legs => ({ id, name, cost, traits, does, ...rest });

export const LEGS: Legs[] = [
  L('paws', 'Paws', 1, ['sneak', 'cozy'], 'pads about without a sound', {
    tall: 28,
    four: true,
    one: (f) => [
      box(-13, -16, 26, 44, 12, f),
      fine(bend(4, 20, 4, 27)),
      fine(bend(-4, 20, -4, 27)),
    ],
  }),
  L('stilts', 'Stilts', 2, ['reach', 'dry'], 'strides over puddles', {
    tall: 78,
    one: (_, s) => [
      pen(bend(0, -10, s * 2 - 4, 36, 0, 76), 6),
      dot(s * 2 - 4, 36, 6),
      pen(bend(-10, 77, 0, 74, 18, 77), 5),
    ],
  }),
  L('webbed', 'Flippers', 1, ['swim', 'steady'], 'paddles hard through water', {
    tall: 30,
    one: () => [
      pen(bend(0, -10, 0, 16), 7),
      blob('deep', -8, 12, 6, 14, 30, 20, ...k(36, 30), ...k(-12, 30)),
      pen(bend(4, 22, 24, 25), 3, 'tint'),
    ],
  }),
  L('springs', 'Springs', 2, ['reach', 'quick'], 'bounces clear over trouble', {
    tall: 52,
    one: (f) => [
      pen(bend(0, -8, 0, 8, 12, 14, -12, 22, 12, 30, -12, 38, 0, 44), 5),
      box(-16, 42, 34, 11, 5, f),
    ],
  }),
  L('tentacles', 'Tentacles', 2, ['grab', 'swim'], 'holds on to lots of things at once', {
    tall: 50,
    all: (x0, x1) => {
      const out: S[] = [];
      const n = 4;
      for (let i = 0; i < n; i++) {
        const x = x0 - 6 + ((x1 - x0 + 12) * i) / (n - 1);
        const d = i < n / 2 ? -1 : 1;
        out.push(
          ...tube(
            i % 2 ? 'accent' : 'deep',
            11,
            x,
            -10,
            x - d * 4,
            18,
            x + d * 4,
            38,
            x + d * 16,
            44,
            x + d * 20,
            34,
          ),
        );
      }
      return out;
    },
  }),
  L('wheels', 'Wheels', 2, ['quick', 'carry'], 'rolls off at top speed', {
    tall: 40,
    one: () => [pen(bend(0, -10, 0, 22), 7), ball(0, 24, 17, 'muted'), ball(0, 24, 6, 'paper', 3)],
  }),
  L('suckers', 'Suckers', 1, ['grab', 'steady'], 'sticks fast to slick rock', {
    tall: 32,
    four: true,
    one: (f) => [
      ...rod(f, 9, 0, -10, 0, 20),
      blob('tint', -6, 16, 6, 16, 14, 26, ...k(16, 32), ...k(-16, 32), -14, 26),
    ],
  }),
  L('talons', 'Talons', 1, ['grab', 'reach'], 'clamps onto the highest perch', {
    tall: 40,
    one: () => [
      pen(bend(0, -10, -4, 18, 0, 34), 6),
      pen(line(-14, 40, -10, 34, 0, 33), 5),
      pen(line(0, 33, 14, 33, 20, 41), 5),
      pen(line(0, 33, 6, 37, 7, 42), 5),
    ],
  }),
  L('boots', 'Wellies', 1, ['dry', 'warm'], 'splashes through any puddle', {
    tall: 40,
    one: () => [
      pen(bend(0, -10, 0, 12), 7),
      cut('deep', -11, 10, 11, 10, 11, 26, 24, 30, 24, 40, -11, 40),
      box(-13, 8, 26, 8, 3, 'paper', 3.5),
    ],
  }),
  L('skis', 'Skis', 2, ['quick', 'warm'], 'glides down snowy slopes', {
    tall: 36,
    all: (x0, x1) => {
      const ski = (dx: number, dy: number, f: Paint): S[] => [
        pen(bend(x0 + dx, -10, x0 + dx, 30 + dy), 6),
        pen(bend(x1 + dx, -10, x1 + dx, 30 + dy), 6),
        ...tube(
          f,
          5,
          x0 - 34 + dx,
          32 + dy,
          (x0 + x1) / 2 + dx,
          33 + dy,
          x1 + 30 + dx,
          32 + dy,
          x1 + 44 + dx,
          22 + dy,
        ),
      ];
      return [...ski(14, -8, 'deep'), ...ski(0, 0, 'paper')];
    },
  }),
  L('scuttle', 'Scuttlers', 1, ['quick', 'sneak'], 'scuttles off before anyone looks', {
    tall: 30,
    all: (x0, x1) => {
      const out: S[] = [];
      const n = 5;
      const mid = (x0 + x1) / 2;
      for (let i = 0; i < n; i++) {
        const x = x0 + ((x1 - x0) * i) / (n - 1);
        const d = (x - mid) / Math.max(1, (x1 - x0) / 2);
        out.push(pen(bend(x, -10, x + d * 16 + (d < 0 ? -6 : 6), 12, x + d * 18, 30), 5));
      }
      return out;
    },
  }),
  L('stumps', 'Stompers', 2, ['steady', 'loud'], 'stomps about heavily', {
    tall: 34,
    four: true,
    one: (f) => [
      box(-17, -16, 34, 50, 10, f),
      slab(-11, 22, 9, 9, 4, 'paper'),
      slab(2, 22, 9, 9, 4, 'paper'),
    ],
  }),
  L('hoppers', 'Hoppers', 2, ['quick', 'reach'], 'leaps three times its height', {
    tall: 40,
    one: (f) => [...rod(f, 10, 10, 12, -8, 32), egg(8, 35, 22, 7, f), egg(4, 4, 19, 16, f)],
  }),
  L('unicycle', 'Unicycle', 2, ['charm', 'quick'], 'balances to impress a crowd', {
    tall: 62,
    all: (x0, x1) => {
      const m = (x0 + x1) / 2;
      return [
        ball(m, 40, 22, 'paper', 6),
        fine(bend(m - 18, 40, m + 18, 40)),
        fine(bend(m, 22, m, 58)),
        ...rod('deep', 6, m, -10, m, 40),
        dot(m, 40, 6),
      ];
    },
  }),
  L('roots', 'Roots', 1, ['dig', 'steady'], 'drinks through its roots', {
    tall: 34,
    all: (x0, x1) => {
      const out: S[] = [];
      for (let i = 0; i < 3; i++) {
        const x = x0 + ((x1 - x0) * i) / 2;
        const d = i - 1;
        out.push(
          blob(
            'muted',
            x - 10,
            -12,
            x + 10,
            -12,
            x + d * 8 + 7,
            16,
            ...k(x + d * 24 + (d ? 0 : 6), 36),
            x + d * 8 - 7,
            18,
          ),
        );
      }
      return out;
    },
  }),
  L('fins', 'Fins', 1, ['swim', 'cool'], 'steers neatly through currents', {
    tall: 30,
    one: (f) => [blob(f === 'accent' ? 'deep' : f, ...leaf(6, -8, 44, 14, 115))],
  }),
];

/** How legs are held: standing, trailing in the air or water, or in mid-stride. */
export type Stance = 'stand' | 'trail' | 'stride';

/** The legs of a body whose hips run from x0 to x1. */
export function legsOf(l: Legs, x0: number, x1: number, stance: Stance = 'stand'): S[] {
  if (l.all) return l.all(x0, x1);
  const one = l.one!;
  // Long legs swing less so their feet stay near the same place.
  const swing = Math.min(1, 40 / l.tall);
  const leg = (f: Paint, side: number, x: number, y: number, far = 0) => {
    const turn =
      stance === 'trail'
        ? (side < 0 ? 24 : 10) * swing + far
        : stance === 'stride'
          ? (side < 0 ? 18 : -16) * swing * (far ? -0.8 : 1)
          : 0;
    return at(one(f, side), x, y, turn ? { turn } : {});
  };
  if (!l.four) {
    const inset = (x1 - x0) * 0.12;
    return [...leg('deep', -1, x0 + inset, 0), ...leg('accent', 1, x1 - inset, 0)];
  }
  const off = Math.min(22, (x1 - x0) * 0.36);
  return [
    ...leg('deep', -1, x0 + off, -5, 6),
    ...leg('deep', 1, x1 + off * 0.7, -5, 6),
    ...leg('accent', -1, x0 - 6, 0),
    ...leg('accent', 1, x1 - off * 0.5, 0),
  ];
}
