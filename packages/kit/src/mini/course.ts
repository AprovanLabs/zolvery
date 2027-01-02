// Mini views and summaries of races run by `courseRace`.
import type { Move, Seat } from '../api';
import {
  COURSE_BASE,
  type CourseLayout,
  type CourseMove,
  courseCell,
  courseCells,
  courseFacing,
  courseLinks,
  courseWhere,
  turnCourse,
} from '../play/course';
import {
  type CourseLast,
  type CourseRace,
  type CourseState,
  type CourseWords,
  courseArgs,
  courseMany,
} from '../play/courserace';
import type { Faces } from '../play/dice';
import type { Sketch, SketchCell, Summary, SummaryContext } from '../summary';
import type { Link } from '../ui/points';
import { miniRace } from './helpers';
import { factLine, type MiniRaceMove } from './racefacts';
import type {
  MiniA11y,
  MiniArt,
  MiniChoice,
  MiniContext,
  MiniDice,
  MiniMark,
  MiniMove,
  MiniPart,
  MiniPiece,
  MiniPlace,
  MiniTap,
  MiniTone,
  MiniView,
} from './types';

export interface MiniCourseOptions {
  layout: CourseLayout;
  /** Quarter turns clockwise, or `face` to bring the player's first square to the bottom. */
  turn?: number | 'face';
  look?: 'tiles' | 'dots' | 'none';
  links?: readonly Link[];
  /** How a square looks, and what it means in words. */
  spot?(
    square: number,
  ): { tint?: MiniTone; art?: MiniArt; mark?: MiniMark; says?: string; thing?: string } | undefined;
  /** Draws the pieces in a cell. */
  piece?(seat: Seat, count: number): MiniPiece;
  /** Changes a cell before it is shown. */
  cell?(i: number, cell: MiniPlace): MiniPlace | undefined;
  faces?: Faces;
  dice?: Omit<MiniDice, 'race'>;
  /** The word for throwing. Defaults to `roll`. */
  verb?: 'roll' | 'throw';
  /** What the dice are called. */
  diceName?: string;
  words?: CourseWords;
  /** Names a square in the middle of a sentence, such as "the gate". */
  name?(square: number): string;
  /** The cells a move starts and ends on, for moves of your own. */
  ends?(m: CourseMove): [from: number, to: number] | undefined;
  /** Words of your own for a move. `short` goes on a button. */
  tell?(m: CourseMove): (MiniA11y & { short?: string; mark?: MiniMark }) | undefined;
  /** More facts about a move. */
  about?(m: CourseMove): MiniA11y['about'];
  /** A sentence about the latest move. */
  news?(last: CourseLast): string | undefined;
  /** Facts about where the game stands, such as how to win. */
  goal?: MiniA11y['about'];
  /** Offers moves as buttons under the board. On by default when the board is too fine to tap. */
  buttons?: boolean;
  /** More moves, offered in the menu. */
  extra?: MiniMove[];
  /** What the scores count. Defaults to `home`. */
  unit?: string;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const whose = (seat: Seat) => `{${seat}'s}`;
const cut = (t: string, most: number) => (t.length <= most ? t : `${t.slice(0, most - 1)}…`);

/** Whether the places of a layout are large enough to tap in the usual room. */
function tappable(l: CourseLayout): boolean {
  let gap = 1.5;
  for (let a = 0; a < l.at.length; a++)
    for (let b = a + 1; b < l.at.length; b++) {
      const d = Math.hypot(l.at[a][0] - l.at[b][0], l.at[a][1] - l.at[b][1]);
      if (d > 0.05 && d < gap) gap = d;
    }
  return Math.min(290 / l.width, 200 / l.height) * gap >= 28;
}

/**
 * The whole mini view of a race run by `courseRace`: board, dice, prompt, and
 * moves. Moves take one tap where they can. On a watch, and on a board too
 * fine to tap, they are buttons.
 */
export function miniCourse<S extends CourseState>(
  race: CourseRace<S>,
  s: S,
  ctx: MiniContext,
  o: MiniCourseOptions,
): MiniView & { parts: MiniPart[]; moves: MiniMove[] } {
  const c = race.course(s);
  const w = o.words ?? {};
  const one = w.one ?? 'piece';
  const word = w.square ?? 'square';
  const many = (n: number) => courseMany(n, w);
  const face = (n: number) => w.face?.(n) ?? String(n);
  const seatOf = (owner: number) => race.seat(s, owner);
  const me = ctx.me;
  const viewer = race.who(s, me)[0] ?? 0;
  const l = turnCourse(
    o.layout,
    o.turn === 'face' ? courseFacing(o.layout, c.routes[viewer][0]) : (o.turn ?? 0),
  );
  const ends = (m: CourseMove) =>
    o.ends?.(m) ?? [courseCell(c, l, m.owner, m.from), courseCell(c, l, m.owner, m.to)];
  const done = (m: CourseMove) => !c.loops && !o.ends?.(m) && m.to >= c.end(m.owner);
  const enters = (m: CourseMove) => !o.ends?.(m) && m.from === COURSE_BASE;

  const step = (sq: number): [owner: number, k: number] => {
    const k = c.routes[viewer].indexOf(sq);
    if (k >= 0) return [viewer, k];
    for (let i = 0; i < c.owners; i++) {
      const j = c.routes[i].indexOf(sq);
      if (j >= 0) return [i, j];
    }
    return [viewer, sq];
  };
  const nameOf = (sq: number) => {
    if (o.name) return o.name(sq);
    const [owner, k] = step(sq);
    return owner === viewer ? `${word} ${k + 1}` : `${whose(seatOf(owner))} ${word} ${k + 1}`;
  };
  const brief = (sq: number) => String(step(sq)[1] + 1);
  const held = (owner: number, n: number) => `${whose(seatOf(owner))} ${n === 1 ? one : many(n)}`;

  const live = ctx.myTurn && !ctx.result && s.dice.length > 0;
  const all = live ? race.moves(s) : [];
  const ways = all.map((m) => {
    const [from, to] = ends(m);
    return { m, from, to };
  });
  const small = ctx.room === 'watch';
  // Voice control names both ends of a move on the board, however fine it is.
  const spoken = !!ctx.voice;
  const buttons = !spoken && (small || (o.buttons ?? !tappable(l)));
  const left = race.split ? s.dice.filter((_, i) => !s.spent[i]) : s.dice;
  const piles = courseCells(c, l, s.at);
  const last = ctx.result ? null : s.last;
  const lastEnd = last ? ends(last)[1] : -1;
  const mover = race.side(s, s.turn);

  const meaning = (i: number, says?: string) => {
    if (says !== undefined || !c.isSafe(i)) return says;
    const [owner, k] = step(i);
    return c.inLane(owner, k) ? 'home lane' : 'safe';
  };
  const cells = l.at.map((_, i): MiniPlace => {
    const rank = (j: number) => (c.side(c.owner(j)) === mover ? 1 : 0);
    const here = piles[i].slice().sort((a, b) => rank(a) - rank(b));
    const n = here.length;
    const top = n ? seatOf(c.owner(here[n - 1])) : -1;
    const piece: MiniPiece | undefined = n ? (o.piece?.(top, n) ?? { seat: top }) : undefined;
    let cell: MiniPlace;
    const where = courseWhere(l, i);
    if (where === 'track') {
      const spot = o.spot?.(i);
      const safe = c.isSafe(i);
      const says = meaning(i, spot?.says);
      const owners = [...new Set(here.map((j) => c.owner(j)))];
      const who = owners.map((x) => held(x, here.filter((j) => c.owner(j) === x).length));
      const aimed = buttons && ways.some((x) => x.to === i);
      cell = {
        tint: aimed ? 'hold' : (spot?.tint ?? (safe && !spot ? 'accent' : undefined)),
        art: spot?.art,
        piece: piece ?? (spot?.mark ? { mark: spot.mark } : undefined),
        faint: (!n && !!spot?.mark) || undefined,
        count: n > 1 ? n : undefined,
        last: i === lastEnd || undefined,
        a11y: {
          // Bare places are called empty for voice control, which then reads only the rest.
          label: cut(
            [cap(nameOf(i)), says, ...who, spoken && !n && 'empty'].filter(Boolean).join(', '),
            80,
          ),
          thing: spot?.thing,
          about: [aimed && 'you can move here'],
        },
      };
    } else if (where === 'base') {
      cell = {
        bare: true,
        piece: piece ?? { mark: 'ring' },
        faint: !n || undefined,
        count: n || undefined,
        a11y: `${whose(seatOf(l.bases.indexOf(i)))} ${w.base ?? 'base'}, ${n} waiting`,
      };
    } else {
      const owners = l.homes.flatMap((h, x) => (h === i ? [x] : []));
      cell = {
        bare: true,
        piece: owners.length === 1 && piece ? piece : { mark: 'flag' },
        count: owners.length === 1 && n ? n : undefined,
        a11y: owners.length === 1 ? `${whose(seatOf(owners[0]))} home, ${n} finished` : 'Home',
      };
    }
    return o.cell?.(i, cell) ?? cell;
  });

  const simple = ways.every((a, i) => ways.every((b, j) => i === j || a.from !== b.from));
  const items: MiniChoice[] = [];
  // Beside a board there is room for one row of buttons. Crowded turns group
  // moves by the piece that makes them, and each group opens a menu.
  const grouped = buttons && !small && ways.length > 3;
  const sources = [
    ...new Set(
      ways
        .slice()
        .sort((a, b) => a.m.from - b.m.from)
        .map((x) => x.from),
    ),
  ];
  const slot = (from: number) => {
    const k = sources.indexOf(from);
    return sources.length <= 3 ? k : Math.floor((k * 3) / sources.length);
  };
  const groups = grouped ? Math.max(...sources.map(slot)) + 1 : 0;
  const inGroup = (g: number) => ways.filter((x) => slot(x.from) === g);
  for (let g = 0; g < groups; g++) {
    const of = inGroup(g);
    const names = sources
      .filter((f) => slot(f) === g)
      .map((f) => (courseWhere(l, f) === 'base' ? (w.enter ?? 'Enter') : brief(f)));
    items.push({
      label: cut(
        names.length > 1
          ? `${names[0]}–${names[names.length - 1]}`
          : courseWhere(l, of[0].from) === 'base'
            ? names[0]
            : `From ${names[0]}`,
        40,
      ),
      mark: of.some((x) => x.m.hit.length) ? 'cross' : undefined,
    });
  }
  const used = new Set<string>();
  const saysAt = (i: number) =>
    i >= 0 && courseWhere(l, i) === 'track' ? meaning(i, o.spot?.(i)?.says) : undefined;
  const named = (t: string) =>
    t === 'safe' ? `a safe ${word}` : /^(your|\{)/.test(t) ? t : `the ${t}`;
  // A fact every move shares tells none of them apart.
  const given = spoken
    ? ways.map(({ m }) => (o.about?.(m) ?? []).filter((f): f is string => !!f))
    : [];
  const extra = given.map((l) =>
    ways.length > 1 ? l.filter((f) => !given.every((x) => x.includes(f))) : l,
  );
  const taps: (MiniTap &
    MiniRaceMove & { to: number | string; move: Move; hits?: boolean; ends?: [number, number] })[] =
    ways.map(({ m, from, to }, k) => {
      const hit = m.hit.length > 0;
      const home = done(m);
      const enter = enters(m);
      const join = m.joins > 0 && c.stacks;
      const own = o.tell?.(m);
      const { short, mark, ...said } = own ?? {};
      const what = m.size > 1 ? `stack of ${m.size}` : one;
      const a = courseWhere(l, from) === 'track' ? nameOf(from) : (w.base ?? 'base');
      const b = to >= 0 && courseWhere(l, to) === 'track' ? nameOf(to) : 'home';
      const tail = hit ? ' and capture' : join ? ' and stack' : '';
      let label =
        said.label ??
        (enter
          ? `${w.enter ?? 'Enter'} ${one} on ${b}${tail}`
          : home
            ? `Bring ${what} on ${a} home`
            : `Move ${what} on ${a} to ${b}${tail}`);
      if (used.has(label.toLowerCase())) label = `${label} with ${face(m.by)}`;
      used.add(label.toLowerCase());
      const twin = ways.some((x) => x.m !== m && x.from === from && x.to === to);
      let text =
        short ??
        `${enter ? (w.enter ?? 'Enter') : `${m.size > 1 ? `${m.size}× ` : ''}${brief(from)}`} to ${home ? 'home' : brief(to)}`;
      if (used.has(`#${text}`)) text = `${text} (${face(m.by)})`;
      used.add(`#${text}`);
      const sign: MiniMark | undefined =
        mark ??
        (hit ? 'cross' : home ? 'flag' : join ? 'plus' : m.to !== m.land ? 'star' : undefined);
      const facts = [
        hit && `captures ${held(c.owner(m.hit[0]), m.hit.length)}`,
        join && `makes a stack of ${m.size + m.joins}`,
        home && `brings ${many(m.size)} home`,
        ...(said.about ?? []),
        ...(o.about?.(m) ?? []),
      ].filter(Boolean);
      const a11y: MiniA11y = {
        icon: hit ? 'attack' : home ? 'score' : 'move',
        value: hit ? m.hit.length : undefined,
        ...said,
        label: cut(label, 80),
        about: facts.slice(0, 4),
      };
      const base = {
        move: ['move', courseArgs(m)] as Move,
        step: c.loops || o.ends?.(m) ? undefined : m.from,
        hits: hit,
        a11y,
      };
      if (spoken) {
        const here = enter ? 1 : (piles[from] ?? []).filter((j) => c.owner(j) === m.owner).length;
        const [was, will] = [saysAt(from), saysAt(to)];
        const sum =
          race.split && left.length === 2 && !left.includes(m.by) && m.by === left[0] + left[1];
        const group =
          m.size > 1
            ? `moves ${m.size === 2 ? 'both' : `all ${m.size}`} together, keeps the stack whole`
            : here > 1 && c.stacks && `splits the stack, moves just one ${one} from it`;
        const place =
          was === will
            ? was && `stays on ${named(was)}`
            : factLine([was && `leaves ${named(was)}`, will && `goes to ${named(will)}`]);
        return {
          ...base,
          to: to >= 0 ? to : from,
          ends: from >= 0 && to >= 0 ? [from, to] : undefined,
          enters: enter,
          // Some races let a piece enter with a count no die shows.
          by: race.split && (sum || left.includes(m.by)) ? m.by : undefined,
          both: sum ? left : undefined,
          a11y: {
            ...a11y,
            about: [
              group,
              hit && `captures ${held(c.owner(m.hit[0]), m.hit.length)}`,
              join && `makes a stack of ${m.size + m.joins}`,
              home && `brings ${many(m.size)} home, finishes`,
              place,
              factLine([...(said.about ?? []), ...extra[k]]),
            ],
          },
        };
      }
      if (grouped) {
        const g = slot(from);
        const alone = inGroup(g).length === 1;
        if (alone) items[g] = { label: cut(text, 40), mark: sign };
        return {
          ...base,
          to: `go:${g}`,
          label: alone ? undefined : cut(text, 40),
          mark: alone ? undefined : sign,
        };
      }
      if (buttons) {
        items.push({ label: cut(text, 40), mark: sign });
        return { ...base, to: `go:${k}` };
      }
      if (!simple)
        return {
          ...base,
          from,
          to,
          ask: twin ? ['Choose where to go', 'Choose how to move'] : 'Choose where to go',
          label: twin
            ? cut(
                `${short ?? (m.size > 1 ? `All ${m.size}` : `One ${one}`)} with ${face(m.by)}`,
                40,
              )
            : undefined,
        };
      const shared = ways.some((x) => x.m !== m && x.to === to);
      return { ...base, to: shared || piles[to].length ? from : to };
    });

  const again = race.again(s) && s.turn === me;
  let told = '';
  if (last) {
    const own = o.news?.(last);
    if (own !== undefined) told = own;
    else if (last.hit.length)
      told = `{${last.seat}} captured ${held(last.victim, last.hit.length)}.`;
    else if (done(last)) told = `{${last.seat}} brought ${many(last.size)} home.`;
  }
  const view = miniRace(s, ctx, {
    names: { one, face },
    faces: o.faces,
    most: o.dice?.most,
    total: race.count,
    moves: taps,
    lead: again ? `Extra ${o.verb ?? 'roll'}.` : told,
  });
  const shown = (view.parts[0] as { dice: MiniDice }).dice;
  const dice: MiniPart = {
    a11y: o.diceName ?? 'Dice',
    dice: {
      ...shown,
      ...(race.split && {
        total: false,
        dim: s.spent.flatMap((x, i) => (x ? [i] : [])),
      }),
      ...o.dice,
    },
  };
  let prompt = view.prompt ?? '';
  let short = view.brief;
  if (live) {
    const ask =
      race.split && left.length > 1
        ? `Play ${left.map(face).join(' and ')}`
        : `Move ${face(race.split ? left[0] : race.count(s.dice))}`;
    const passed = s.passed.filter((t) => t.seat === me).pop();
    const lead = s.spent.length
      ? ''
      : again
        ? `Extra ${o.verb ?? 'roll'}.`
        : passed
          ? `No move for ${race.split ? passed.dice.map(face).join(' and ') : face(race.count(passed.dice))}.`
          : told;
    prompt = cut(lead ? `${lead} ${ask}` : ask, 140);
    short = again ? `Extra ${o.verb ?? 'roll'}. ${ask}` : ask;
  } else prompt = cut(told, 140);

  const look = o.look ?? 'tiles';
  const board: MiniPart = {
    a11y: 'Board',
    track: {
      places: { width: l.width, height: l.height, at: l.at },
      cells,
      links: o.links ?? (look === 'dots' ? courseLinks(c) : []),
      look,
      upright: true,
    },
    // A course winds, so where a piece is drawn says little about its progress.
    ...(spoken ? { directions: false as const } : {}),
  };
  const list: MiniPart = {
    id: 'go',
    a11y: 'Moves',
    choices: {
      items,
      cols: small ? 1 : Math.max(1, items.length),
      look: small ? undefined : 'chips',
      most: small ? undefined : 3,
    },
  };

  const scores = race.scores(s);
  const unit = o.unit ?? (c.loops ? 'left' : 'home');
  const standing: string[] = [];
  const seen: number[] = [];
  for (let k = 0; k < s.seats; k++) {
    const seat = (me + k) % s.seats;
    const side = race.side(s, seat);
    if (seen.includes(side)) continue;
    seen.push(side);
    let waiting = 0;
    if (c.start === COURSE_BASE)
      for (let x = 0; x < c.owners; x++) if (c.side(x) === side) waiting += c.waiting(s.at, x);
    standing.push(
      `{${seat}} {${seat}:have|has} ${scores[seat]} ${unit}${waiting ? ` and ${waiting} waiting` : ''}`,
    );
  }
  const state = standing.join(', ');

  return {
    prompt: ctx.result ? undefined : prompt,
    ...(short && short.length <= 40 ? { brief: short } : {}),
    scores,
    unit,
    parts: small
      ? items.length
        ? [list]
        : [dice]
      : buttons && items.length
        ? [board, { ...dice, optional: true }, list]
        : [board, dice],
    moves: live ? [...view.moves, ...(o.extra ?? [])] : view.moves,
    a11y: {
      label: cut(`${told} ${state}.`.trim(), 200),
      about: ctx.result ? [] : (o.goal ?? []),
    },
  };
}

/**
 * Scores and a sketch of a race run by `courseRace`, for `defineSummary`.
 * Places are rounded onto a grid of cells.
 */
export function courseSummary<S extends CourseState>(
  race: CourseRace<S>,
  s: S,
  ctx: SummaryContext,
  o: {
    layout: CourseLayout;
    unit?: string;
    note?: string;
    look?: Sketch['look'];
    accent?: Sketch['accent'];
    tint?(square: number): SketchCell['tint'] | undefined;
    cell?(i: number, cell: SketchCell): SketchCell | undefined;
  },
): Summary {
  const c = race.course(s);
  const l = o.layout;
  const xs = l.at.map((p) => p[0]);
  const ys = l.at.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const k = Math.min(1, 19 / Math.max(1, Math.max(...xs) - x0, Math.max(...ys) - y0));
  const cols = Math.round((Math.max(...xs) - x0) * k) + 1;
  const rows = Math.round((Math.max(...ys) - y0) * k) + 1;
  const cells: SketchCell[] = Array.from({ length: rows * cols }, () => ({ off: true }));
  const piles = courseCells(c, l, s.at);
  const last = s.last ? courseCell(c, l, s.last.owner, s.last.to) : -1;
  l.at.forEach(([x, y], i) => {
    const here = piles[i];
    const n = here.length;
    const where = courseWhere(l, i);
    const home = where === 'home';
    const shared = home && l.homes.filter((h) => h === i).length > 1;
    const cell: SketchCell = {
      tint:
        where === 'track' ? (o.tint ? o.tint(i) : c.isSafe(i) ? 'accent' : undefined) : undefined,
      piece:
        n && !shared
          ? { seat: race.seat(s, c.owner(here[0])), label: n > 1 ? String(n) : undefined }
          : shared
            ? { shape: 'ring', tone: 'dark' }
            : undefined,
      last: (i === last && !home) || undefined,
    };
    const at = Math.round((y - y0) * k) * cols + Math.round((x - x0) * k);
    const out = o.cell?.(i, cell) ?? cell;
    if (!cells[at].piece || out.piece) cells[at] = out;
  });
  return {
    scores: race.scores(s),
    unit: o.unit ?? (c.loops ? 'left' : 'home'),
    note: ctx.result ? undefined : o.note,
    board: { rows, cols, look: o.look, accent: o.accent, cells },
  };
}
