import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  cardName,
  defineGame,
  FASTEST_SOLVE,
  HintButton,
  Meter,
  Pile,
  Piles,
  SuitMark,
  TableBar,
  ToolButton,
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
  DEAL,
  deal,
  distinctDays,
  face,
  forDay,
  hint,
  joins,
  KINDS,
  kindOf,
  legal,
  outcome,
  readBank,
  restart,
  resuit,
  runOf,
  STOCK,
  type Step,
  see,
  start,
  suitAt,
  top,
  undo,
  unpack,
  why,
  won,
} from './rules';
import { ahead } from './search';
import './style.css';

// `pnpm puzzles spider-solitaire` finds these winnable deals.
export const puzzles = readBank(bank);

export const game = defineGame({
  name: 'Spider Solitaire',
  description: 'Build runs from king down to ace across ten columns of cards.',
  settings: {
    size: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'short', label: 'Short, 1 deck' },
        { value: 'full', label: 'Full, 2 decks' },
      ],
      default: 'short',
    },
    suits: {
      type: 'choice',
      label: 'Suits',
      description: 'Two suits are harder, since only runs of one suit move together.',
      options: [
        { value: '1', label: '1 suit' },
        { value: '2', label: '2 suits' },
      ],
      default: '1',
    },
  },
  daily: { optional: true, attempts: 1, distinct: distinctDays(puzzles) },
  setup: ({ settings, random, daily, day }) => {
    const chosen = kindOf(`${settings.size}${settings.suits}`);
    const [kind, text] = daily ? forDay(puzzles, day) : [chosen, random.pick(puzzles[chosen])];
    const [d, plan] = unpack(text, kind);
    return start(resuit(d, kind, random), kind, daily, plan);
  },
  moves: {
    play: (s, step: Step) => apply(s, step),
    deal: (s) => deal(s),
    undo: (s) => undo(s),
    restart: (s) => restart(s),
    hint: (s) => hint(s, ahead),
    quit: (s) => {
      s.over = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    if (v.stuck || v.moves > 500) return ['quit'];
    const m = advise(v);
    return m ? ['play', m] : v.deals ? ['deal'] : ['quit'];
  },
  boards: { today: { ...FASTEST_SOLVE, title: 'Fastest win' } },
});

type Held = { from: number; count: number; drag?: boolean } | null;

const nameOf = (c: number) => cardName(face(c)).toLowerCase();

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<Held>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft(false);
  const keyed = useRef(false);
  const table = useRef<HTMLDivElement>(null);
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const kind = KINDS[v.kind];
  const over = won(v);
  const hold = (h: Held) => {
    setError(null);
    setAsking(false);
    setHeld(h);
  };
  const go = (m: Step) => {
    hold(null);
    send(() => (m[0] === STOCK ? move('deal') : move('play', m)));
  };
  const most = (p: number) => runOf(v.cols[p], v.down[p]);
  const lead = (p: number, n: number) => v.cols[p][v.cols[p].length - n];
  const empty = v.cols.findIndex((c) => !c.length);

  /** Cards a run can land on, best first. */
  const landings = (from: number, n: number): Step[] => {
    const c = lead(from, n);
    const worth = (to: number) =>
      (joins(c, top(v.cols[to])) ? 100 + most(to) : 0) - v.cols[to].length * 0.1;
    return v.cols
      .flatMap((col, to): Step[] => (col.length && legal(v, from, to, n) ? [[from, to, n]] : []))
      .sort((a, b) => worth(b[1]) - worth(a[1]));
  };
  const parkable = (from: number, n: number) => empty >= 0 && n < v.cols[from].length;
  const accepts = (to: number) => !!held && legal(v, held.from, to, held.count);

  /** The longest part of a run, up to `n`, that can land on a card. */
  const longest = (p: number, n: number) => {
    for (let k = n; k > 0; k--) if (landings(p, k).length) return k;
    return 0;
  };

  const pick = (p: number, index: number) => {
    const len = v.cols[p].length;
    const run = most(p);
    const n = Math.min(run, len - index);
    if (held && held.from !== p) {
      if (accepts(p)) return go([held.from, p, held.count]);
      if (!len || keyed.current) {
        const said = why(v, held.from, held.count);
        hold(null);
        return setError(`${said}.`);
      }
    }
    if (!len) return hold(null);
    if (held && held.from === p) {
      if (keyed.current) return hold(held.count > 1 ? { from: p, count: held.count - 1 } : null);
      if (n !== held.count) return hold({ from: p, count: n });
      const best = landings(p, n)[0] ?? (parkable(p, n) ? ([p, empty, n] as Step) : null);
      return best ? go(best) : hold(null);
    }
    const h = v.hint;
    if (keyed.current) {
      const k = h && h[0] === p ? h[2] : longest(p, run) || run;
      return hold({ from: p, count: k });
    }
    // A tap plays the hinted move, or else the best one.
    if (h && h[0] === p) return go(h);
    const k = longest(p, n) || longest(p, run);
    if (k) return go(landings(p, k)[0]);
    if (parkable(p, n)) return hold({ from: p, count: n });
    hold(null);
    setError(`The ${nameOf(lead(p, n))} has nowhere to go yet.`);
  };

  const grab = (p: number) => (index: number | null) => {
    if (index === null) return hold(null);
    const n = v.cols[p].length - index;
    hold(n <= most(p) ? { from: p, count: n, drag: true } : null);
  };
  const turn = () => {
    if (v.deals) go(DEAL);
  };
  const back = () => {
    if (live && v.back) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'd' || k === ' ') turn();
    else if (k === 'Escape' && (held || asking)) hold(null);
    else if (/^[0-9]$/.test(k)) {
      keyed.current = true;
      const p = (Number(k) + 9) % 10;
      pick(p, v.cols[p].length - 1);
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
    for (const c of cards.slice(-(n || 1))) c.setAttribute('data-hint', '');
  });

  let status = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (result) {
    if (over) {
      status = `All ${kind.runs === 4 ? 'four' : 'eight'} runs are finished.`;
      tone = 'good';
    }
  } else if (!live) status = '';
  else if (asking) {
    status = 'Put every card back where it started?';
    tone = 'hold';
  } else if (held && !held.drag) {
    status = `Holding the ${nameOf(lead(held.from, held.count))}. Pick where it goes.`;
  } else if (hinting) {
    const [from, to, n] = hinting;
    if (from === STOCK) status = 'Try dealing a new row.';
    else {
      const c = nameOf(lead(from, n));
      const u = top(v.cols[to]);
      status =
        u < 0
          ? `Try moving the ${c} to the empty column.`
          : `Try moving the ${c} onto the ${nameOf(u)}.`;
    }
  } else if (v.stuck) {
    status = 'No moves left. Undo or start over.';
    tone = 'bad';
  } else if (!v.back) status = 'Tap a card to move it, or drag it where you want.';
  else status = 'Build down from king to ace in one suit.';

  return (
    <Board accent="lilac" width={760} className="spider">
      <TableBar className="sp-bar">
        <b>{v.daily ? `Today, ${kind.suits === 1 ? '1 suit' : '2 suits'}` : kind.title}</b>
        <span>
          {v.moves} {v.moves === 1 ? 'move' : 'moves'}
        </span>
        <Meter label="Runs" value={v.home.length} max={kind.runs} bar />
      </TableBar>
      <CardTable className="sp-table">
        <div
          ref={table}
          className="sp-cards"
          data-suits={kind.suits}
          onKeyDownCapture={() => {
            keyed.current = true;
          }}
          onPointerDownCapture={() => {
            keyed.current = false;
          }}
        >
          <Piles columns={10} label="Cards">
            <div className="sp-top">
              <div data-pile={STOCK} className="sp-stock">
                <Pile
                  count={v.deals}
                  label={v.deals ? `Stock, ${v.deals} left. Deal` : 'Stock'}
                  movable={false}
                  onPick={live && v.deals ? turn : undefined}
                />
                <small className="z-pile-note">
                  {v.deals
                    ? `${v.deals} ${v.deals === 1 ? 'deal' : 'deals'} left`
                    : 'No deals left'}
                </small>
              </div>
              <Pile
                className="sp-home"
                cards={v.home.map((s) => face(s * 13 + 12))}
                spread="right"
                label={`Finished runs, ${v.home.length} of ${kind.runs}`}
              >
                <SuitMark suit={suitAt(0)} className="sp-suit" />
              </Pile>
            </div>
            {!over &&
              v.cols.map((c, i) => {
                const d = v.down[i];
                const u = Math.max(0, most(i) - 1);
                const mid = Math.max(0, c.length - d - 1 - u);
                return (
                  <div
                    key={i}
                    data-pile={i}
                    className="sp-col"
                    style={{ '--sp-down': d, '--sp-mid': mid, '--sp-up': u } as CSSProperties}
                  >
                    <Pile
                      cards={c.map((x) => (x < 0 ? null : face(x)))}
                      spread="down"
                      label={`Column ${i + 1}${d ? `, ${d} face down` : ''}`}
                      onPick={live ? (k) => pick(i, k) : undefined}
                      onGrab={grab(i)}
                      selected={held && held.from === i ? c.length - held.count : false}
                      target={held ? accepts(i) : !!hinting && hinting[1] === i}
                      movable={live && c.length > 0}
                    />
                  </div>
                );
              })}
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
            {v.stuck ? (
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
          </>
        )}
      </Controls>
    </Board>
  );
}
