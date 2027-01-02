import {
  defineMini,
  type MiniA11y,
  type MiniArt,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTableThing,
  type MiniTap,
  type Point,
} from 'zolvery';
import {
  ANIMALS,
  give,
  type Island,
  LANDS,
  LOVE,
  left,
  NOBODY,
  reaches,
  score,
  totals,
  value,
  worth,
} from './island';
import { seatsFor, soften } from './look';
import { mirrorMap, regionMap } from './regions';

type Seen = Island & { way: number; own: number[]; past: number[][]; best: number[] | null };
type Box = [number, number, number, number];
type Hex = `#${string}`;

const W = 296;
const H = 280;
const HEAD = 42;
/** The smallest side of a place to tap. */
const TAP = 32;
/** The shared draft that holds the chosen animal, as `useDraft` keeps it in game.tsx. */
const DRAFT = { name: 'who', key: 'island' };

// Seat colors 0 to 2, which a game for one can't name by seat.
const SEATS = [
  [0x7a, 0xa2, 0xff],
  [0xff, 0x9a, 0x62],
  [0x5f, 0xcf, 0x95],
];
const HUES = ['blue', 'orange', 'green'];
const tint = (seat: number, share: number): Hex =>
  `#${SEATS[seat]
    .map((c) =>
      Math.round(255 - (255 - c) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

const LAND_ART = ['pond', 'woods', 'hill'];
const LAND_ALSO = [
  ['water', 'lake'],
  ['forest', 'trees', 'wood'],
  ['mountain', 'hills'],
];
const ALSO: Record<string, string[]> = { turtle: ['tortoise'], rabbit: ['bunny', 'hare'] };
const r1 = (n: number) => Math.round(n * 10) / 10;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const land = (l: number) => LANDS[l].toLowerCase();
const parcels = (n: number) => `${n} parcel${n === 1 ? '' : 's'}`;
const taste = (a: number) =>
  `gets ${worth(a, ANIMALS[a].loves)} for ${land(ANIMALS[a].loves)} and ${worth(a, ANIMALS[a].likes)} for ${land(ANIMALS[a].likes)}`;

/** The island's outlines, worked out once for each island. */
let kept:
  | { id: string; map: ReturnType<typeof regionMap>; drawn: ReturnType<typeof soften> }
  | undefined;
function islandOf(s: Seen) {
  const id = `${s.way}:${s.points.join(';')}`;
  if (kept?.id !== id) {
    const map = mirrorMap(regionMap(s.points), s.way);
    kept = { id, map, drawn: soften(map, 3, 2.5) };
  }
  return kept;
}

const same = (p: Point, q: Point) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) < 0.01;
/** Joins lines that meet end to end, so fewer shapes draw them. */
function chain(lines: Point[][]): Point[][] {
  const rest = lines.slice();
  const out: Point[][] = [];
  while (rest.length) {
    let line = rest.pop()!;
    for (let k = 0; k < rest.length; k++) {
      const o = rest[k];
      const [a, b] = [line[0], line[line.length - 1]];
      const [c, d] = [o[0], o[o.length - 1]];
      if (same(b, c)) line = [...line, ...o.slice(1)];
      else if (same(b, d)) line = [...line, ...o.slice(0, -1).reverse()];
      else if (same(a, d)) line = [...o.slice(0, -1), ...line];
      else if (same(a, c)) line = [...o.slice(1).reverse(), ...line];
      else continue;
      rest.splice(k, 1);
      k = -1;
    }
    out.push(line);
  }
  return out;
}

const WAYS = [
  'to the right',
  'down right',
  'below',
  'down left',
  'to the left',
  'up left',
  'above',
  'up right',
];

/** Names each parcel by where it lies from parcel `from`, such as "woods up left". */
function placesFrom(s: Island, at: Point[], from: number): string[] {
  const off = at.map(([x, y]) => [x - at[from][0], y - at[from][1]]);
  const far = off.map(([x, y]) => Math.hypot(x, y));
  const way = off.map(([x, y]) => WAYS[(Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8]);
  return at.map((_, i) => {
    const twins = at
      .map((_, j) => j)
      .filter((j) => s.land[j] === s.land[i] && way[j] === way[i] && !s.homes.includes(j))
      .sort((a, b) => far[a] - far[b] || a - b);
    const n = twins.indexOf(i);
    const which =
      twins.length < 2 || n < 0
        ? ''
        : n === 0
          ? 'near '
          : n === twins.length - 1
            ? 'far '
            : twins.length === 3
              ? 'middle '
              : `${['second', 'third'][n - 1] ?? `number ${n + 1}`} `;
    return `${which}${land(s.land[i])} ${way[i]}`;
  });
}

/** The badge that holds what a parcel is worth. Each animal's has a shape of its own. */
function badge(
  out: MiniShape[],
  x: number,
  y: number,
  r: number,
  v: number | null,
  holder: number,
) {
  const paint = {
    fill: (v === LOVE || v === null ? 'ink' : 'paper') as MiniPaint,
    line: (v === 0 && holder === NOBODY ? 'faint' : 'ink') as MiniPaint,
    width: 1.5,
  };
  [x, y, r] = [r1(x), r1(y), r1(r)];
  if (holder === 1)
    out.push({ rect: [r1(x - r), r1(y - r), r1(2 * r), r1(2 * r), r1(r * 0.36)], ...paint });
  else if (holder === 2) {
    // A leaf: round at the top left and bottom right, nearly square elsewhere.
    const path: number[] = [];
    const corner = (cx: number, cy: number, c: number, from: number) => {
      for (let q = 0; q <= (c > r / 2 ? 4 : 1); q++) {
        const a = ((from + (q * 90) / (c > r / 2 ? 4 : 1)) * Math.PI) / 180;
        path.push(r1(cx + c * Math.cos(a)), r1(cy + c * Math.sin(a)));
      }
    };
    const t = r * 0.16;
    corner(x, y, r, 180);
    corner(x + r - t, y - r + t, t, 270);
    corner(x, y, r, 0);
    corner(x - r + t, y + r - t, t, 90);
    out.push({ path, closed: true, ...paint });
  } else out.push({ circle: [x, y, r], ...paint });
  if (v !== null)
    out.push({
      text: String(v),
      at: [x, y],
      size: r1(r * 1.3),
      fill: v === LOVE ? 'paper' : v === 0 ? 'muted' : 'ink',
    });
}

export default defineMini<Seen>({
  accent: 'stone',
  lines: 0,
  watch: false,
  things: {
    duck: { label: 'duck' },
    turtle: { label: 'turtle', aliases: ['tortoise'] },
    bear: { label: 'bear' },
    fox: { label: 'fox' },
    goat: { label: 'goat' },
    rabbit: { label: 'rabbit', aliases: ['bunny', 'hare'] },
    give: { icon: 'place', aliases: ['give', 'share', 'assign', 'claim'] },
    take: { icon: 'swap', aliases: ['take over', 'trade', 'steal'] },
    free: { icon: 'discard', aliases: ['release', 'unassign', 'give back'] },
    pick: { icon: 'choose', aliases: ['switch to', 'select', 'choose'] },
  },
  view(s, ctx) {
    const { own } = s;
    const live = ctx.myTurn && !ctx.watching && !ctx.result && !s.best;
    const who = ctx.draft === 1 || ctx.draft === 2 ? ctx.draft : 0;
    const seats = seatsFor(s.cast);
    const sums = totals(s, own);
    const low = Math.min(...sums);
    const high = Math.max(...sums);
    const open = left(own);
    const fresh = open === own.length - 3;
    const name = (k: number) => ANIMALS[s.cast[k]].name.toLowerCase();
    const least = (k: number) => sums[k] === low && low < high;
    const face = (k: number): MiniArt => {
      if (fresh) return name(k);
      if (least(k)) return `sad-${name(k)}`;
      return sums[k] > low || !open ? `happy-${name(k)}` : name(k);
    };
    const held = (k: number) => own.filter((o) => o === k).length;
    const about = (k: number): MiniA11y['about'] => [
      live && k === who && 'chosen',
      least(k) && 'least pleased',
      taste(s.cast[k]),
      `holds ${parcels(held(k))} in ${HUES[seats[k]]}`,
    ];

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];
    const pick = (k: number, to: string): MiniTap => ({
      to,
      draft: k,
      ...(ctx.voice ? { quick: true } : {}),
      news: `Giving land to the ${name(k)}, who ${taste(s.cast[k])}`,
      a11y: {
        label: `Pick the ${name(k)}`,
        thing: 'pick',
        value: sums[k],
        about: to === `scene:${name(k)}` ? [] : [`the ${name(k)} has ${sums[k]}`],
      },
    });

    // The three animals and their totals.
    // Once all is shared the tiles make room for Finish, so the island holds still.
    const done = live && !open;
    const gap = done ? 4 : 6;
    const fw = done ? 70 : 0;
    const tw = (W - fw - 2 * gap) / 3;
    s.cast.forEach((_, k) => {
      const x = r1(k * (tw + gap));
      const on = live && k === who;
      const r: Box = [x + 1, 1, r1(tw - 2), HEAD - 6];
      if (on) shapes.push({ rect: [r[0], r[1] + 3, r[2], r[3], 9], fill: 'ink' });
      shapes.push({
        rect: [...r, 9],
        fill: tint(seats[k], on || !live ? 1 : 0.45),
        line: 'ink',
        width: on ? 2.4 : 1.6,
      });
      const cy = r[1] + r[3] / 2;
      if (done) {
        shapes.push({ art: face(k), at: [r1(x + 21), cy], size: 30 });
        shapes.push({ text: String(sums[k]), at: [r1(x + 52), cy], size: 18 });
      } else {
        shapes.push({ art: face(k), at: [r1(x + 24), cy], size: 32 });
        shapes.push({ text: String(sums[k]), at: [r1(x + 58), cy], size: 20 });
        badge(shapes, x + tw - 13, cy, 4, null, k);
      }
      spots.push({
        id: name(k),
        r,
        label: `${cap(name(k))}, ${sums[k]}`,
        a11y: { label: `${cap(name(k))}, ${sums[k]}`, value: sums[k], about: about(k) },
      });
      if (live && !on) moves.push(pick(k, `scene:${name(k)}`));
    });

    // The island.
    const { map, drawn } = islandOf(s);
    const [l, t, mw, mh] = drawn.box;
    const top = HEAD + 2;
    const k = Math.min(W / mw, (H - top) / mh);
    const ox = (W - mw * k) / 2;
    const oy = top + (H - top - mh * k) / 2;
    const X = (x: number) => r1(ox + (x - l) * k);
    const Y = (y: number) => r1(oy + (y - t) * k);
    const path = (line: readonly Point[]) => line.flatMap(([x, y]) => [X(x), Y(y)]);
    const at = map.regions.map(({ center: [x, y] }): Point => [X(x), Y(y)]);
    const from = live ? who : 0;
    const names = placesFrom(s, at, s.homes[from]);
    const can = (i: number) => live && own[i] !== who && reaches(s, own, who, i);

    // By voice each parcel keeps one number, counted in reading order.
    const voice = live && !!ctx.voice;
    const number = new Map<number, number>();
    const things: MiniTableThing[] = [];
    const share = (v: number, most: number) =>
      Math.max(0, Math.min(100, Math.round((v / most) * 100)));
    if (voice) {
      at.map((_, i) => i)
        .filter((i) => !s.homes.includes(i))
        .sort(
          (a, b) => Math.round(at[a][1] / 40) - Math.round(at[b][1] / 40) || at[a][0] - at[b][0],
        )
        .forEach((i, n) => {
          number.set(i, n + 1);
        });
      for (let o = 0; o < 3; o++)
        things.push({
          at: o,
          name: name(o),
          ...(ALSO[name(o)] ? { also: ALSO[name(o)] } : {}),
          find: name(o),
          ...(o === who ? { on: true as const } : {}),
        });
    }

    const coast = chain(drawn.sides.filter((e) => e.b < 0).map((e) => e.line));
    for (const c of coast) shapes.push({ path: path(c), line: 'soft', width: r1(5 * k) });
    drawn.shapes.forEach((o, i) => {
      shapes.push({
        path: path(o),
        closed: true,
        fill: own[i] >= 0 ? tint(seats[own[i]], 0.62) : can(i) ? tint(seats[who], 0.22) : 'paper',
      });
    });
    const inner = drawn.sides.filter((e) => e.b >= 0);
    for (const c of chain(inner.filter((e) => own[e.a] === own[e.b]).map((e) => e.line)))
      shapes.push({ path: path(c), line: '#9a9aa3', width: 1 });
    for (const c of chain(
      drawn.sides.filter((e) => e.b < 0 || own[e.a] !== own[e.b]).map((e) => e.line),
    ))
      shapes.push({ path: path(c), line: 'ink', width: 2.2 });

    at.forEach(([x, y], i) => {
      const home = s.homes.indexOf(i);
      const holder = own[i];
      // Outside play each parcel shows what its holder gets.
      const judge = live ? who : holder;
      const v = judge === NOBODY ? null : value(s, judge, i);
      const z = Math.min(map.regions[i].room, drawn.room * 1.25) * 2.05 * k;
      const b = Math.max(8, z * 0.18);
      if (home >= 0) {
        const c = Math.max(7, b * 0.88);
        shapes.push({ art: face(home), at: [x, r1(y - z * 0.16)], size: r1(z * 0.76) });
        const cy = r1(y + z * 0.32);
        const g = c * 2.3;
        const cw = g + c * 2 + 6;
        shapes.push({
          rect: [r1(x - cw / 2), r1(cy - c - 1.5), r1(cw), r1(c * 2 + 3), r1(c + 1.5)],
          fill: 'paper',
          line: 'ink',
          width: 1.5,
        });
        shapes.push({
          art: LAND_ART[s.land[i]],
          at: [r1(x - cw / 2 + 3 + g / 2), cy],
          size: r1(g),
        });
        badge(shapes, x + cw / 2 - c - 1, cy, c, v, holder);
      } else if (v === null)
        shapes.push({ art: LAND_ART[s.land[i]], at: [x, y], size: r1(z * 0.7) });
      else {
        shapes.push({ art: LAND_ART[s.land[i]], at: [x, r1(y - z * 0.17)], size: r1(z * 0.7) });
        badge(shapes, x, y + z * 0.3, b, v, holder);
      }

      // Room to tap, short of the neighbors' places.
      let near = Infinity;
      for (const [j, [qx, qy]] of at.entries())
        if (j !== i) near = Math.min(near, Math.max(Math.abs(qx - x), Math.abs(qy - y)));
      const side = r1(Math.max(TAP, Math.min(near, z * 1.3)));
      const id = `p${i}`;
      const to = `scene:${id}`;
      const label = home >= 0 ? `${cap(name(home))}'s home` : cap(names[i]);
      spots.push({
        id,
        r: [r1(x - side / 2), r1(y - side / 2), side, side],
        label,
        round: true,
        a11y: {
          label,
          value: v ?? undefined,
          about: [
            home < 0
              ? holder === NOBODY
                ? 'free'
                : `held by the ${name(holder)}`
              : `${land(s.land[i])} parcel`,
            v !== null && `worth ${v} to the ${name(judge)}`,
            can(i) && 'in reach',
            live &&
              home < 0 &&
              `worth ${[0, 1, 2]
                .filter((o) => o !== who)
                .map((o) => `${value(s, o, i)} to the ${name(o)}`)
                .join(' and ')}`,
          ],
        },
      });
      if (!live) return;
      const next = give(s, own, who, i);
      if (voice) {
        const held =
          home >= 0 ? `, ${name(home)}'s home` : holder !== NOBODY ? `, ${name(holder)}'s` : '';
        const n = number.get(i);
        things.push({
          at: spots.length - 1,
          find: `${LANDS[s.land[i]]}${held}, worth ${v}${can(i) ? ', in reach' : ''}`,
          xy: [share(x, W), share(y, H)],
          ...(n ? { n, name: land(s.land[i]), also: [names[i], ...LAND_ALSO[s.land[i]]] } : {}),
        });
        // Any animal may be given land in reach without being picked first.
        for (let o = 0; o < 3; o++)
          if (n && o !== who && holder !== o && reaches(s, own, o, i))
            moves.push({
              from: `scene:${name(o)}`,
              to,
              move: ['give', [[o, i]]],
              a11y: {
                label: `Give the ${name(o)} parcel ${n}`,
                thing: 'give',
                value: value(s, o, i),
                about: [`${land(s.land[i])} worth ${value(s, o, i)} to the ${name(o)}`],
              },
            });
        if (typeof next === 'string') return;
      }
      if (typeof next === 'string') {
        // As in the full game, land out of reach picks the animal that holds it.
        if (holder !== NOBODY && holder !== who) moves.push(pick(holder, to));
        return;
      }
      const after = totals(s, next);
      const cut = next.filter((o, j) => j !== i && o === NOBODY && own[j] !== NOBODY).length;
      const me = name(who);
      const what = voice ? `parcel ${number.get(i)}` : `the ${names[i]}`;
      const now = Math.min(...after);
      const facts = [
        voice && `${names[i]}, worth ${v}`,
        `${me} goes from ${sums[who]} to ${after[who]}`,
        holder !== NOBODY &&
          holder !== who &&
          `${name(holder)} goes from ${sums[holder]} to ${after[holder]}`,
        cut > 0 && `frees ${parcels(cut)} cut off from home`,
        now !== low ? `score goes from ${low} to ${now}` : `score stays ${low}`,
      ];
      const move: MiniTap['move'] = ['give', [[who, i]]];
      const [said, thing] =
        holder === who
          ? [`Free ${what}`, 'free']
          : holder === NOBODY
            ? [`Give the ${me} ${what}`, 'give']
            : [`Take ${what} from the ${name(holder)}`, 'take'];
      moves.push({ to, move, a11y: { label: said, thing, value: v!, about: facts } });
    });

    if (live) {
      if (done) {
        const r: Box = [W - fw + gap + 1, 1, fw - gap - 2, HEAD - 6];
        shapes.push(
          { rect: [r[0], r[1] + 3, r[2], r[3], 9], fill: 'ink' },
          { rect: [...r, 9], fill: 'hold', line: 'ink', width: 2 },
          { text: 'Finish', at: [r1(r[0] + r[2] / 2), r[1] + r[3] / 2], size: 16 },
        );
        spots.push({ id: 'finish', r, label: `Finish with ${low}` });
        moves.push({
          to: 'scene:finish',
          move: ['finish'],
          a11y: {
            label: `Finish with ${low}`,
            icon: 'score',
            value: low,
            about: ['ends the game with this split'],
          },
        });
      }
      if (s.past.length)
        moves.push({
          to: 'menu',
          label: 'Undo',
          move: ['give', ['undo']],
          a11y: { label: 'Undo', icon: 'undo', aliases: ['go back'] },
        });
      if (!fresh)
        moves.push({
          to: 'menu',
          label: 'Clear',
          move: ['give', ['clear']],
          a11y: {
            label: 'Clear',
            icon: 'undo',
            about: ['frees every parcel but the homes'],
            aliases: ['clear all', 'start over', 'reset'],
          },
        });
    }

    const tally = [0, 1, 2].map((o) => `${name(o)} ${sums[o]}`).join(', ');
    const me = name(who);
    const stuck = live && !own.some((_, i) => can(i));
    const prompt = !live
      ? ''
      : !open
        ? 'All shared'
        : stuck
          ? 'Pick another animal'
          : fresh
            ? `Share with the ${me}`
            : `${open} left to share`;
    const best = s.best ? score(s, s.best) : null;
    return {
      ...(live ? { draft: DRAFT } : {}),
      ...(voice
        ? {
            cues: {
              table: {
                things,
                noun: 'parcel',
                either: true,
                place: 'inside' as const,
                verbs: {
                  free: ['release', 'unassign', 'remove', 'give back', 'take back', 'drop'],
                  pick: ['switch to', 'select', 'choose'],
                },
              },
            },
          }
        : {}),
      prompt,
      score: s.best ? undefined : `${low} ${low === 1 ? 'pt' : 'pts'}`,
      a11y: {
        label:
          best !== null
            ? `Final totals: ${tally}. The best split scores ${best}.`
            : `${open ? `${parcels(open)} left to share` : 'Every parcel is shared'}. Totals: ${tally}.${live ? ` Giving land to the ${me}.` : ''}`,
        about: [
          'the score is the lowest of the three totals',
          live && `the ${me} ${taste(s.cast[who])}`,
          best === null && `places are named from the ${name(from)}'s home`,
          live && stuck && open > 0 && `the ${me} has no more land in reach`,
        ],
      },
      parts: [
        {
          a11y: 'Animals and the island',
          // The animals sit above the island, so places are named here.
          directions: false,
          scene: { width: W, height: H, accent: 'stone', shapes, spots },
        },
      ],
      moves,
    };
  },
});
