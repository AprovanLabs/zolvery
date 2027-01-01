import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  type Dir,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  stepPuzzle,
  type Trail,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  apart,
  explained,
  fault,
  finished,
  g,
  headOf,
  help,
  hourOf,
  lanternAt,
  lit,
  NEAR,
  type Night,
  options,
  problem,
  read,
  SIZE,
  search,
  skiffAt,
  theftAt,
  turn,
  unfit,
  type Wake,
} from './wake';
import './style.css';

// `pnpm puzzles chalk-wake` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Night, number>({
    name: 'Harbor Thief',
    description: 'A thief slipped past the lanterns. Trace the only wake back through the night.',
    make: (level, random, day) => turn(puzzles.pick(level, random, day), turnOfDay(random, day)),
    read,
    distinct: 400,
    solve: (n) => onlySolution(search(n)),
    problem,
    done: finished,
    help,
  }),
);

const ARROWS: Record<string, Dir> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const away = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;

/** The thief, hooded and masked, in a narrow skiff. */
function Skiff() {
  return (
    <svg className="z-figure cw-skiff" data-name="skiff" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M13 31c0-14 4-24 11-24s11 10 11 24z" fill="var(--z-ink)" />
      <path d="M17.5 19h13v5h-13z" fill="var(--z-paper)" stroke="none" />
      <path d="M21 21.5h.01M27 21.5h.01" strokeWidth="3.4" />
      <path d="M3 29h42c-3 8-8 12-14 12H17c-6 0-11-4-14-12z" fill="var(--z-accent)" />
    </svg>
  );
}

function Lantern() {
  return (
    <svg className="z-figure cw-lantern" data-name="lantern" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 10V4" fill="none" />
      <path d="M15 15h18l-2 17H17z" fill="var(--z-paper)" />
      <path d="M24 20c3 3 4 5 4 6.5a4 4 0 0 1-8 0c0-1.5 1-3.5 4-6.5z" fill="var(--z-gold)" />
      <path d="M13 15l5-6h12l5 6z" fill="var(--z-ink)" />
      <path d="M5 32h38l-6 10H11z" fill="var(--z-ink)" />
    </svg>
  );
}

function Barge() {
  return (
    <svg className="z-figure cw-barge" data-name="barge" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M11 14h15v14H11zM26 19h11v9H26z" fill="var(--cw-cargo)" />
      <path d="M3 28h42l-4 10H7z" fill="var(--cw-hull)" />
    </svg>
  );
}

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { steps, thefts, loops, barges, caught } = s;
  const stroke = useRef(0);
  const drawing = useRef(false);

  const now = hourOf(s);
  const head = headOf(s);
  const won = !!result?.winners.length;
  const wrong = live ? fault(s) : '';

  const key = steps.join();
  const [peek, setPeek] = useState<{ hour: number; key: string } | null>(null);
  const peeking = live && peek?.key === key ? peek.hour : null;
  const shown = peeking ?? now;

  const stuck = live && !wrong && now > 0 && !options(s).length;
  const path = [caught, ...steps];
  const order = new Map(path.map((c, k) => [c, s.hours - k]));
  const lamps = loops.map((l) => lanternAt(l, shown));
  const due = theftAt(s, shown);
  const ahead = thefts.find((t) => t.hour < now);

  const wake = (): Wake => ({ ...s, steps: play.now() });
  const before = (w: Wake) => (w.steps.length > 1 ? w.steps[w.steps.length - 2] : caught);
  const traced = (w: Wake, i: number) => i === caught || w.steps.includes(i);

  const look = (hour: number) => {
    play.say(null);
    setPeek(peeking === hour || hour === now ? null : { hour, key });
  };

  const step = (i: number) => {
    const w = wake();
    if (fault(w)) {
      // Another square beside the last good one replaces the mistake.
      const good = { ...w, steps: w.steps.slice(0, -1) };
      if (i !== headOf(w) && !problem(good, i)) play.set([...good.steps, i]);
      return;
    }
    const why = problem(w, i);
    if (why) play.say(`${why}.`);
    else play.add(i);
  };

  const press = (i: number) => {
    const w = wake();
    const t = thefts.find((x) => x.barge === i);
    if (t) return look(t.hour);
    if (peeking !== null) return setPeek(null);
    if (traced(w, i)) {
      // Tapping the skiff after a mistake takes the mistake back.
      if (i === head && wrong) return play.undo();
      return play.keep(w.steps.indexOf(i) + 1);
    }
    step(i);
  };

  const paint = (to: number, from: number, id: number) => {
    const w = wake();
    const h = headOf(w);
    if (id !== stroke.current) {
      stroke.current = id;
      setPeek(null);
      drawing.current = true;
      if (traced(w, from)) play.keep(w.steps.indexOf(from) + 1);
      else if (apart(h, from) === 1 || fault(w)) step(from);
      else drawing.current = false;
      return;
    }
    if (!drawing.current || to === h) return;
    if (w.steps.length && to === before(w)) return play.undo();
    if (traced(w, to) || fault(w)) return;
    if (apart(h, to) === 1) return step(to);
    const dr = g.row(to) - g.row(h);
    const dc = g.col(to) - g.col(h);
    if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
      // A quick diagonal skips a square. Take the way round when only one fits.
      const ways = [g.step(h, [dr, 0]), g.step(h, [0, dc])].filter(
        (c) => options(w).includes(c) && options({ ...w, steps: [...w.steps, c] }).includes(to),
      );
      if (ways.length === 1) play.add(ways[0], to);
    } else if (!dr || !dc) {
      for (const c of g.line(h, to)!.slice(1)) {
        if (problem(wake(), c)) break;
        play.add(c);
      }
    }
  };

  const onKey = (k: string) => {
    if (k === 'Escape' && peeking !== null) {
      setPeek(null);
      return true;
    }
    const d = ARROWS[k];
    if (!d) return false;
    setPeek(null);
    const w = wake();
    const i = g.step(headOf(w), d);
    if (i < 0) return true;
    if (w.steps.length && i === before(w)) play.undo();
    else if (!fault(w)) step(i);
    return true;
  };

  // Where the skiff could have been instead of a mistake, or at the hour looked at.
  const others = wrong ? options({ ...s, steps: steps.slice(0, -1) }) : [];
  let spots: number[] = [];
  if (peeking !== null) {
    if (due && peeking < now) {
      spots = NEAR[due.barge].filter((i) => !order.has(i) && !unfit(s, i, peeking));
    }
  } else if (wrong && (due || now === 0)) spots = others;

  const trail: Trail[] = loops.map((l) => ({
    cells: [...l, l[0]],
    width: 0.06,
    dashed: true,
    color: 'var(--cw-loop)',
  }));
  if (live && peeking === null && !wrong) {
    // Where each lantern goes as the clock runs back an hour.
    loops.forEach((l, k) => {
      trail.push({
        cells: [lamps[k], lanternAt(l, shown + l.length - 1)],
        width: 0.07,
        arrow: true,
        inset: 0.22,
        color: 'var(--z-ink)',
      });
    });
  }
  trail.push({ cells: path, width: 0.16, color: won ? 'var(--z-good)' : 'var(--cw-chalk)' });

  const cell = (i: number): Cell => {
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const glow = lit(loops, i, shown);
    const base = {
      color: glow ? 'var(--cw-light)' : 'var(--cw-water)',
      selected: false,
      piece: false as const,
    };
    const cls = glow ? 'cw-cell cw-lit' : 'cw-cell';
    const shine = glow ? ', lit' : '';

    if (barges.includes(i)) {
      const t = thefts.find((x) => x.barge === i);
      if (!t) {
        return { ...base, label: `${where}, barge${shine}`, content: <Barge />, className: cls };
      }
      const done = explained(s, t);
      const missed = !done && t.hour >= now;
      const is = done ? 'done' : missed ? 'missed' : t === due ? 'due' : undefined;
      const near = live && !is && t === ahead && peeking === null;
      return {
        ...base,
        label: `${where}, barge robbed at hour ${t.hour}${done ? ', explained' : missed ? ', missed' : ''}${shine}`,
        className: cls,
        content: (
          <span className="cw-theft" data-is={is ?? (near ? 'next' : undefined)}>
            <b>{t.hour}</b>
            {done && (
              <i>
                <Figure name="check" />
              </i>
            )}
          </span>
        ),
      };
    }

    const k = loops.findIndex((l) => l.includes(i));
    const patrol =
      k >= 0 ? `, patrol ${k + 1} stop ${loops[k].indexOf(i) + 1} of ${loops[k].length}` : '';
    const hour = order.get(i);
    const at = hour === undefined ? '' : `, wake at hour ${hour}`;
    if (i === head) {
      return {
        ...base,
        label: `${where}, skiff${i === caught ? ' caught' : ''}${at}${patrol}${wrong ? ', wrong' : ''}`,
        content: (
          <span
            className="cw-boat"
            data-is={peeking !== null ? 'away' : wrong ? 'wrong' : undefined}
          >
            <Skiff />
          </span>
        ),
        piece: 'skiff',
        won,
        className: cls,
      };
    }
    const lamp = lamps.indexOf(i);
    if (lamp >= 0) {
      return {
        ...base,
        label: `${where}, lantern${at}${patrol}`,
        content: <Lantern />,
        piece: `lamp${lamp}`,
        className: cls,
      };
    }
    if (hour !== undefined) {
      return {
        ...base,
        label: `${where}, ${i === caught ? 'capture' : 'water'}${at}${patrol}${shine}`,
        content: <span className={i === caught ? 'cw-hour cw-end' : 'cw-hour'}>{hour}</span>,
        className: cls,
      };
    }
    const spot = spots.includes(i);
    return {
      ...base,
      label: `${where}, water${patrol}${shine}${spot ? ', possible' : ''}`,
      content: spot ? <span className="cw-spot" /> : null,
      className: cls,
    };
  };

  let status = '';
  if (peeking !== null) {
    status =
      skiffAt(s, peeking) >= 0
        ? `Looking at hour ${peeking}. Tap the water to return.`
        : `The lanterns at hour ${peeking}. Tap the water to return.`;
  } else if (stuck) status = 'No way back from here. Undo a few steps.';
  else if (!steps.length)
    status = 'Drag back in time from the skiff. Keep out of the lantern light.';
  else if (ahead)
    status =
      ahead === thefts[0]
        ? `Be beside barge ${ahead.hour} in ${away(now - ahead.hour)}. Tap it to see that hour.`
        : `Be beside barge ${ahead.hour} in ${away(now - ahead.hour)}.`;
  else status = `Reach the edge in ${away(now)}.`;

  const bar =
    wrong && peeking === null
      ? {
          ...play,
          news: `${wrong}. ${others.length ? 'Try another way.' : 'Undo a few steps.'}`,
          tone: 'bad' as const,
        }
      : play;

  return (
    <Board width={500} accent="sky" className="chalk">
      <div className="cw-clock">
        <p className="cw-now" data-peek={peeking !== null || undefined}>
          <Figure name={peeking !== null ? 'eye' : 'moon'} />
          <b>{`Hour ${shown}`}</b>
        </p>
        <ol className="cw-thefts" aria-label="Thefts">
          {thefts
            .slice()
            .reverse()
            .map((t) => {
              const done = explained(s, t);
              const name = `Theft at hour ${t.hour}${done ? ', explained' : ''}`;
              const is = done
                ? 'done'
                : t.hour === now
                  ? 'missed'
                  : t === ahead && live
                    ? 'next'
                    : undefined;
              const inner = (
                <>
                  {done && <Figure name="check" />}
                  {t.hour}
                </>
              );
              return (
                <li key={t.hour} data-is={is} data-now={t.hour === shown || undefined}>
                  {live ? (
                    <button
                      type="button"
                      aria-label={name}
                      aria-pressed={peeking === t.hour}
                      onClick={() => look(t.hour)}
                    >
                      {inner}
                    </button>
                  ) : (
                    <b role="img" aria-label={name}>
                      {inner}
                    </b>
                  )}
                </li>
              );
            })}
        </ol>
      </div>
      <Grid
        columns={SIZE}
        label="Flotilla"
        maxCell={70}
        cell={cell}
        trail={trail}
        {...(live ? { cursor: head, onCell: press, onPaint: paint, onKey } : {})}
      />
      <SheetControls sheet={bar} status={status} />
    </Board>
  );
}
