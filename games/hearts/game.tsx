import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Card,
  cardName,
  defineGame,
  Hand,
  isRed,
  type Outcome,
  type Play,
  type PlayingCard,
  rankLabel,
  type SeatInfo,
  Seats,
  seatColor,
  suitName,
  suitOf,
  suitSymbol,
  Trick,
  type ViewProps,
  without,
} from 'zolvery';
import { choosePass, choosePlay } from './bot';
import {
  acting,
  directionOf,
  giver,
  LENGTHS,
  legal,
  next,
  outcome,
  PASS,
  pass,
  playCard,
  pointsIn,
  receiver,
  SEATS,
  type View as Seen,
  see,
  sorted,
  start,
  toPlay,
  winnerOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Hearts',
  description: 'Dodge every heart and the queen of spades, or take them all.',
  seats: 4,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'classic', label: 'To 100 points' },
        { value: 'short', label: 'To 50 points' },
        { value: 'single', label: 'One hand' },
      ],
      default: 'classic',
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 100, random),
  turn: acting,
  moves: {
    pass(s, cards: PlayingCard[], { seat }) {
      pass(s, seat, cards);
    },
    play(s, card: PlayingCard, { seat }) {
      playCard(s, seat, card);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'pass') return ['pass', choosePass(v, strength, random)];
    if (v.phase === 'scored') return ['next'];
    return ['play', choosePlay(v, seat, strength, random)];
  },
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const WAYS = ['', 'left', 'across', 'right'];
const ARROWS = ['', 'M19 12H5m6-6-6 6 6 6', 'M12 19V5m-6 6 6-6 6 6', 'M5 12h14m-6-6 6 6-6 6'];
/** How long a finished trick stays on the table. */
const LINGER = 1300;

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const tint = (seat: number) => ({ '--seat': seatColor(seat) }) as CSSProperties;

/** True for a moment after a trick finishes while this view is open. */
function useLinger(hand: number, done: number) {
  const key = hand * 100 + done;
  const [seen, setSeen] = useState(key);
  const lingering = done > 0 && seen < key;
  useEffect(() => {
    if (seen === key) return;
    if (!lingering) return setSeen(key);
    const t = setTimeout(() => setSeen(key), LINGER);
    return () => clearTimeout(t);
  }, [seen, key, lingering]);
  return lingering;
}

function Chips({ cards, from }: { cards: PlayingCard[]; from: string }) {
  return (
    <p className="h-got">
      <span>From {from}</span>
      {cards.map((c) => (
        <b key={c} role="img" aria-label={cardName(c)} data-red={isRed(c) || undefined}>
          {rankLabel(c)}
          {suitSymbol(suitOf(c))}
          {'\uFE0E'}
        </b>
      ))}
    </p>
  );
}

function Passing({
  state,
  me,
  picked,
  name,
  onDrop,
  children,
}: {
  onDrop: (c: PlayingCard) => void;
  children?: ReactNode;
  state: Seen;
  me: number | null;
  picked: PlayingCard[];
  name: (s: number) => string;
}) {
  const way = directionOf(state.hand);
  const shown = state.gave ?? picked;
  return (
    <div className="h-pass">
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-arrow">
        <path d={ARROWS[way]} />
      </svg>
      <h2>Pass {WAYS[way]}</h2>
      {me !== null && (
        <>
          <p>
            to <b style={tint(receiver(me, state.hand))}>{name(receiver(me, state.hand))}</b>
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div className="h-slots" role="group" aria-label="Cards to pass">
            {[0, 1, 2].map((i) =>
              shown[i] ? (
                state.gave ? (
                  <Card key={i} card={null} />
                ) : (
                  <Card
                    key={i}
                    card={shown[i]}
                    label={`Keep ${cardName(shown[i]).toLowerCase()}`}
                    onClick={() => onDrop(shown[i])}
                  />
                )
              ) : (
                <span key={i} className="h-slot" />
              ),
            )}
          </div>
        </>
      )}
      {children}
    </div>
  );
}

function Summary({
  state,
  seats,
  children,
}: {
  state: Seen;
  seats: SeatInfo[];
  children?: ReactNode;
}) {
  const last = state.history[state.history.length - 1];
  const who = last.moon === null ? null : seats[last.moon].name;
  return (
    <div className="h-summary">
      <h2>{who ? `${who} shot the moon!` : `Hand ${state.hand + 1} scored`}</h2>
      <table className="h-table" aria-label={`Hand ${state.hand + 1} scores`}>
        <thead>
          <tr>
            <td />
            <th scope="col">This hand</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {seats.map((s) => (
            <tr key={s.seat} style={tint(s.seat)}>
              <th scope="row">
                <span>{s.name}</span>
              </th>
              <td data-tone={last.points[s.seat] ? undefined : 'good'}>+{last.points[s.seat]}</td>
              <td>
                <b>{state.scores[s.seat]}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {children}
    </div>
  );
}

function Final({ state, seats, winners }: { state: Seen; seats: SeatInfo[]; winners: number[] }) {
  return (
    <table className="h-table h-final" aria-label="Final scores">
      <thead>
        <tr>
          <td>Hand</td>
          {seats.map((s) => (
            <th
              key={s.seat}
              scope="col"
              style={tint(s.seat)}
              data-won={winners.includes(s.seat) || undefined}
            >
              <span>{s.name}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {state.history.map((h, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}</th>
            {h.points.map((p, seat) => (
              <td key={seat} data-tone={h.moon === seat ? 'good' : undefined}>
                {h.moon === seat ? (
                  <abbr title="Shot the moon" aria-label="0, shot the moon">
                    ☾ 0
                  </abbr>
                ) : (
                  p
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          {state.scores.map((v, seat) => (
            <td key={seat}>{v}</td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

export default function View({ state, me, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { phase, hand, cards, trick, done } = state;
  const active = myTurn && !result;
  // Other seats pass meanwhile, so a choice lasts for the whole hand.
  const [draft, setDraft] = useState<{ hand: number; cards: PlayingCard[] }>({ hand, cards: [] });
  const picked = draft.hand === hand ? draft.cards.filter((c) => cards.includes(c)) : [];
  const busy = useRef(false);
  const lingering = useLinger(hand, done.length);
  const keyed = useRef(false);

  const name = (s: number) => seats[s].name;
  const you = (s: number) => name(s) === 'You';
  const send = async (go: () => Promise<Outcome>) => {
    if (busy.current) return;
    busy.current = true;
    await go();
    busy.current = false;
  };

  const passing = phase === 'pass';
  const playing = phase === 'play';
  const options = playing && active ? legal(cards, state) : [];
  const canPlay = playing && active && !lingering;

  // Keyboard players keep their place from turn to turn.
  useEffect(() => {
    const key = () => {
      keyed.current = true;
    };
    const point = () => {
      keyed.current = false;
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', point, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', point, true);
    };
  }, []);
  // Bots may answer at once, so each stage counts as a new turn.
  const ready = active && !lingering ? `${hand}${phase}${done.length}` : '';
  useEffect(() => {
    if (!ready || !keyed.current) return;
    const at = document.activeElement;
    if (at && at !== document.body) return;
    const find = (q: string) => document.querySelector<HTMLButtonElement>(q);
    (find('.h-hand button:not(:disabled)') ?? find('.hearts button:not(:disabled)'))?.focus();
  }, [ready]);

  const toggle = (c: PlayingCard) =>
    setDraft({
      hand,
      cards: picked.includes(c) ? without(picked, c) : sorted([...picked, c]),
    });

  const last: Play[] | undefined = done[done.length - 1];
  const showLast = !!last && (lingering || (playing && !trick.length));
  const scored = phase === 'scored' && !lingering;
  const over = !!result && !lingering;
  const taker = showLast ? winnerOf(last) : null;
  const news =
    taker === null
      ? ''
      : `${name(taker)} took ${pointsIn(last!) ? pts(pointsIn(last!)) : 'the trick'}.`;

  const waiting = SEATS.filter((s) => (passing ? !state.passed[s] : !state.ready[s])).map(name);
  const way = WAYS[directionOf(hand)];

  let hint: string;
  if (lingering) hint = news;
  else if (passing) {
    if (!active) hint = `Waiting for ${list(waiting)}…`;
    else if (picked.length < PASS)
      hint = picked.length
        ? `Choose ${PASS - picked.length} more.`
        : `Choose three cards to pass ${way}.`;
    else hint = 'Ready to pass.';
  } else if (phase === 'scored') {
    hint = active ? 'Lowest score wins.' : `Waiting for ${list(waiting)}…`;
  } else if (!active) {
    const s = toPlay(state);
    hint = news || (trick.length ? `${name(s)} is playing…` : `${name(s)} leads…`);
  } else if (!trick.length) {
    if (!done.length)
      hint = `${directionOf(hand) ? '' : 'No passing this hand. '}Lead the two of clubs.`;
    else hint = `${news} ${you(me!) ? 'Your lead.' : `${name(me!)} leads next.`}`;
  } else {
    const led = suitOf(trick[0].card);
    const whose = you(me!) ? 'Your turn.' : `${name(me!)}, your turn.`;
    hint =
      suitOf(options[0]) === led
        ? `${whose} Follow ${suitName(led)}.`
        : `${whose} No ${suitName(led)}, so play ${done.length ? 'anything' : 'a card without points'}.`;
  }

  const scores = SEATS.map((s) =>
    state.target === 0 ? (
      phase === 'scored' && !lingering ? (
        state.scores[s]
      ) : (
        state.taken[s]
      )
    ) : scored ? (
      state.scores[s]
    ) : (
      <>
        {state.taken[s] > 0 && (
          <small className="h-taken" title="Points this hand">
            +{state.taken[s]}
          </small>
        )}
        {state.scores[s] - (phase === 'scored' ? state.history[hand].points[s] : 0)}
      </>
    ),
  );

  if (over) {
    return (
      <Board className="hearts">
        <Seats scores={state.scores} />
        <p className="h-hint" role="status">
          {result.forfeit !== undefined
            ? 'The match ended early.'
            : state.history.at(-1)?.moon != null && state.target === 0
              ? `${name(state.history[0].moon!)} shot the moon!`
              : 'Lowest score wins.'}
        </p>
        {state.history.length > 0 && <Final state={state} seats={seats} winners={result.winners} />}
      </Board>
    );
  }

  return (
    <Board className="hearts">
      <Seats scores={scores} />
      <div className="h-meta">
        <span>{state.target ? `Hand ${hand + 1} · Game to ${state.target}` : 'One hand'}</span>
        {playing && me !== null && state.got && !done.length ? (
          <Chips cards={state.got} from={name(giver(me, hand))} />
        ) : (
          (playing || lingering) && (
            <span data-broken={state.broken || undefined}>
              {state.broken ? 'Hearts broken' : 'Hearts not broken'}
            </span>
          )
        )}
      </div>

      <section className="h-table-area" aria-label="Table">
        {passing ? (
          <Passing state={state} me={me} picked={picked} name={name} onDrop={toggle}>
            {active && (
              <Button
                primary
                disabled={picked.length < PASS}
                onClick={() => send(() => move('pass', picked))}
              >
                Pass {way} <small>{picked.length}/3</small>
              </Button>
            )}
          </Passing>
        ) : scored ? (
          <Summary state={state} seats={seats}>
            {active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 2}
              </Button>
            )}
          </Summary>
        ) : (
          <Trick
            key={showLast ? done.length - 1 : done.length}
            plays={showLast ? last : trick}
            winner={taker}
            label={showLast ? 'Last trick' : 'Trick'}
            empty={directionOf(hand) ? 'Waiting for the two of clubs' : 'No passing this hand'}
          />
        )}
      </section>

      <div className="h-under">
        <p className="h-hint" role="status">
          {hint}
        </p>
      </div>

      {me !== null && !scored && (
        <div className="h-hand">
          <Hand
            cards={cards}
            onPlay={
              passing && active ? toggle : canPlay ? (c) => send(() => move('play', c)) : undefined
            }
            selected={passing && active ? (c) => picked.includes(c) : undefined}
            playable={
              passing && active
                ? (c) => picked.length < PASS || picked.includes(c)
                : canPlay
                  ? (c) => options.includes(c)
                  : undefined
            }
          />
        </div>
      )}
    </Board>
  );
}
