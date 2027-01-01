import { type ComponentProps, type ReactNode, useMemo } from 'react';
import type { Outcome, Seat } from '../api';
import {
  type CourseLayout,
  type CourseMove,
  courseCell,
  courseCells,
  courseFacing,
  courseLinks,
  coursePath,
  courseWhere,
  turnCourse,
} from '../play/course';
import {
  type CourseArgs,
  type CourseLast,
  type CourseRace,
  type CourseState,
  type CourseWords,
  courseArgs,
  courseMany,
} from '../play/courserace';
import { useMatch } from '../view/context';
import { useRoom } from '../view/room';
import { useRoll } from './autoplay';
import { Button, cx, seatColor, vars } from './base';
import { Dice, usePassed } from './dice';
import { Board, Choice } from './frame';
import { type Cell, Grid, Token } from './grid';
import { useKeys } from './keys';
import type { Accent } from './pieces';
import type { Link } from './points';
import { Status } from './puzzle';
import { type SoundCue, useSound } from './sound';
import type { Material } from './sounds';
import { useDraft, useSend, useTable } from './table';
import { Tower } from './tower';
import type { Trail } from './trail';

/** How one square of a `CourseBoard` is drawn. */
export interface CourseSpot {
  /** Tints the square in this seat's color. */
  seat?: Seat;
  /** Fills the square with any CSS color. */
  fill?: string;
  /** A mark drawn on the square. */
  mark?: 'cross' | 'star' | 'ring' | 'dot' | 'diamond' | 'arrow';
  /** Turns an `arrow` mark clockwise, in degrees. 0 points right. */
  turn?: number;
  /** Draws the square larger. */
  big?: boolean;
  /** Fades the square. */
  faint?: boolean;
  /** Leaves the square undrawn. */
  bare?: boolean;
  /** Words added to the square's name, such as "shortcut". */
  says?: string;
}

/** The pieces standing in one cell of a `CourseBoard`. */
export interface CoursePile {
  cell: number;
  /** The seat on top. */
  seat: Seat;
  /** Every piece here, the top one last. */
  pieces: number[];
  /** The seat of each piece. */
  seats: Seat[];
  where: 'track' | 'base' | 'home';
  /** Degrees clockwise from pointing right, along the top piece's route. */
  heading: number;
}

type Table = ReturnType<typeof useTable>;

export interface CourseBoardProps<S extends CourseState> {
  race: CourseRace<S>;
  state: S;
  move: {
    (name: 'roll'): Promise<Outcome>;
    (name: 'move', args: CourseArgs): Promise<Outcome>;
  };
  layout: CourseLayout;
  /**
   * Quarter turns clockwise, to bring the viewer's side to the bottom. `face`
   * turns the board so the viewer's first square is at the bottom.
   */
  turn?: number | 'face';
  /** What stands above the board, usually `<Seats>`. */
  children?: ReactNode;
  /** Controls beside the dice, such as a button for a move of your own. */
  extra?: ReactNode;
  accent?: Accent;
  material?: Material;
  width?: number;
  maxCell?: number;
  className?: string;
  label?: string;
  /** `tiles` draws squares, `dots` round stops joined by lines, and `none` leaves the ground to you. */
  look?: 'tiles' | 'dots' | 'none';
  /** Lines under the squares. Defaults to every step of every route for `dots`. */
  links?: readonly Link[];
  spot?(square: number): CourseSpot | null | undefined;
  /** SVG beneath the squares. Gets the layout as turned. */
  ground?(layout: CourseLayout): ReactNode;
  /** Routes always drawn, such as shortcuts. */
  trails?: readonly Trail[];
  /** Draws the viewer's whole route faintly. */
  route?: boolean;
  /** Draws the pieces in a cell. Return undefined for the usual look. */
  piece?(pile: CoursePile): ReactNode | undefined;
  /** Changes a cell before it is drawn. */
  cell?(i: number, cell: Cell): Cell | undefined;
  /** How the dice look. */
  dice?: Omit<ComponentProps<typeof Dice>, 'race' | 'onRoll' | 'auto'>;
  words?: CourseWords;
  /** Names a square. Defaults to its number along the viewer's route. */
  name?(square: number): string;
  /** A sentence about the latest move. Return undefined for the usual one. */
  news?(last: CourseLast, table: Table): string | undefined;
  /** What to do now, in place of "Move 4." */
  prompt?(counts: number[]): string | undefined;
  /** The verb for throwing. Defaults to `roll`. */
  verb?: 'roll' | 'throw';
  /** Said when the race is over. */
  over?: string;
  sound?(last: CourseLast): SoundCue | null | undefined;
  /** Keeps room for a switch between moving one piece and a whole stack. */
  stacks?: boolean;
  /** The path a move takes, for moves of your own. */
  path?(m: CourseMove): number[] | undefined;
  /** The cells a move starts and ends on, for moves of your own. */
  ends?(m: CourseMove): [from: number, to: number] | undefined;
}

const MARKS: Record<string, string> = {
  cross: 'M-0.2-0.2 0.2 0.2M0.2-0.2-0.2 0.2',
  star: 'M0-0.27 0.08-0.1 0.26-0.08 0.13 0.05 0.16 0.23 0 0.14-0.16 0.23-0.13 0.05-0.26-0.08-0.08-0.1z',
  ring: 'M0.18 0A0.18 0.18 0 1 0-0.18 0 0.18 0.18 0 1 0 0.18 0',
  dot: 'M0.09 0A0.09 0.09 0 1 0-0.09 0 0.09 0.09 0 1 0 0.09 0',
  diamond: 'M0-0.22 0.22 0 0 0.22-0.22 0z',
  arrow: 'M-0.2 0H0.2M0.04-0.16 0.2 0 0.04 0.16',
};
const LOOKS = { tiles: 'z-course-tiles', dots: 'z-course-dots', none: 'z-course-bare' };
const KEYS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

interface Way {
  from: number;
  to: number;
  m: CourseMove;
}

/**
 * A whole race run by `courseRace`: the track, the dice, and a line saying
 * what to do. One tap moves a piece that has a single move. Otherwise the
 * player taps the piece and then where it goes.
 */
export function CourseBoard<S extends CourseState>(p: CourseBoardProps<S>) {
  const { race, state, move, words = {} } = p;
  const { result } = useMatch();
  const table = useTable();
  const send = useSend();
  const thrower = useRoll(state, () => send(() => move('roll')));
  const { turn, dice, passed } = thrower.race;
  const c = race.course(state);
  // Names count along the viewer's own route.
  const viewer = race.who(state, table.bottom)[0] ?? 0;
  const quarters = p.turn === 'face' ? courseFacing(p.layout, c.routes[viewer][0]) : (p.turn ?? 0);
  const l = useMemo(() => turnCourse(p.layout, quarters), [p.layout, quarters]);
  const look = p.look ?? 'tiles';
  const links = useMemo(
    () => p.links ?? (look === 'dots' ? courseLinks(c) : []),
    [p.links, look, c],
  );
  const [aim, setAim] = useDraft<number | null>(null);
  const [held, setHeld] = useDraft<number | null>(null);
  const [whole, setWhole] = useDraft(false, 'course');

  const one = words.one ?? 'piece';
  const many = (n: number) => courseMany(n, words);
  const face = (n: number) => words.face?.(n) ?? String(n);
  const seatOf = (o: number) => race.seat(state, o);
  const now = race.now(state);
  const live = table.active && dice.length > 0;
  const all = live ? race.moves(state) : [];
  const counts = live ? race.counts(state) : [];
  const ends = (m: CourseMove) =>
    p.ends?.(m) ?? [courseCell(c, l, m.owner, m.from), courseCell(c, l, m.owner, m.to)];
  const pathOf = (m: CourseMove) => p.path?.(m) ?? coursePath(c, l, m, now);

  // Where a stack may split, the switch settles which of two moves is meant.
  const twin = (m: CourseMove) =>
    all.some((x) => x !== m && x.piece === m.piece && x.by === m.by && x.size > 1 !== m.size > 1);
  const open: Way[] = all
    .filter((m) => !p.stacks || !twin(m) || m.size > 1 === whole)
    .map((m) => {
      const [from, to] = ends(m);
      return { from, to, m };
    });
  const sources = [...new Set(open.map((w) => w.from))];
  const from = (i: number) => open.filter((w) => w.from === i);
  const simple = sources.every((i) => from(i).length === 1);
  const chosen =
    held !== null && sources.includes(held)
      ? held
      : !simple && sources.length === 1
        ? sources[0]
        : null;
  const shown = chosen !== null ? from(chosen) : simple ? open : [];
  const targets = (i: number) => shown.filter((w) => w.to === i);
  const [asked, setAsked] = useDraft<number | null>(null);
  const asking = asked === null ? [] : targets(asked);

  const go = (w: Way) => send(() => move('move', courseArgs(w.m)));
  const reach = (i: number) => {
    const ways = targets(i);
    if (ways.length === 1) go(ways[0]);
    else if (ways.length > 1) setAsked(i);
  };
  const press = (i: number) => {
    setAsked(null);
    if (chosen !== null && targets(i).length) return reach(i);
    const ways = from(i);
    if (ways.length === 1) return go(ways[0]);
    if (ways.length > 1) {
      setHeld(chosen === i ? null : i);
      return;
    }
    reach(i);
  };
  useKeys(
    held === null && asked === null
      ? undefined
      : (k) => {
          if (k !== 'Escape') return;
          setHeld(null);
          setAsked(null);
          return true;
        },
  );

  const { last } = state;
  useSound(state.plies, (was, is) => {
    if (!last || is <= was) return null;
    const own = p.sound?.(last);
    if (own !== undefined) return own;
    if (last.hit.length) return 'smack';
    if (!c.loops && last.to >= c.end(last.owner)) return 'collect';
    if (last.to !== last.land) return 'jump';
    if (last.joins && c.stacks) return 'stack';
    return null;
  });

  const word = words.square ?? 'square';
  const nameOf = (sq: number) => {
    if (p.name) return p.name(sq);
    const k = c.routes[viewer].indexOf(sq);
    if (k >= 0) return `${cap(word)} ${k + 1}`;
    for (let o = 0; o < c.owners; o++) {
      const j = c.routes[o].indexOf(sq);
      if (j >= 0) return `${table.whose(seatOf(o))} ${word} ${j + 1}`;
    }
    return `${cap(word)} ${sq + 1}`;
  };
  const spots = l.at.slice(0, l.squares).map((_, i) => p.spot?.(i) ?? null);
  const heading = (o: number, step: number) => {
    const n = c.end(o);
    const k = Math.max(0, Math.min(step, n - 2));
    const [a, b] = [l.at[c.squareAt(o, k)], l.at[c.squareAt(o, k + 1)]];
    return a && b ? Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) : 0;
  };

  const piles = courseCells(c, l, state.at);
  const mine = race.side(state, turn);
  const lastPath = last ? pathOf(last) : [];
  const lastEnd = last ? ends(last)[1] : -1;
  const aimed =
    aim === null ? [] : open.filter((w) => w.from === aim && (chosen === null || simple));
  const aimedTo = aim === null || aimed.length ? [] : targets(aim);

  const trails: Trail[] = [...(p.trails ?? [])];
  if (p.route && !result) {
    const cells = c.routes[viewer].slice();
    trails.push({
      cells,
      color: 'color-mix(in srgb, var(--z-ink) 22%, transparent)',
      width: 0.1,
      arrow: true,
    });
  }
  const line = (m: CourseMove, width: number) => {
    const cells = pathOf(m);
    const color = seatColor(seatOf(m.owner));
    const cut = m.to !== m.land ? cells.indexOf(c.squareAt(m.owner, m.land), 1) : -1;
    if (cut < 0) trails.push({ cells, color, width });
    else {
      trails.push({ cells: cells.slice(0, cut + 1), color, width });
      trails.push({ cells: cells.slice(cut), color, width, dashed: true });
    }
  };
  if (last && !open.length && !result) line(last, 0.2);
  const focus = aimed.length ? aimed : aimedTo;
  if (focus.length) for (const w of focus) line(w.m, 0.24);
  else if (shown.length <= 6) for (const w of shown) line(w.m, shown.length === 1 ? 0.22 : 0.13);

  const draw = (pile: CoursePile): ReactNode => {
    const own = p.piece?.(pile);
    if (own !== undefined) return own;
    if (pile.where === 'home') return <Flag />;
    const n = pile.pieces.length;
    if (n === 1) return <Token seat={pile.seat} marked />;
    const kinds = [...new Set(pile.seats)];
    // Rivals sharing a safe square stand side by side.
    if (kinds.length > 1)
      return (
        <span className="z-course-crowd" data-n={Math.min(kinds.length, 4)}>
          {kinds.map((k) => {
            const of = pile.seats.filter((x) => x === k).length;
            return <Token key={k} seat={k} marked={of === 1} count={of > 1 ? of : undefined} />;
          })}
        </span>
      );
    return <Tower layers={pile.seats} marked count={n > 2 || pile.where === 'base'} />;
  };

  const cell = (i: number): Cell => {
    const where = courseWhere(l, i);
    // The side to move stands on top, so its piece is the one picked up.
    const rank = (j: number) => (c.side(c.owner(j)) === mine ? 1 : 0);
    const pieces = piles[i].slice().sort((a, b) => rank(a) - rank(b));
    const seats = pieces.map((j) => seatOf(c.owner(j)));
    const top = pieces[pieces.length - 1];
    const ways = from(i);
    const hits = chosen !== null || !ways.length ? targets(i) : [];
    const target = hits.length === 1 || (hits.length > 1 && chosen !== null) ? hits[0] : null;
    const owner =
      where === 'base' ? l.bases.indexOf(i) : where === 'home' ? l.homes.indexOf(i) : -1;
    const shared = where === 'home' && l.homes.filter((h) => h === i).length > 1;
    const said: string[] = [];
    if (where === 'track') {
      said.push(nameOf(i));
      const s = spots[i];
      if (s?.says) said.push(s.says);
      else if (c.isSafe(i)) {
        let lane = false;
        for (let o = 0; o < c.owners && !lane; o++) lane = c.inLane(o, c.routes[o].indexOf(i));
        said.push(lane ? 'home lane' : 'safe');
      }
      for (const o of new Set(pieces.map((j) => c.owner(j)))) {
        const n = pieces.filter((j) => c.owner(j) === o).length;
        said.push(`${table.whose(seatOf(o))} ${n === 1 ? one : courseMany(n, words)}`);
      }
    } else if (where === 'base')
      said.push(`${table.whose(seatOf(owner))} ${words.base ?? 'base'}: ${pieces.length} waiting`);
    else said.push(shared ? 'Home' : `${table.whose(seatOf(owner))} home: ${pieces.length}`);
    if (target)
      said.push(
        target.m.hit.length
          ? 'capture here'
          : where === 'home'
            ? 'finish here'
            : target.m.joins && c.stacks
              ? 'stack here'
              : 'move here',
      );
    else if (ways.length)
      said.push(ways.length === 1 ? `can move ${face(ways[0].m.by)}` : 'can move');

    let content: ReactNode = null;
    if (pieces.length)
      content = draw({
        cell: i,
        seat: seats[seats.length - 1],
        pieces,
        seats,
        where,
        heading: heading(c.owner(top), state.at[top]),
      });
    else if (where === 'home') content = <Flag />;
    const out: Cell = {
      label: said.join(', '),
      className:
        where === 'track' ? undefined : where === 'base' ? 'z-course-base' : 'z-course-home',
      content,
      piece: pieces.length && where !== 'home' ? `c${c.side(c.owner(top))}` : false,
      count: pieces.length && where !== 'home' ? pieces.length : undefined,
      tone: ways.length && !target && chosen !== i ? 'hold' : undefined,
      selected: chosen === i || undefined,
      seat:
        target && (where === 'home' || (!pieces.length && where === 'track'))
          ? seatOf(target.m.owner)
          : undefined,
      mark: target ? (target.m.hit.length ? 'ring' : 'dot') : undefined,
      last: (!!last && i === lastEnd && !ways.length && !target && where === 'track') || undefined,
      won:
        (!!result && pieces.length > 0 && result.winners.includes(seats[seats.length - 1])) ||
        undefined,
      disabled: !ways.length && !target,
    };
    return p.cell?.(i, out) ?? out;
  };

  const hop = (key: string, i: number) => {
    const by = KEYS[key];
    if (!by || !open.length) return false;
    const stops = [...new Set(chosen !== null ? [chosen, ...shown.map((w) => w.to)] : sources)];
    const at = stops.indexOf(i);
    const next = at < 0 ? 0 : (at + by + stops.length) % stops.length;
    document.querySelector<HTMLElement>(`.z-course-track [data-cell="${stops[next]}"]`)?.focus();
    return true;
  };

  const ground = (
    <>
      {p.ground?.(l)}
      {l.at.map(([x, y], i) => {
        if (courseWhere(l, i) !== 'track') {
          const o = l.bases.indexOf(i);
          const h = l.homes.indexOf(i);
          const own = o >= 0 ? o : l.homes.filter((v) => v === i).length === 1 ? h : -1;
          return (
            <circle
              key={i}
              className="z-course-pen"
              cx={x}
              cy={y}
              r={0.46}
              style={vars({ '--z-spot': own >= 0 ? seatColor(seatOf(own)) : undefined })}
            />
          );
        }
        const s = spots[i];
        if (s?.bare || (look === 'none' && !s)) return null;
        const r = look === 'dots' ? (s?.big ? 0.4 : 0.27) : s?.big ? 0.5 : 0.45;
        const tinted = s?.seat !== undefined || s?.fill !== undefined;
        const props = {
          className: 'z-course-spot',
          'data-tinted': tinted || undefined,
          'data-safe': (!tinted && c.isSafe(i)) || undefined,
          style: vars({
            '--z-spot': s?.fill ?? (s?.seat !== undefined ? seatColor(s.seat) : undefined),
          }),
        };
        const mark = s?.mark ?? (look === 'tiles' && !s && c.isSafe(i) ? 'cross' : undefined);
        return (
          <g key={i} data-faint={s?.faint || undefined} className="z-course-stop">
            {look === 'dots' ? (
              <circle {...props} cx={x} cy={y} r={r} />
            ) : (
              <rect {...props} x={x - r} y={y - r} width={r * 2} height={r * 2} rx={0.14} />
            )}
            {mark && (
              <path
                className="z-course-mark"
                data-sign={mark}
                d={MARKS[mark]}
                transform={`translate(${x} ${y}) rotate(${(s?.turn ?? 0) + quarters * 90})`}
              />
            )}
          </g>
        );
      })}
    </>
  );

  const verb = p.verb ?? 'roll';
  const say = (d: number[]) => (race.split ? d.map(face).join(' and ') : face(race.count(d)));
  const missed = usePassed(passed, say);
  const again = race.again(state) && !passed.length;
  let news = '';
  if (last) {
    const own = p.news?.(last, table);
    if (own !== undefined) news = own;
    else if (last.hit.length)
      news = again
        ? `Captured ${many(last.hit.length)}!`
        : `${table.say(last.seat, 'captured', 'captured')} ${many(last.hit.length)}.`;
    else if (!c.loops && last.to >= c.end(last.owner))
      news = again
        ? `Home!`
        : `${table.say(last.seat, 'brought', 'brought')} ${many(last.size)} home.`;
    else if (again && last.joins && c.stacks) news = 'Stacked!';
  }
  const left = dice.filter((_, i) => !state.spent[i]);
  let hint: string;
  if (result)
    hint =
      result.forfeit !== undefined ? 'The match ended early.' : (p.over ?? 'The race is over.');
  else if (!table.active) hint = [news, table.waiting].filter(Boolean).join(' ');
  else if (!dice.length)
    hint = [missed || news, `${cap(verb)}${again ? ' again' : ''}.`].filter(Boolean).join(' ');
  else if (asking.length > 1) hint = 'Choose how to move.';
  else {
    const ask =
      chosen !== null
        ? 'Choose where to go.'
        : (p.prompt?.(counts) ??
          (race.split
            ? left.length > 1
              ? `Play ${say(left)}.`
              : `Move ${face(left[0])}.`
            : `Move ${face(counts[0])}.`));
    const lead = state.spent.length ? '' : missed || news;
    hint = [
      lead || (table.shared && !again ? table.turnOf(turn) : ''),
      again ? `Extra ${verb}. ${ask}` : ask,
    ]
      .filter(Boolean)
      .join(' ');
  }

  const splits = !!p.stacks && all.some(twin);
  // Leaves room for scores, dice, and controls. The board grows into what is spare.
  const { height } = useRoom();
  const tall = Math.max(240, height - (p.stacks || p.extra ? 320 : 270));
  const size = Math.min(p.maxCell ?? 80, Math.floor(tall / l.height));
  return (
    <Board
      accent={p.accent ?? 'stone'}
      material={p.material}
      width={p.width ?? 600}
      className={cx('z-course', p.className)}
    >
      {p.children}
      <Grid
        className={`z-course-track ${LOOKS[look]}`}
        label={p.label ?? 'Board'}
        places={l}
        points={links}
        ground={ground}
        maxCell={size}
        cell={cell}
        trail={trails}
        paths={lastPath.length > 1 ? [lastPath] : []}
        onAim={setAim}
        onKey={hop}
        onCell={press}
      />
      <Dice
        {...thrower.dice}
        count={2}
        total={race.split ? undefined : race.count}
        spent={race.split && dice.length ? state.spent : undefined}
        {...p.dice}
      />
      {(p.stacks || p.extra || asking.length > 1) && (
        <div className="z-course-extra">
          {asking.length > 1 ? (
            asking.map((w, k) => (
              <Button key={k} onClick={() => go(w)}>
                {w.m.size > 1 ? `All ${w.m.size}` : 'One'} for {face(w.m.by)}
              </Button>
            ))
          ) : (
            <>
              {p.stacks && (
                <Choice
                  label="Move"
                  disabled={!splits}
                  value={whole ? 1 : 0}
                  onChange={(v) => setWhole(!!v)}
                  options={[
                    { value: 0, label: `Move one` },
                    { value: 1, label: 'Move stack' },
                  ]}
                />
              )}
              {p.extra}
            </>
          )}
        </div>
      )}
      <Status turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}

function Flag() {
  return (
    <svg className="z-course-flag" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 21V4m0 1h11l-3 4 3 4H7" />
    </svg>
  );
}
