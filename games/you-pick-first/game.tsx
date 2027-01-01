import { type CSSProperties, useRef } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  Figure,
  type FigureName,
  Seats,
  seatColor,
  useBeat,
  useBoardMotion,
  useConfirm,
  useDraft,
  useDragDrop,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  DRAW,
  KINDS,
  outcome,
  over,
  PRIZE,
  plus,
  ROUNDS,
  rows,
  SIZE,
  type Split,
  score,
  split,
  splitter,
  start,
  take,
  worth,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'You Pick First',
  description: 'Split four shapes into two piles. Your rival picks one, and you keep the other.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: acting,
  moves: {
    split(s, at: number[]) {
      split(s, at);
    },
    take(s, pile: number, { seat, random }) {
      take(s, seat, pile, random);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => choose(s, seat, strength, random),
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const SHAPES: FigureName[] = ['disc', 'triangle', 'square', 'star'];
const NAMES = ['circle', 'triangle', 'square', 'star'];
const SIDES = ['Left', 'Right'];
const NONE: number[] = [];

const list = (t: number[]) => t.map((k) => NAMES[k]).join(', ');
const gain = (held: number[], t: number[]) => score(plus(held, t)) - score(held);
const minus = (held: number[], t: number[]) => {
  const out = held.slice();
  for (const k of t) out[k]--;
  return out;
};
const seatVar = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;
const owner = (l: Split, p: number) => (p === l.took ? 1 - l.by : l.by);

function Shape({ k, fill = 'var(--z-paper)' }: { k: number; fill?: string }) {
  return (
    <span className="y-shape" data-piece={`k${k}`}>
      <Figure name={SHAPES[k]} color={fill} />
    </span>
  );
}

/** Which places of the draw sit in each offered pile. */
function placesOf(draw: number[], piles: number[][]) {
  const free = draw.map((_, i) => i);
  return piles.map((p) =>
    p
      .map(
        (k) =>
          free.splice(
            free.findIndex((i) => draw[i] === k),
            1,
          )[0],
      )
      .sort((a, b) => a - b),
  );
}

export default function View({ state, move, result, me }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const root = useRef<HTMLDivElement>(null);
  useBoardMotion(root);

  const told = (l: Split, held: number[][]) => {
    const who = 1 - l.by;
    const got = gain(minus(held[who], l.piles[l.took]), l.piles[l.took]);
    return `${table.say(who, 'took', 'took')} the ${SIDES[l.took].toLowerCase()} pile${got ? ` for +${got}` : ''}.`;
  };
  const beat = useBeat(state, (was, now) => {
    if (now.round === was.round || !now.last) return null;
    const who = 1 - now.last.by;
    return { by: who, text: told(now.last, now.held) };
  });

  const { last, round } = state;
  const done = over(state);
  const holding = !!last && (done || (beat.busy && beat.now?.by === 1 - last.by));
  const shown = holding ? round - 1 : round;
  // Shapes wait in their piles while a pick is told, then move to the board.
  const held =
    holding && !done
      ? state.held.map((h, s) => minus(h, last!.piles[owner(last!, 0) === s ? 0 : 1]))
      : state.held;
  const active = table.active && !beat.busy;
  const turn = acting(state);
  const by = splitter(shown);
  const splitting = active && !state.piles;
  const picking = active && !!state.piles;

  const [moved, setMoved] = useDraft<number[]>(NONE);
  const [aim, setAim] = useDraft<number | null>(null);
  const takeNow = (p: number) => send(() => move('take', p));
  const pick = useConfirm<number>(takeNow);
  useKeepFocus(active && `${round}${!!state.piles}`);

  const draw = holding ? [...last!.piles[0], ...last!.piles[1]].sort((a, b) => a - b) : state.draw;
  const offer = holding ? last!.piles : state.piles;
  const places = offer
    ? placesOf(draw, offer)
    : [0, 1].map((p) => draw.map((_, i) => i).filter((i) => moved.includes(i) === (p === 1)));
  const piles = places.map((p) => p.map((i) => draw[i]));
  const ready = splitting && moved.length > 0 && moved.length < DRAW;

  const put = (i: number, p: number) => {
    const rest = moved.filter((j) => j !== i);
    setMoved(p === 1 ? [...rest, i] : rest);
  };
  const flip = (i: number) => put(i, moved.includes(i) ? 0 : 1);
  useDragDrop(root, splitting ? (i, p) => put(Number(i), Number(p)) : undefined);
  const offerUp = () => ready && send(() => move('split', moved));

  useKeys(
    active
      ? (key) => {
          const n = Number(key) - 1;
          if (picking && (n === 0 || n === 1)) takeNow(n);
          else if (splitting && n >= 0 && n < DRAW) flip(n);
          else if (ready && key === 'Enter') offerUp();
          else if (splitting && key === 'Escape') setMoved(NONE);
          else return false;
          return true;
        }
      : undefined,
  );

  const look = picking ? (pick.held ?? aim) : null;
  const coming =
    look === null ? null : held.map((h, s) => plus(h, piles[s === turn ? look : 1 - look]));

  // What each seat got from the latest split.
  const fresh = [0, 1].map((s) =>
    last && !(holding && !done)
      ? plus([0, 0, 0, 0], last.piles[owner(last, 0) === s ? 0 : 1])
      : [0, 0, 0, 0],
  );

  const side = (s: number, k: number) => {
    const n = held[s][k];
    const after = coming ? coming[s][k] : n;
    const size = SIZE[k];
    // A set just filled stays on show. Otherwise the next, empty one does.
    const full = after > 0 && after % size === 0 && (done || after > n || fresh[s][k] > 0);
    const base = full ? after - size : after - (after % size);
    const pts = worth(after, k);
    const more = pts > worth(n, k);
    const words = `${table.whose(s)} ${NAMES[k]}s: ${rows(n, k)} full, ${n % size} of ${size} toward the next, ${worth(n, k)} points`;
    return (
      <div
        className="y-side"
        data-side={s}
        data-spent={(done && !full) || undefined}
        role="img"
        aria-label={words}
        style={seatVar(s)}
      >
        <span className="y-slots" data-full={full || undefined}>
          {Array.from({ length: size }, (_, j) => {
            const at = base + j;
            const isNew = at < n && at >= n - fresh[s][k];
            return (
              <span
                key={j}
                className="y-slot"
                data-place={10 + s * 20 + k * 5 + j}
                data-count={at < n ? 1 : 0}
                data-new={isNew || undefined}
                data-ghosted={at >= n && at < after ? true : undefined}
              >
                <Shape k={k} fill={at < after ? seatColor(s) : 'transparent'} />
              </span>
            );
          })}
        </span>
        <b
          key={more ? 'more' : pts}
          className={pts && !more ? 'y-pts z-bump' : 'y-pts'}
          data-more={more || undefined}
          data-none={!pts || undefined}
        >
          {pts || '–'}
        </b>
      </div>
    );
  };

  const pile = (p: number) => {
    const mine = places[p];
    const shapes = mine.map((i) =>
      splitting ? (
        <button
          key={i}
          type="button"
          className="y-token"
          data-place={i}
          data-grab={i}
          aria-label={`Move ${NAMES[draw[i]]} to the ${SIDES[1 - p].toLowerCase()} pile`}
          onClick={(e) => {
            flip(i);
            if (e.detail === 0)
              setTimeout(
                () => root.current?.querySelector<HTMLElement>(`[data-grab="${i}"]`)?.focus(),
                0,
              );
          }}
        >
          <Shape k={draw[i]} />
        </button>
      ) : (
        <span key={i} className="y-token" data-place={i}>
          <Shape k={draw[i]} fill={holding ? seatColor(owner(last!, p)) : undefined} />
        </span>
      ),
    );
    const showGain = ready || (!!offer && !holding);
    const foot = (
      <span className="y-gains">
        {holding ? (
          <span className="y-gain" data-own style={seatVar(owner(last!, p))}>
            {p === last!.took ? 'Picked' : 'Kept'}
          </span>
        ) : showGain ? (
          [0, 1].map((s) => {
            const g = gain(held[s], piles[p]);
            return g ? (
              <span key={s} className="y-gain" data-seat={s} style={seatVar(s)}>
                +{g}
              </span>
            ) : null;
          })
        ) : splitting && !mine.length ? (
          <span className="y-empty">Move shapes here</span>
        ) : null}
      </span>
    );
    const body = (
      <>
        <span className="y-tokens" data-n={mine.length}>
          {shapes}
        </span>
        {foot}
      </>
    );
    if (picking) {
      const said = [0, 1].map((s) => `${table.name(s)} +${gain(held[s], piles[p])}`).join(', ');
      return (
        <button
          key={p}
          type="button"
          className="y-pile"
          data-pile={p}
          aria-pressed={pick.held === p}
          aria-label={`Take ${SIDES[p].toLowerCase()} pile: ${list(piles[p])}. ${said}`}
          onClick={() => pick.press(p)}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setAim(p)}
          onPointerLeave={() => setAim(null)}
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAim(p)}
          onBlur={() => setAim(null)}
        >
          {body}
        </button>
      );
    }
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
      <div
        key={p}
        className="y-pile"
        role="group"
        data-pile={p}
        data-drop={splitting ? p : undefined}
        data-empty={!mine.length || undefined}
        data-taken={holding ? owner(last!, p) : undefined}
        style={holding ? seatVar(owner(last!, p)) : undefined}
        aria-label={`${SIDES[p]} pile${mine.length ? `: ${list(piles[p])}` : ', empty'}`}
      >
        {body}
      </div>
    );
  };

  const total = held.map(score);
  const lead = total[0] === total[1] ? null : total[0] > total[1] ? 0 : 1;
  const next = holding ? state.draw : state.next;
  let hint: string;
  if (done)
    hint =
      lead === null
        ? `A draw at ${total[0]} each.`
        : `${table.say(lead, 'win', 'wins')} ${total[lead]} to ${total[1 - lead]}.`;
  else if (result) hint = 'The match ended early.';
  else if (!active) hint = table.waiting;
  else if (splitting) {
    const news =
      last && !moved.length && (table.shared || 1 - last.by !== me)
        ? told(last, held)
        : table.turnOf(turn);
    hint = ready
      ? 'Offer these piles, or move more shapes.'
      : moved.length
        ? 'Leave at least one shape in each pile.'
        : `${news} Split these into two piles.`;
  } else if (pick.held !== null) hint = 'Tap again to take this pile.';
  else hint = `${table.turnOf(turn)} Pick a pile to keep.`;

  return (
    <Board accent="stone" width={480} className="you-pick-first">
      <Seats
        scores={total}
        beat={beat}
        notes={[0, 1].map((s) => {
          if (!done) return s === by ? 'Splits' : 'Picks';
          const sets = held[s].reduce((a, n, k) => a + rows(n, k), 0);
          return sets === 1 ? '1 set' : `${sets} sets`;
        })}
      />
      <div className="y-table z-grow" ref={root}>
        <div className="y-board">
          <div className="y-key" aria-hidden="true">
            Points per set
          </div>
          {KINDS.map((k) => (
            <div key={k} className="y-line">
              {side(0, k)}
              <span
                className="y-prize"
                role="img"
                aria-label={`${SIZE[k]} ${NAMES[k]}s score ${PRIZE[k]}`}
              >
                {PRIZE[k]}
              </span>
              {side(1, k)}
            </div>
          ))}
        </div>
        <div className="y-bar">
          <span className="y-round">
            Split {shown + 1} of {ROUNDS}
          </span>
          <span
            className="y-next"
            role="img"
            aria-label={next.length ? `Next split: ${list(next)}` : 'Last split'}
          >
            {next.length ? (
              <>
                Next
                <span className="y-next-shapes">
                  {next.map((k, i) => (
                    <span key={i} className="y-mini" data-place={60 + i}>
                      <Shape k={k} />
                    </span>
                  ))}
                </span>
              </>
            ) : (
              'Last split'
            )}
          </span>
        </div>
        <div className="y-piles">{[0, 1].map(pile)}</div>
      </div>
      <Controls status={hint} beat={beat} height={112} className="y-controls">
        {ready && (
          <Button primary onClick={offerUp}>
            Offer piles
          </Button>
        )}
        {picking && pick.held !== null && (
          <Button primary onClick={() => pick.confirm()}>
            Take {SIDES[pick.held].toLowerCase()} pile
          </Button>
        )}
      </Controls>
    </Board>
  );
}
