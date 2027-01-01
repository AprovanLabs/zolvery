import { useEffect, useRef, useState } from 'react';
import {
  Beside,
  Board,
  Button,
  Choice,
  defineGame,
  playSound,
  puzzleBank,
  SheetControls,
  type Sound,
  stepPuzzle,
  useDragDrop,
  useKeys,
  useReplay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { EventIcon, ValleyMap } from './art';
import bank from './puzzles.txt';
import {
  arrange,
  arrangement,
  cleared,
  differ,
  done,
  forDay,
  g,
  help,
  history,
  type Kind,
  LAND,
  moved,
  PLAY,
  played,
  problem,
  read,
  type Step,
  solve,
  undoTo,
  type Valley,
} from './valley';
import './style.css';

// `pnpm puzzles before-the-orchard` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Valley, Step>({
    name: 'Before the Orchard',
    description: 'Read the clues in a valley and put its past back in order.',
    make: (level, random, day) => (day ? forDay(puzzles, day) : puzzles.pick(level, random)),
    read,
    distinct: 800,
    solve,
    problem,
    done,
    help,
  }),
);

const EVENTS: Record<Kind, { name: string; does: string; tell: string; sound: Sound }> = {
  woods: {
    name: 'Woods',
    does: 'Grow on grass, stumps, roads',
    tell: 'The woods grow',
    sound: 'pop',
  },
  orchard: {
    name: 'Orchard',
    does: 'Replaces grass, woods, stumps',
    tell: 'An orchard is planted',
    sound: 'plop',
  },
  cutters: {
    name: 'Woodcutters',
    does: 'Woods to stumps, orchard to grass',
    tell: 'The woodcutters arrive',
    sound: 'crack',
  },
  road: {
    name: 'Road',
    does: 'Covers land, bridges the river',
    tell: 'A road is built',
    sound: 'clack',
  },
  river: {
    name: 'River',
    does: 'Floods land and drowns trees',
    tell: 'The river floods in',
    sound: 'splash',
  },
};

const Chevron = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="o-chev">
    <path d={d} />
  </svg>
);
const UP = 'm6 15 6-6 6 6';
const DOWN = 'm6 9 6 6 6-6';
const TICK = 'm5 12.5 4.5 4.5L19 7.5';

export default function View({ move }: ViewProps<typeof game>) {
  // Heard before the shared undo keys, so undo keeps what hints settled.
  const keys = useRef<(k: string, e: KeyboardEvent) => boolean>(() => false);
  useKeys((k, e) => keys.current(k, e));
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { events, today, steps } = s;
  const n = events.length;
  const { order, sure } = arrangement(s);
  const ran = played(steps);
  const mine = history(events, order);
  const misses = differ(mine, today);
  const won = ran && !misses.length;

  // History plays out from open meadow, one event at a time, whenever it happens in view.
  const [runs, setRuns] = useState({ count: 0, on: ran });
  const count = runs.count + (ran && !runs.on ? 1 : 0);
  if (runs.on !== ran) setRuns({ count, on: ran });
  const show = useReplay<{ seat: number; k: number }, { time: number }>(
    {
      count: count * (n + 1),
      recent: count ? Array.from({ length: n + 1 }, (_, k) => ({ seat: 0, k })) : [],
    },
    ({ k }) =>
      k
        ? { time: 1.2, sounds: [{ t: 0, sound: EVENTS[events[order[k - 1]].kind].sound }] }
        : { time: 0.7 },
    { lead: 0, rest: 0.05 },
  );
  const busy = ran && show.busy;
  const shown = busy ? show.play!.k : 0;
  const missed = ran && !busy && !won;

  const [picked, pick] = useState<number | null>(null);
  const [peekAt, setPeek] = useState(-1);
  const peek = missed && peekAt === count;

  const list = useRef<HTMLOListElement>(null);
  const follow = useRef<HTMLElement | null>(null);
  const now = () => ({ ...s, steps: play.now() });

  const shift = (k: number, to: number) => {
    const cur = now();
    const a = arrangement(cur);
    const from = a.order.indexOf(k);
    if (!live || busy || from === to || from < a.sure || to < a.sure || to >= n) return;
    play.set(arrange(cur, moved(a.order, from, to)));
    pick(k);
    playSound('place');
  };
  const nudge = (k: number, to: number, el: HTMLElement) => {
    if (el.matches(':focus-visible')) follow.current = el;
    shift(k, to);
  };
  // Keeps keyboard focus on the event just moved.
  useEffect(() => {
    const el = follow.current;
    follow.current = null;
    if (!el?.isConnected) return;
    const row = el.closest('li');
    const to = el.matches(':disabled')
      ? (row?.querySelector<HTMLElement>('.o-move button:enabled') ??
        row?.querySelector<HTMLElement>('button'))
      : el;
    to?.focus();
  });

  const run = () => {
    if (!live || played(play.now())) return;
    pick(null);
    play.add(PLAY);
  };
  const undo = () => {
    if (busy) return;
    const to = undoTo(now());
    if (to >= 0) play.keep(to);
  };
  const clear = () => {
    const cur = now();
    pick(null);
    play.set(arrangement(cur).sure ? arrange(cur, cleared(cur)) : []);
  };

  const drag = useDragDrop(
    list,
    live && !busy ? (k, to) => shift(Number(k), Number(to)) : undefined,
    { accepts: (k, to) => Number(to) >= sure && order.indexOf(Number(k)) !== Number(to) },
  );

  keys.current = (k, e) => {
    if (!live) return false;
    if (k === 'Backspace' || /^[uUzZ]$/.test(k)) undo();
    else if (k === 'Escape' && (missed || picked !== null)) {
      if (picked !== null) pick(null);
      else undo();
    } else if ((k === 'p' || k === 'P') && !e.repeat && !ran) run();
    else return false;
    return true;
  };

  let land: readonly number[] = today;
  let fresh: number[] = [];
  const looking = won ? null : drag.held !== null ? Number(drag.held) : picked;
  let outline = looking === null ? null : events[looking].cells;
  if (busy) {
    land = history(events, order.slice(0, shown));
    outline = null;
    if (shown) {
      fresh = differ(history(events, order.slice(0, shown - 1)), land);
      outline = events[order[shown - 1]].cells;
    }
  } else if (missed && !peek) land = mine;

  let status = 'Put the events in order, earliest first.';
  if (busy) status = shown ? `${EVENTS[events[order[shown - 1]].kind].tell}…` : 'Long ago…';
  else if (missed)
    status = `${misses.length} ${misses.length === 1 ? 'square differs' : 'squares differ'} from today.`;
  else if (sure === n) status = 'Every event is in place. Press Play.';
  else if (!steps.length && picked === null) status = 'Tap an event to see where it happened.';

  const bar = {
    ...play,
    undo,
    clear,
    hint: () => {
      if (busy) return;
      pick(null);
      play.hint();
    },
    canUndo: !busy && undoTo(s) >= 0,
    started: !busy && order.join() !== cleared(s).join(),
    ...(missed ? { news: status, tone: 'bad' as const } : {}),
  };

  const side = (
    <>
      <ol className="o-list" ref={list} aria-label="Events, earliest first">
        {order.map((k, i) => {
          const { kind } = events[k];
          const e = EVENTS[kind];
          const fixed = i < sure && (!won || busy);
          const free = live && !busy && !fixed;
          const on = busy ? i === shown - 1 : looking === k;
          return (
            <li
              key={k}
              className="o-event"
              data-on={on || undefined}
              data-fixed={fixed || undefined}
              data-ahead={(busy && i >= shown) || undefined}
              data-grab={free ? k : undefined}
              data-drop={free ? i : undefined}
            >
              <button
                type="button"
                className="o-pick"
                aria-pressed={on}
                aria-label={`${i + 1}. ${e.name}. ${e.does}${fixed ? '. Settled' : ''}`}
                disabled={busy || won}
                onClick={() => pick(picked === k ? null : k)}
              >
                <span className="o-num">{fixed ? <Chevron d={TICK} /> : i + 1}</span>
                <EventIcon kind={kind} />
                <span className="o-words">
                  <b>{e.name}</b>
                  <small>{e.does}</small>
                </span>
              </button>
              {live && !fixed && (
                <span className="o-move">
                  <button
                    type="button"
                    aria-label={`Move ${e.name} earlier`}
                    disabled={!free || i === sure}
                    onClick={(ev) => nudge(k, i - 1, ev.currentTarget)}
                  >
                    <Chevron d={UP} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${e.name} later`}
                    disabled={!free || i === n - 1}
                    onClick={(ev) => nudge(k, i + 1, ev.currentTarget)}
                  >
                    <Chevron d={DOWN} />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <SheetControls sheet={bar} status={status}>
        {busy ? (
          <Button primary onClick={show.skip}>
            Skip
          </Button>
        ) : missed ? (
          <Button primary onClick={undo}>
            Go back
          </Button>
        ) : (
          <Button primary onClick={run} aria-keyshortcuts="P">
            Play
          </Button>
        )}
      </SheetControls>
    </>
  );

  const inside = new Set(outline ?? []);
  const marked = new Set(missed ? misses : []);

  return (
    <Board width={1000} accent="leaf" className="orchard">
      <Beside width={440} side={side}>
        <div className="o-head">
          {missed ? (
            <Choice
              label="Valley shown"
              options={[
                { value: 'mine', label: 'Your history' },
                { value: 'today', label: 'Today' },
              ]}
              value={peek ? 'today' : 'mine'}
              onChange={(v) => setPeek(v === 'today' ? count : -1)}
            />
          ) : (
            <span>{busy ? 'The past' : "Today's valley"}</span>
          )}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div className="o-frame z-grow" role="group" aria-label="Valley">
          <ValleyMap
            events={events}
            land={land}
            outline={outline}
            marks={missed ? misses : []}
            fresh={fresh}
          />
          <div className="o-cells">
            {g.cells.map((i) => (
              <span
                key={i}
                role="img"
                data-cell={i}
                aria-label={`Row ${g.row(i) + 1}, column ${g.col(i) + 1}, ${LAND[land[i]]}${inside.has(i) ? ', in outline' : ''}${marked.has(i) ? `, today ${LAND[today[i]]}` : ''}`}
              />
            ))}
          </div>
        </div>
      </Beside>
    </Board>
  );
}
