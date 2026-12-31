import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import {
  AutoSwitch,
  Board,
  Button,
  CardTable,
  Controls,
  cardName,
  DIFFICULTY,
  defineGame,
  FASTEST_SOLVE,
  HintButton,
  Meter,
  Pile,
  Piles,
  puzzleBank,
  type Strength,
  SuitMark,
  suitName,
  TableBar,
  ToolButton,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  apply,
  built,
  CELL,
  cardAt,
  complete,
  distinctDays,
  face,
  forDay,
  HOME,
  hint,
  legal,
  outcome,
  reach,
  ready,
  restart,
  resuit,
  runOf,
  type Step,
  seeded,
  start,
  stuck,
  suit,
  suitAt,
  top,
  undo,
  why,
} from './rules';
import { after, explore, keyOf, pathTo, quick, rootOf } from './search';
import './style.css';

// `pnpm puzzles freecell` finds these winnable deals.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'FreeCell',
  description: 'Use four free cells to untangle an open deal and build every suit.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: distinctDays(puzzles) },
  setup: ({ settings, random, daily, day }) => {
    const level = daily ? null : (settings.level as Strength);
    const seed = daily ? forDay(puzzles, day) : puzzles.pick(level!, random);
    return start(resuit(seeded(seed), random), level);
  },
  moves: {
    play: (s, step: Step) => apply(s, step),
    undo: (s) => undo(s),
    restart: (s) => restart(s),
    hint: (s, step: Step) => hint(s, step),
    complete: (s) => complete(s),
    quit: (s) => {
      s.over = true;
    },
  },
  end: outcome,
  bot: (v) => {
    if (ready(v)) return ['complete'];
    const m = v.moves < 150 ? quick(v) : null;
    return m ? ['play', m] : ['quit'];
  },
  boards: { today: { ...FASTEST_SOLVE, title: 'Fastest win' } },
});

const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HOMES = [2, 3, 0, 1];
type Held = { from: number; count: number; drag?: boolean } | null;

const nameOf = (c: number) => cardName(face(c)).toLowerCase();

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<Held>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft(false);
  const keyed = useRef(false);
  const table = useRef<HTMLDivElement>(null);
  const visited = useRef(new Set<string>());
  const plan = useRef(new Map<string, Step>());
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const count = built(v);
  const done = live && ready(v);
  const blocked = live && !done && stuck(v);
  const auto = useAuto(done && !held && (() => move('complete')), { auto: true, wait: 700 });

  const hold = (h: Held) => {
    setError(null);
    setAsking(false);
    setHeld(h);
  };
  const go = (m: Step) => {
    hold(null);
    visited.current.add(keyOf(v));
    send(() => move('play', m));
  };
  const lengthOf = (p: number) =>
    p < CELL ? v.cols[p].length : p < HOME ? (cardAt(v, p) < 0 ? 0 : 1) : v.home[p - HOME];
  const most = (p: number) => (p < CELL ? runOf(v.cols[p]) : p < HOME ? lengthOf(p) : 0);
  const lead = (p: number, n: number) =>
    p < CELL ? v.cols[p][v.cols[p].length - n] : cardAt(v, p);

  /** The move that puts the held cards on `to`. A long run into an empty column shrinks to fit. */
  const into = (h: NonNullable<Held>, to: number): Step => {
    if (to >= HOME) return [h.from, HOME + suit(lead(h.from, h.count)), h.count];
    if (to < CELL && !v.cols[to].length && h.count > 1)
      return [h.from, to, Math.min(h.count, reach(v, to))];
    return [h.from, to, h.count];
  };
  const accepts = (to: number) => !!held && to !== held.from && legal(v, ...into(held, to));

  /** Where a run can go, best first. */
  const options = (from: number, n: number): Step[] => {
    const out: Step[] = [];
    const h = { from, count: n };
    const add = (to: number) => {
      const m = into(h, to);
      if (to !== from && legal(v, ...m)) out.push(m);
    };
    add(HOME);
    for (let i = 0; i < 8; i++) if (v.cols[i].length) add(i);
    const empty = v.cols.findIndex((c) => !c.length);
    const cell = v.cells.indexOf(-1);
    if (n === 1 && cell >= 0 && from < CELL) add(CELL + cell);
    if (empty >= 0 && (from >= CELL || n < v.cols[from].length)) add(empty);
    return out;
  };

  const pick = (p: number, index: number) => {
    const len = lengthOf(p);
    const n = p < CELL ? Math.min(most(p), len - index) : 1;
    if (held && held.from !== p) {
      if (accepts(p)) return go(into(held, p));
      const [f, t, k] = into(held, p);
      const said = why(v, f, t, k);
      if (!len || p >= HOME || keyed.current || said.startsWith('You can')) {
        hold(null);
        return setError(`${said}.`);
      }
    }
    if (!len || p >= HOME) return hold(null);
    if (held && held.from === p)
      return hold(keyed.current && held.count > 1 ? { from: p, count: held.count - 1 } : null);
    if (keyed.current) {
      let k = most(p);
      while (k > 1 && !options(p, k).some((m) => m[1] < CELL && v.cols[m[1]].length)) k--;
      return hold({ from: p, count: k });
    }
    if (p < CELL && len - index > most(p)) {
      hold(null);
      return setError('That card is covered. Move the cards on it first.');
    }
    const all = options(p, n);
    if (!all.length) {
      hold(null);
      const c = nameOf(lead(p, n));
      return setError(
        n > reach(v, -1)
          ? `You can move at most ${reach(v, -1)} at once now.`
          : `The ${c} has nowhere to go yet.`,
      );
    }
    go(all[0]);
  };

  const grab = (p: number) => (index: number | null) => {
    if (index === null) return hold(null);
    const n = p < CELL ? lengthOf(p) - index : 1;
    hold(n <= most(p) ? { from: p, count: n, drag: true } : null);
  };
  const back = () => {
    if (live && v.past.length) send(() => move('undo'));
  };
  const ask = () => {
    hold(null);
    let m: Step | null = plan.current.get(keyOf(v)) ?? null;
    if (!m) {
      const found = explore(v, 5000, visited.current);
      if (found.won) {
        let p = rootOf(v);
        for (const step of pathTo(found.end)) {
          plan.current.set(keyOf(p), step);
          p = after(p, step);
        }
      }
      m = found.end.first ?? explore(v, 300).end.first;
    }
    if (m) send(() => move('hint', m));
    else setError('No hint here. Try undoing a few moves.');
  };

  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'Escape' && (held || asking)) hold(null);
    else if (/^[1-8]$/.test(k)) {
      keyed.current = true;
      pick(Number(k) - 1, lengthOf(Number(k) - 1) - 1);
    } else if (/^[qwer]$/.test(k)) {
      keyed.current = true;
      pick(CELL + 'qwer'.indexOf(k), 0);
    } else if (k === 'f' && held) {
      keyed.current = true;
      pick(HOME, 0);
    } else return;
    return true;
  });

  const hinting = live && !held ? v.hint : null;
  useLayoutEffect(() => {
    const root = table.current;
    if (!root) return;
    for (const el of root.querySelectorAll('[data-hint]')) el.removeAttribute('data-hint');
    if (!hinting) return;
    const [from, , n] = hinting;
    const cards = [...root.querySelectorAll(`[data-pile="${from}"] .z-card`)];
    for (const c of cards.slice(-n)) c.setAttribute('data-hint', '');
  });

  let status = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (result) {
    if (count === 52) {
      status = 'All four suits are home.';
      tone = 'good';
    }
  } else if (!live) status = '';
  else if (asking) {
    status = 'Put every card back where it started?';
    tone = 'hold';
  } else if (held && !held.drag) {
    const c = nameOf(lead(held.from, held.count));
    status = `Holding the ${c}. Pick where it goes.`;
  } else if (hinting) {
    const [from, to, n] = hinting;
    const c = nameOf(lead(from, n));
    const u = to < CELL ? top(v.cols[to]) : -1;
    const where =
      to >= HOME
        ? 'to its foundation'
        : to >= CELL
          ? 'to a free cell'
          : u < 0
            ? 'to the empty column'
            : `onto the ${nameOf(u)}`;
    status = `Try moving the ${c} ${where}.`;
  } else if (done) status = auto ? 'Sending the rest home.' : 'Every card can go home now.';
  else if (blocked) {
    status = 'No moves left. Undo or start over.';
    tone = 'bad';
  } else if (!v.past.length) status = 'Tap a card to move it, or drag it where you want.';
  else status = 'Build down in alternating colors.';

  const pile = (p: number) => ({
    onPick: live ? (i: number) => pick(p, i) : undefined,
    onGrab: grab(p),
    selected: held && held.from === p ? (p < CELL ? lengthOf(p) - held.count : true) : false,
    target: held
      ? accepts(p) && (p < HOME || into(held, p)[1] === p)
      : !!hinting && hinting[1] === p,
    movable: live && most(p) > 0,
  });

  return (
    <Board accent="sky" width={640} className="freecell">
      <TableBar className="fc-bar">
        <b>{v.level ? LEVELS[v.level] : 'Today'}</b>
        <span>
          {v.moves} {v.moves === 1 ? 'move' : 'moves'}
        </span>
        <Meter label="Home" value={count} max={52} bar />
      </TableBar>
      <CardTable className="fc-table">
        <div
          ref={table}
          className="fc-cards"
          onKeyDownCapture={() => {
            keyed.current = true;
          }}
          onPointerDownCapture={() => {
            keyed.current = false;
          }}
        >
          <Piles columns={8} label="Cards">
            {v.cells.map((c, i) => (
              <div key={i} data-pile={CELL + i} className="fc-cell">
                <Pile
                  {...pile(CELL + i)}
                  cards={c < 0 ? [] : [face(c)]}
                  label={`Free cell ${i + 1}`}
                />
              </div>
            ))}
            {HOMES.map((f) => (
              <div key={f} data-pile={HOME + f}>
                <Pile
                  {...pile(HOME + f)}
                  cards={Array.from({ length: v.home[f] }, (_, r) => face(f * 13 + r))}
                  label={`Foundation for ${suitName(suitAt(f))}`}
                >
                  <SuitMark suit={suitAt(f)} className="fc-suit" />
                </Pile>
              </div>
            ))}
            {count < 52 &&
              v.cols.map((c, i) => (
                <div
                  key={i}
                  data-pile={i}
                  className="fc-col"
                  style={
                    {
                      '--fc-step': Math.max(0.4, Math.min(0.46, 3.6 / Math.max(1, c.length - 1))),
                    } as CSSProperties
                  }
                >
                  <Pile {...pile(i)} cards={c.map(face)} spread="down" label={`Column ${i + 1}`} />
                </div>
              ))}
          </Piles>
        </div>
      </CardTable>
      <Controls status={status} tone={tone} error={error} hints={v.hints}>
        {live && asking && (
          <>
            <ToolButton onClick={() => setAsking(false)}>Cancel</ToolButton>
            <Button
              primary
              onClick={() => {
                visited.current.clear();
                send(() => move('restart'));
              }}
            >
              Start over
            </Button>
          </>
        )}
        {live && !asking && (
          <>
            <ToolButton tool="undo" disabled={!v.past.length} onClick={back} />
            <ToolButton
              tool="reset"
              disabled={!v.past.length}
              onClick={() => {
                hold(null);
                setAsking(true);
              }}
            />
            {done ? (
              <Button primary onClick={() => send(() => move('complete'))}>
                Finish
              </Button>
            ) : blocked ? (
              <ToolButton onClick={() => send(() => move('quit'))}>End game</ToolButton>
            ) : (
              <HintButton disabled={!!v.hint} onClick={ask}>
                Hint
              </HintButton>
            )}
            {done && <AutoSwitch label="Auto-finish" auto />}
          </>
        )}
      </Controls>
    </Board>
  );
}
