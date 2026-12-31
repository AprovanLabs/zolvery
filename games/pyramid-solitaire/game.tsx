import type { CSSProperties } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  DIFFICULTY,
  defineGame,
  FASTEST_SOLVE,
  HintButton,
  Meter,
  Pile,
  Piles,
  puzzleBank,
  type Strength,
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
  canDraw,
  cardAt,
  DRAW,
  distinctDays,
  draw,
  face,
  forDay,
  GONE,
  hint,
  isKing,
  left,
  letter,
  one,
  outcome,
  pairs,
  places,
  play,
  removals,
  restart,
  resuit,
  SIZE,
  SPOTS,
  STOCK,
  type Step,
  see,
  start,
  undo,
  unpack,
  value,
  WASTE,
} from './rules';
import { solve } from './search';
import './style.css';

// `pnpm puzzles pyramid-solitaire` finds these winnable deals.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'Pyramid Solitaire',
  description: 'Clear a pyramid of cards by removing pairs that add up to 13.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: distinctDays(puzzles) },
  setup: ({ settings, random, daily, day }) => {
    const level = daily ? null : (settings.level as Strength);
    const [d, plan] = unpack(daily ? forDay(puzzles, day) : puzzles.pick(level!, random));
    return start(resuit(d, random), level, plan);
  },
  moves: {
    play: (s, step: Step) => play(s, step),
    draw: (s) => draw(s),
    undo: (s) => undo(s),
    restart: (s) => restart(s),
    hint: (s) => hint(s, (t) => solve(t, 400)),
    quit: (s) => {
      s.over = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    if (v.stuck) return ['quit'];
    const m = advise(v);
    return m ? ['play', m] : canDraw(v) ? ['draw'] : ['quit'];
  },
  boards: { today: { ...FASTEST_SOLVE, title: 'Fastest clear' } },
});

const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
type Held = { at: number; drag?: boolean } | null;

function Recycle() {
  return (
    <svg viewBox="0 0 24 24" className="py-recycle" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5" />
    </svg>
  );
}

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<Held>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft(false);
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const rest = left(v);
  const inStock = v.stock.length + v.spare;
  const drawable = canDraw(v);
  const options = removals(v);
  const hinting = live && (!held || v.hint?.includes(held.at)) ? v.hint : null;
  const mine = held ? cardAt(v, held.at) : GONE;
  const fits = (p: number) => !!held && p !== held.at && pairs(mine, cardAt(v, p));

  const hold = (h: Held) => {
    setError(null);
    setAsking(false);
    setHeld(h);
  };
  const go = (m: Step) => {
    setError(null);
    send(() => (m[0] === DRAW ? move('draw') : move('play', m)));
  };
  const tap = (p: number) => {
    const c = cardAt(v, p);
    if (c === GONE) return;
    if (isKing(c)) return go([p]);
    if (held?.at === p) return hold(null);
    if (held && fits(p)) return go([held.at, p]);
    hold({ at: p });
  };
  const turn = () => {
    if (drawable) go([DRAW]);
  };
  const back = () => {
    if (live && v.back) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'd' || k === ' ') turn();
    else if (k === 's') tap(STOCK);
    else if (k === 'w') tap(WASTE);
    else if (k === 'Escape' && (held || asking)) hold(null);
    else return;
    return true;
  });

  let status = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (result) {
    if (!rest) {
      status = 'The whole pyramid is gone.';
      tone = 'good';
    }
  } else if (!live) status = '';
  else if (asking) {
    status = 'Put every card back where it started?';
    tone = 'hold';
  } else if (held && !held.drag) {
    const n = value(mine);
    status = places(v).some(fits)
      ? `${letter(n)} needs ${one(13 - n)} to make 13.`
      : `No ${letter(13 - n)} is free for this ${letter(n)} yet.`;
  } else if (hinting) {
    if (hinting[0] === DRAW)
      status = inStock ? 'Try drawing a card.' : 'Try turning the waste over.';
    else if (hinting.length === 1) status = 'Try removing the marked king.';
    else {
      const [a, b] = hinting.map((p) => letter(value(cardAt(v, p))));
      status = `Try pairing the marked ${a} and ${b}.`;
    }
  } else if (v.stuck) {
    status = 'No pairs left. Undo or start over.';
    tone = 'bad';
  } else if (!options.length)
    status = inStock ? 'No pairs here. Draw a card.' : 'Turn the waste over for another pass.';
  else status = 'Pair cards that add up to 13. Kings go alone.';

  const card = (p: number, label: string) => {
    const marked = !!hinting?.includes(p) && held?.at !== p;
    return (
      <Pile
        cards={[face(cardAt(v, p))]}
        label={`${label}${marked ? ', hinted' : ''}`}
        selected={held?.at === p}
        target={!!held?.drag && fits(p)}
        movable={live && !isKing(cardAt(v, p))}
        onPick={live ? () => tap(p) : undefined}
        onGrab={(i) => hold(i === null ? null : { at: p, drag: true })}
      />
    );
  };
  const mark = (p: number) => (!!hinting?.includes(p) && held?.at !== p) || undefined;
  const again = v.passes === 1 ? '1 more pass' : `${v.passes} more passes`;

  return (
    <Board accent="sand" width={540} className="pyramid">
      <TableBar className="py-bar">
        <b>{v.level ? LEVELS[v.level] : 'Today'}</b>
        <span>{v.passes ? again : 'Last pass'}</span>
        <Meter label="Cleared" value={SIZE - rest} max={SIZE} bar />
      </TableBar>
      <CardTable className="py-table">
        <Piles columns={7} label="Cards" className="py-piles">
          <div className="py-cards">
            {v.cards.map((c, i) => {
              if (c === GONE) return null;
              const { x, row } = SPOTS[i];
              const free = cardAt(v, i) !== GONE;
              return (
                <div
                  key={i}
                  className="py-spot"
                  data-covered={!free || undefined}
                  data-hint={mark(i)}
                  style={{ '--x': x, '--row': row } as CSSProperties}
                >
                  {free ? (
                    card(i, `Row ${row + 1}`)
                  ) : (
                    <Pile cards={[face(c)]} label={`Row ${row + 1}, covered`} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="py-foot">
            <div
              data-hint={mark(DRAW)}
              data-call={(live && !options.length && drawable && !v.stuck) || undefined}
            >
              <Pile
                count={inStock}
                label={inStock ? `Draw, ${inStock} left` : 'Turn the waste over'}
                note={inStock ? `Draw (${inStock})` : drawable ? 'Turn over' : 'Empty'}
                movable={false}
                onPick={live && drawable ? turn : undefined}
              >
                {drawable && <Recycle />}
              </Pile>
            </div>
            <div data-hint={mark(STOCK)}>
              {inStock ? card(STOCK, 'Stock') : <Pile label="Stock" />}
              <small className="z-pile-note">Stock</small>
            </div>
            <div data-hint={mark(WASTE)}>
              {v.waste.length ? card(WASTE, 'Waste') : <Pile label="Waste" />}
              <small className="z-pile-note">Waste</small>
            </div>
          </div>
        </Piles>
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
