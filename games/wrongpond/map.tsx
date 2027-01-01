import { useRef } from 'react';
import { type Cell, type Dir, Figure, Grid, type Places, playSound, type Trail } from 'zolvery';
import { Mark } from './art';
import { blocked, LONGEST, wayTo } from './rules';
import { COLS, g, type Kind, type Landmark, type Mistake, ROWS, walk } from './valley';

const PLACES: Places = {
  width: COLS,
  height: ROWS,
  at: g.cells.map((i) => [g.col(i) + 0.5, g.row(i) + 0.5] as const),
};

const ARROWS: Record<string, Dir> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
/** What was wrong with a landmark on the followers' map. */
export const said = (m: Mistake) =>
  m.how === 'missing'
    ? `No ${m.kind}`
    : m.how === 'moved'
      ? `${cap(m.kind)} moved`
      : `Extra ${m.kind}`;

/** Soft patches of meadow, the same on both copies of a map. */
function Ground({ seed, dots, mistakes }: { seed: number; dots: boolean; mistakes: Mistake[] }) {
  let h = Math.imul(seed + 1, 0x9e3779b1);
  const next = () => {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((h >>> 8) & 0xffff) / 0x10000;
  };
  const patches = [0, 1, 2, 3].map((k) => ({
    x: (k % 2) * 4 + 1 + next() * 2,
    y: Math.floor(k / 2) * 4.5 + 1.2 + next() * 2,
    rx: 1.6 + next() * 1.2,
    ry: 1.1 + next() * 0.8,
  }));
  const at = (c: number) => PLACES.at[c];
  return (
    <g className="wp-ground">
      {patches.map((p, k) => (
        <ellipse key={k} className="wp-meadow" cx={p.x} cy={p.y} rx={p.rx} ry={p.ry} />
      ))}
      {dots && <path className="wp-dots" d={PLACES.at.map(([x, y]) => `M${x} ${y}h0`).join('')} />}
      {mistakes.map((m) =>
        m.how === 'moved' ? (
          <path
            key={m.kind}
            className="wp-shift"
            d={`M${at(m.was).join(' ')}L${at(m.now).join(' ')}`}
          />
        ) : null,
      )}
    </g>
  );
}

export interface Pen {
  route: number[];
  /** `stroke` ties together the steps of one drag. */
  set(route: number[], stroke?: number): void;
  undo(): void;
  done(): void;
  say(why: string | null): void;
}

export function ValleyMap({
  seed,
  start,
  marks,
  truth,
  drawn,
  mistakes = [],
  pen,
  cell: size,
}: {
  seed: number;
  start: number;
  marks: Landmark[];
  truth?: number[] | null;
  drawn?: number[] | null;
  mistakes?: Mistake[];
  pen?: Pen;
  cell: number;
}) {
  const now = useRef<number[]>([]);
  now.current = pen?.route ?? [];
  const stroke = useRef({ id: -1, on: false });
  const shut = blocked(marks);
  const kindAt = new Map<number, Kind>(marks.map((m) => [m.at, m.kind]));
  const ghost = new Map<number, Mistake>();
  const real = new Map<number, Mistake>();
  for (const m of mistakes) {
    if (m.now >= 0) ghost.set(m.now, m);
    if (m.was >= 0) real.set(m.was, m);
  }

  const put = (route: number[], id?: number) => {
    const grew = route.length > now.current.length;
    if (route.length === now.current.length) return;
    now.current = route;
    playSound(grew ? 'step' : 'erase', { force: 0.35 });
    pen!.say(null);
    pen!.set(route, id);
  };
  const reach = (to: number, loud: boolean, id?: number) => {
    const route = now.current;
    const way = wayTo(route, to, shut);
    if (way) return put(route.concat(way), id);
    if (!loud) return;
    pen!.say(
      shut[to]
        ? `Go around the ${kindAt.get(to)}.`
        : route.length - 1 + walk(route[route.length - 1], to) > LONGEST
          ? `That's as far as a route goes.`
          : 'Your route is in the way.',
    );
  };
  const press = (i: number) => {
    const k = now.current.indexOf(i);
    if (k >= 0) put(now.current.slice(0, k + 1));
    else reach(i, true);
  };
  const paint = (to: number, from: number, id: number) => {
    const route = now.current;
    const head = route[route.length - 1];
    if (id !== stroke.current.id) {
      const k = route.indexOf(from);
      stroke.current = { id, on: k >= 0 || g.distance(from, head) <= 1 };
      if (k >= 0) put(route.slice(0, k + 1), id);
      else if (stroke.current.on) reach(from, false, id);
      return;
    }
    if (!stroke.current.on || to === head) return;
    const k = route.indexOf(to);
    // Dragging back along the route takes it up again.
    if (k >= 0) {
      if (route.length - 1 - k <= 3) put(route.slice(0, k + 1), id);
      return;
    }
    if (walk(head, to) <= 4) reach(to, false, id);
  };
  const onKey = (key: string) => {
    const route = now.current;
    if (key === 'Backspace' || key === 'u' || key === 'z') {
      pen!.undo();
      return true;
    }
    if (key === 'Enter') {
      pen!.done();
      return true;
    }
    const d = ARROWS[key];
    if (!d) return false;
    const i = g.step(route[route.length - 1], d);
    if (i < 0) return true;
    if (route.length > 1 && i === route[route.length - 2]) put(route.slice(0, -1));
    else if (route.includes(i)) pen!.say("A route can't cross itself.");
    else reach(i, true);
    return true;
  };

  const line = pen?.route ?? drawn ?? [];
  const both = !!truth && !!drawn?.length;
  const trail: Trail[] = [];
  if (truth) {
    if (both) trail.push({ cells: truth, width: 0.5, color: 'var(--wp-band)' });
    else
      trail.push(
        { cells: truth, width: 0.3, color: 'var(--z-ink)' },
        { cells: truth, width: 0.2, color: 'var(--wp-band)' },
        { cells: truth, width: 0.06, color: 'var(--z-paper)', dashed: true },
      );
  }
  if (line.length > 1)
    trail.push(
      { cells: line, width: 0.22, color: 'var(--z-ink)' },
      { cells: line, width: 0.12, color: 'var(--wp-line)' },
    );

  const finish = truth ? truth[truth.length - 1] : -1;
  const tip = line.length > 1 ? line[line.length - 1] : -1;
  const onTruth = new Set(truth ?? []);
  const onLine = new Set(line);

  const cell = (i: number): Cell => {
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const base = { className: 'wp-cell', selected: false, piece: false as const };
    const kind = kindAt.get(i);
    const wrong = real.get(i);
    const fake = ghost.get(i);
    if (kind || fake) {
      const m = wrong ?? fake;
      return {
        ...base,
        label: `${where}, ${kind ?? fake!.kind}${m ? (fake ? ', only on the wrong map' : ', missing here on the wrong map') : ''}${onLine.has(i) ? ', on the drawn route' : ''}`,
        content: (
          <span
            className="wp-mark"
            data-wrong={fake ? 'fake' : wrong ? 'real' : undefined}
            data-crossed={onLine.has(i) || undefined}
          >
            <Mark kind={kind ?? fake!.kind} />
            {m && <b>{mistakes.indexOf(m) + 1}</b>}
          </span>
        ),
      };
    }
    const on = `${onTruth.has(i) ? ', on the true route' : ''}${onLine.has(i) ? ', on the drawn route' : ''}`;
    if (i === finish)
      return {
        ...base,
        label: `${where}, finish${on}`,
        content: (
          <span className="wp-finish">
            <Figure name="flag" color="var(--wp-line)" />
          </span>
        ),
      };
    if (i === tip)
      return {
        ...base,
        label: `${where}, end of the drawn route`,
        content: <span className="wp-tip" data-live={pen ? true : undefined} />,
      };
    if (i === start)
      return {
        ...base,
        label: `${where}, start`,
        content: (
          <span className="wp-start" data-live={pen && line.length === 1 ? true : undefined} />
        ),
      };
    return { ...base, label: `${where}, meadow${on}`, content: null };
  };

  return (
    <Grid
      className="wp-map z-rise"
      label="Valley"
      places={PLACES}
      ground={<Ground seed={seed} dots={!truth} mistakes={mistakes} />}
      maxCell={size}
      cell={cell}
      trail={trail}
      motion={false}
      {...(pen ? { cursor: line[line.length - 1], onCell: press, onPaint: paint, onKey } : {})}
    />
  );
}
