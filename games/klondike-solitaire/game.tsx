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
  advise,
  apply,
  built,
  complete,
  DRAW,
  distinctDays,
  draw,
  face,
  forDay,
  HOME,
  hint,
  legal,
  lifted,
  outcome,
  restart,
  resuit,
  STOCK,
  type Step,
  see,
  seeded,
  start,
  suit,
  suitAt,
  top,
  undo,
  WASTE,
  why,
} from './rules';
import { solve } from './search';
import './style.css';

// `pnpm puzzles klondike-solitaire` finds these winnable deals.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'Klondike Solitaire',
  description: 'Build all four suits from ace to king in the classic card game.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: distinctDays(puzzles) },
  setup: ({ settings, random, daily, day }) => {
    const level = daily ? null : (settings.level as Strength);
    const seed = daily ? forDay(puzzles, day) : puzzles.pick(level!, random);
    return start(resuit(seeded(seed), random), level);
  },
  moves: {
    play: (s, step: Step) => apply(s, step),
    draw: (s) => draw(s),
    undo: (s) => undo(s),
    restart: (s) => restart(s),
    hint: (s) => hint(s, (t) => solve(t, 250)),
    complete: (s) => complete(s),
    quit: (s) => {
      s.over = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    if (v.ready) return ['complete'];
    if (v.stuck || v.moves > 700) return ['quit'];
    const m = advise(v);
    if (m) return ['play', m];
    const talon = v.stock + v.waste.length;
    return talon && v.idle <= talon ? ['draw'] : ['quit'];
  },
  boards: { today: { ...FASTEST_SOLVE, title: 'Fastest win' } },
});

const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const HOMES = [2, 3, 0, 1];
type Held = { from: number; count: number; drag?: boolean } | null;

const nameOf = (c: number) => cardName(face(c)).toLowerCase();

function Recycle() {
  return (
    <svg viewBox="0 0 24 24" className="kl-recycle" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5" />
    </svg>
  );
}

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<Held>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft(false);
  const keyed = useRef(false);
  const table = useRef<HTMLDivElement>(null);
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const count = built(v);
  const auto = useAuto(live && v.ready && !held && (() => move('complete')), {
    auto: true,
    wait: 700,
  });

  const hold = (h: Held) => {
    setError(null);
    setAsking(false);
    setHeld(h);
  };
  const go = (m: Step) => {
    hold(null);
    send(() => (m[0] === STOCK ? move('draw') : move('play', m)));
  };
  const lengthOf = (p: number) =>
    p < WASTE ? v.cols[p].length : p === WASTE ? v.waste.length : v.home[p - HOME];
  const most = (p: number) => (p < WASTE ? v.cols[p].length - v.down[p] : Math.min(1, lengthOf(p)));

  /** Where a run can go, best first. Empty columns count once. */
  const options = (from: number, n: number): Step[] => {
    const out: Step[] = [];
    const c = lifted(v, from, n);
    if (c < 0) return out;
    if (legal(v, from, HOME + suit(c), n)) out.push([from, HOME + suit(c), n]);
    let empty = -1;
    for (let i = 0; i < 7; i++) {
      if (!legal(v, from, i, n)) continue;
      if (v.cols[i].length) out.push([from, i, n]);
      else if (empty < 0) empty = i;
    }
    if (empty >= 0) out.push([from, empty, n]);
    return out;
  };
  const accepts = (to: number) => {
    if (!held) return false;
    if (to >= HOME) {
      const c = lifted(v, held.from, held.count);
      return c >= 0 && legal(v, held.from, HOME + suit(c), held.count);
    }
    return legal(v, held.from, to, held.count);
  };
  const into = (h: NonNullable<Held>, to: number): Step => [
    h.from,
    to >= HOME ? HOME + suit(lifted(v, h.from, h.count)) : to,
    h.count,
  ];

  const pick = (p: number, index: number) => {
    const len = lengthOf(p);
    const n = p < WASTE ? Math.min(most(p), len - index) : 1;
    if (held && held.from !== p) {
      if (accepts(p)) return go(into(held, p));
      if (!len || p >= HOME || keyed.current) {
        const said = why(v, held.from, p, held.count);
        hold(null);
        return setError(`${said}.`);
      }
    }
    if (!len) return hold(null);
    if (held && held.from === p) {
      if (keyed.current) return hold(held.count > 1 ? { from: p, count: held.count - 1 } : null);
      if (n !== held.count) return hold({ from: p, count: n });
      const best = options(p, n)[0];
      return best ? go(best) : hold(null);
    }
    if (keyed.current) {
      let k = most(p);
      while (k > 1 && !options(p, k).length) k--;
      return hold({ from: p, count: k });
    }
    const all = options(p, n);
    if (!all.length) {
      hold(null);
      return setError(`The ${nameOf(lifted(v, p, n))} has nowhere to go yet.`);
    }
    // A tap plays the card. Cards on a foundation wait to be placed.
    if (p < HOME) return go(all[0]);
    hold({ from: p, count: n });
  };

  const grab = (p: number) => (index: number | null) => {
    if (index === null) return hold(null);
    const n = p < WASTE ? lengthOf(p) - index : 1;
    hold(n <= most(p) ? { from: p, count: n, drag: true } : null);
  };

  const turn = () => {
    if (v.stock || v.waste.length) go(DRAW);
  };
  const back = () => {
    if (live && v.back) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'd' || k === ' ') turn();
    else if (k === 'Escape' && (held || asking)) hold(null);
    else if (/^[1-7]$/.test(k)) {
      keyed.current = true;
      pick(Number(k) - 1, lengthOf(Number(k) - 1) - 1);
    } else if (k === 'w') {
      keyed.current = true;
      pick(WASTE, 0);
    } else if (k === 'f' && held && held.from < HOME) {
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
    const c = nameOf(lifted(v, held.from, held.count));
    status = `Holding the ${c}. Pick where it goes.`;
  } else if (hinting) {
    const [from, to, n] = hinting;
    if (from === STOCK) status = v.stock ? 'Try drawing a card.' : 'Try turning the waste over.';
    else {
      const c = nameOf(lifted(v, from, n));
      const u = to < WASTE ? top(v.cols[to]) : -1;
      status =
        to >= HOME
          ? `Try moving the ${c} to its foundation.`
          : u < 0
            ? `Try moving the ${c} to the empty column.`
            : `Try moving the ${c} onto the ${nameOf(u)}.`;
    }
  } else if (v.ready) status = auto ? 'Sending the rest home.' : 'Every card can go home now.';
  else if (v.stuck) {
    status = 'No useful moves left. Undo or start over.';
    tone = 'bad';
  } else if (!v.back) status = 'Tap a card to move it, or drag it where you want.';
  else status = 'Build down in alternating colors.';

  const pile = (p: number) => ({
    onPick: live ? (i: number) => pick(p, i) : undefined,
    onGrab: grab(p),
    selected: held && held.from === p ? (p < WASTE ? lengthOf(p) - held.count : true) : false,
    target: held
      ? p >= HOME
        ? accepts(p) && p === HOME + suit(lifted(v, held.from, held.count))
        : accepts(p)
      : !!hinting && hinting[0] !== STOCK && hinting[1] === p,
    movable: live && lengthOf(p) > 0,
  });

  // Long columns close up, keeping each index readable.
  const spacing = (i: number) => {
    const d = v.down[i];
    const u = Math.max(0, v.cols[i].length - d - 1);
    const down = Math.max(0.1, Math.min(0.18, (3.4 - u * 0.48) / Math.max(d, 1)));
    const up = Math.max(0.4, Math.min(0.48, (3.4 - d * down) / Math.max(u, 1)));
    return { '--kl-down': d, '--kl-up': u, '--kl-d': down, '--kl-u': up };
  };
  const vars = (o: Record<string, number>) => o as CSSProperties;

  return (
    <Board accent="leaf" width={600} className="klondike">
      <TableBar className="kl-bar">
        <b>{v.level ? LEVELS[v.level] : 'Today'}</b>
        <span>
          {v.moves} {v.moves === 1 ? 'move' : 'moves'}
        </span>
        <Meter label="Home" value={count} max={52} bar />
      </TableBar>
      <CardTable className="kl-table">
        <div
          ref={table}
          className="kl-cards"
          onKeyDownCapture={() => {
            keyed.current = true;
          }}
          onPointerDownCapture={() => {
            keyed.current = false;
          }}
        >
          <Piles columns={7} label="Cards">
            <div data-pile={STOCK} className="kl-stock">
              <Pile
                count={v.stock}
                label={v.stock ? `Stock, ${v.stock} left. Draw` : 'Turn the waste over'}
                movable={false}
                onPick={live && (v.stock || v.waste.length) ? turn : undefined}
              >
                {v.waste.length > 0 && <Recycle />}
              </Pile>
            </div>
            <div data-pile={WASTE}>
              <Pile {...pile(WASTE)} cards={v.waste.slice(-2).map(face)} label="Waste" />
            </div>
            <span />
            {HOMES.map((f) => (
              <div key={f} data-pile={HOME + f}>
                <Pile
                  {...pile(HOME + f)}
                  cards={Array.from({ length: v.home[f] }, (_, r) => face(f * 13 + r))}
                  label={`Foundation for ${suitName(suitAt(f))}`}
                >
                  <SuitMark suit={suitAt(f)} className="kl-suit" />
                </Pile>
              </div>
            ))}
            {count < 52 &&
              v.cols.map((c, i) => (
                <div key={i} data-pile={i} className="kl-col" style={vars(spacing(i))}>
                  <Pile
                    {...pile(i)}
                    cards={c.map((x) => (x < 0 ? null : face(x)))}
                    spread="down"
                    label={`Column ${i + 1}${v.down[i] ? `, ${v.down[i]} face down` : ''}`}
                  >
                    K
                  </Pile>
                </div>
              ))}
          </Piles>
        </div>
      </CardTable>
      <Controls status={status} tone={tone} error={error} hints={v.hints}>
        {live && asking && (
          <>
            <ToolButton onClick={() => setAsking(false)}>Cancel</ToolButton>
            <Button primary onClick={() => send(() => move('restart'))}>
              Start over
            </Button>
          </>
        )}
        {live && !asking && (
          <>
            <ToolButton tool="undo" disabled={!v.back} onClick={back} />
            <ToolButton
              tool="reset"
              disabled={!v.back}
              onClick={() => {
                hold(null);
                setAsking(true);
              }}
            />
            {v.ready ? (
              <Button primary onClick={() => send(() => move('complete'))}>
                Finish
              </Button>
            ) : v.stuck ? (
              <ToolButton onClick={() => send(() => move('quit'))}>End game</ToolButton>
            ) : (
              <HintButton
                disabled={!!v.hint}
                onClick={() => {
                  hold(null);
                  send(() => move('hint'));
                }}
              >
                Hint
              </HintButton>
            )}
            {v.ready && <AutoSwitch label="Auto-finish" auto />}
          </>
        )}
      </Controls>
    </Board>
  );
}
