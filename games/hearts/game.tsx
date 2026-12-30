import type { ReactNode } from 'react';
import {
  Board,
  Button,
  Card,
  CardChip,
  CardTable,
  cardName,
  defineGame,
  Hand,
  type Play,
  type PlayingCard,
  type SeatInfo,
  Seats,
  SeatTag,
  Status,
  SuitMark,
  suitName,
  suitOf,
  TableBar,
  Trick,
  type TrickRules,
  useDraft,
  useKeepFocus,
  usePick,
  useSend,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choosePass, choosePlay } from './bot';
import {
  acting,
  directionOf,
  giver,
  LENGTHS,
  legal,
  next,
  OPENER,
  outcome,
  PASS,
  pass,
  playCard,
  pointsIn,
  receiver,
  SEATS,
  type View as Seen,
  see,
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

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

function Passing({
  state,
  me,
  picked,
  onDrop,
  children,
}: {
  onDrop: (c: PlayingCard) => void;
  children?: ReactNode;
  state: Seen;
  me: number | null;
  picked: PlayingCard[];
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
            to <SeatTag seat={receiver(me, state.hand)} />
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div className="h-slots" role="group" aria-label="Cards to pass">
            {[0, 1, 2].map((i) =>
              shown[i] ? (
                state.gave ? (
                  <Card key={i} card={null} />
                ) : (
                  <Card
                    key={shown[i]}
                    card={shown[i]}
                    label={`Keep ${cardName(shown[i]).toLowerCase()}`}
                    onClick={() => onDrop(shown[i])}
                  />
                )
              ) : (
                <Card key={i} slot />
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
            <tr key={s.seat}>
              <th scope="row">
                <SeatTag seat={s.seat} />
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
            <th key={s.seat} scope="col" data-won={winners.includes(s.seat) || undefined}>
              <SeatTag seat={s.seat} />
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

const PLAIN: TrickRules = {};

export default function View({ state, me, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { phase, hand, cards, trick, done } = state;
  const active = myTurn && !result;
  // Other seats pass meanwhile, so a choice lasts for the whole hand.
  const pick = usePick(cards, PASS, hand);
  const send = useSend();
  const last: Play[] | undefined = done[done.length - 1];
  const shown = useTrick(
    trick,
    last && { plays: last, winner: winnerOf(last) },
    last ? `${hand}:${done.length}` : null,
    { rules: PLAIN },
  );
  const [refused, setRefused] = useDraft(
    '',
    `${hand}${phase}${done.length}.${trick.length}${!!state.gave}`,
  );

  const name = (s: number) => seats[s].name;
  const you = (s: number) => name(s) === 'You';
  const passing = phase === 'pass';
  const playing = phase === 'play';
  const options = playing && active ? legal(cards, state) : [];
  const busy = shown.busy;
  const canPlay = playing && active && !busy;
  const choosing = passing && active;

  // Bots may answer at once, so each stage counts as a new turn.
  useKeepFocus(active && !busy && `${hand}${phase}${done.length}`);

  const scored = phase === 'scored' && !busy;
  const over = !!result && !busy;
  const taken = shown.taken;
  const news = taken
    ? `${name(taken.winner)} took ${pointsIn(taken.plays) ? pts(pointsIn(taken.plays)) : 'the trick'}.`
    : '';

  const waiting = SEATS.filter((s) => (passing ? !state.passed[s] : !state.ready[s])).map(name);
  const way = WAYS[directionOf(hand)];
  const left = PASS - pick.picked.length;

  const why = () => {
    if (choosing) return 'Three cards chosen. Tap one to keep it.';
    if (!trick.length) return done.length ? "Hearts aren't broken yet." : 'Lead the two of clubs.';
    const led = suitOf(trick[0].card);
    return suitOf(options[0]) === led
      ? `Follow suit with ${suitName(led)}.`
      : 'No points on the first trick.';
  };

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (refused) hint = refused;
  else if (passing) {
    if (!active) hint = `Waiting for ${list(waiting)}…`;
    else if (left > 0)
      hint = pick.picked.length ? `Choose ${left} more.` : `Choose three cards to pass ${way}.`;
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
      scored ? (
        state.scores[s]
      ) : (
        state.taken[s]
      )
    ) : scored ? (
      state.scores[s]
    ) : (
      <>
        {state.scores[s] - (phase === 'scored' ? state.history[hand].points[s] : 0)}
        {state.taken[s] > 0 && (
          <small className="h-taken" title="Points this hand">
            +{state.taken[s]}
          </small>
        )}
      </>
    ),
  );

  if (over) {
    return (
      <Board fill className="hearts">
        <Seats scores={state.scores} compact />
        <Status>
          {result.forfeit !== undefined
            ? 'The match ended early.'
            : state.history.at(-1)?.moon != null && state.target === 0
              ? `${name(state.history[0].moon!)} shot the moon!`
              : 'Lowest score wins.'}
        </Status>
        {state.history.length > 0 && <Final state={state} seats={seats} winners={result.winners} />}
      </Board>
    );
  }

  const got = playing && me !== null && !done.length ? state.got : null;

  return (
    <Board fill className="hearts">
      <Seats scores={scores} turn={shown.lit} compact />
      <TableBar>
        <span>{state.target ? `Hand ${hand + 1} · Game to ${state.target}` : 'One hand'}</span>
        {got ? (
          <p className="h-got">
            <span>From {name(giver(me!, hand))}</span>
            {got.map((c) => (
              <CardChip key={c} card={c} />
            ))}
          </p>
        ) : (
          (playing || busy) && (
            <span className="h-broken" data-broken={state.broken || undefined}>
              <SuitMark suit="H" /> {state.broken ? 'Hearts broken' : 'Hearts not broken'}
            </span>
          )
        )}
      </TableBar>

      <CardTable steady className="h-table-area">
        {passing ? (
          <Passing
            state={state}
            me={me}
            picked={pick.picked}
            onDrop={(c) => {
              setRefused('');
              pick.toggle(c);
            }}
          >
            {active && (
              <Button
                primary
                disabled={!pick.full}
                onClick={() => send(() => move('pass', pick.picked))}
              >
                Pass {way} <small>{pick.picked.length}/3</small>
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
            {...shown.trick}
            empty={
              canPlay && cards.includes(OPENER)
                ? undefined
                : directionOf(hand)
                  ? 'Waiting for the two of clubs'
                  : 'No passing this hand'
            }
          />
        )}
      </CardTable>

      <Status className="h-hint" turn={active && !busy && me} error={!!refused && !busy}>
        {hint}
      </Status>

      {me !== null && !scored && (
        <Hand
          cards={cards}
          deal={hand}
          group={suitOf}
          mark={got ? (c) => got.includes(c) && 'just received' : undefined}
          onRefuse={() => setRefused(why())}
          {...(choosing
            ? {
                ...pick.hand,
                onPlay: (c: PlayingCard) => {
                  setRefused('');
                  pick.toggle(c);
                },
              }
            : canPlay
              ? {
                  onPlay: (c: PlayingCard) => send(() => move('play', c)),
                  playable: (c: PlayingCard) => options.includes(c),
                }
              : {})}
        />
      )}
    </Board>
  );
}
