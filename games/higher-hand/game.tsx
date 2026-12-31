import type { ReactNode } from 'react';
import {
  AutoSwitch,
  Badge,
  Board,
  Button,
  CardField,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  type PlayingCard,
  Reference,
  Row,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  TableBar,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  usePick,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { answer, onlyBombs, opening, usable } from './choose';
import {
  acting,
  climbOf,
  HAND_SIZE,
  lay,
  leader,
  next,
  outcome,
  pass,
  type Scored,
  see,
  start,
  type Turn,
  toBeat,
} from './rules';
import {
  aName,
  count,
  isBomb,
  kindOf,
  nameOf,
  needFor,
  problem,
  shapeOf,
  shapesIn,
} from './shapes';
import './style.css';

export const game = defineGame({
  name: 'Higher Hand',
  description: 'Beat each play with a higher one and be the first to empty your hand.',
  seats: [3, 4],
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'round', label: 'One hand per player' },
        { value: 'one', label: 'A single hand' },
      ],
      default: 'round',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, settings.length === 'one' ? 1 : seats, random),
  turn: acting,
  moves: {
    play(s, cards: PlayingCard[], { seat }) {
      lay(s, seat, cards);
    },
    pass(s, _, { seat }) {
      pass(s, seat);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.scored) return ['next'];
    const cards = choose(v, seat, strength, random);
    return cards ? ['play', cards] : ['pass'];
  },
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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const names = (cards: readonly PlayingCard[]) => cards.map(cardName).join(', ');

const GUIDE: { name: string; cards: PlayingCard[]; note: string }[] = [
  { name: 'Single', cards: ['7S'], note: 'Any card' },
  { name: 'Pair', cards: ['9H', '9C'], note: 'Two alike' },
  { name: 'Run', cards: ['4D', '5S', '6H'], note: '3 or more in a row' },
  { name: 'Three of a kind', cards: ['QS', 'QH', 'QC'], note: 'Beats all of these' },
];

const REFERENCE = [
  { label: 'Rank, low to high', value: '3 … K A 2' },
  { label: 'Single or pair', value: 'Beat with a higher one' },
  { label: 'Run of 3 or more, no 2s', value: 'Higher run, same length' },
  { label: 'Three of a kind', value: 'Beats any of those' },
  { label: 'Four of a kind', value: 'Beats three of a kind' },
  { label: 'Everyone else passes', value: 'Lead anything' },
  { label: 'First one out', value: '1 point per card left' },
];

function Recap({ scored, last }: { scored: Scored; last: Turn }) {
  const table = useTable();
  return (
    <div className="hh-recap">
      <Heading
        kicker={`${table.say(scored.winner, 'went', 'went')} out with ${aName(shapeOf(last.cards)!)}`}
      >
        {table.say(scored.winner, 'score', 'scores')} {plural(scored.points, 'point')}
      </Heading>
      <ul aria-label="Cards held at the end">
        {scored.hands.map((h, i) =>
          h.length ? (
            <li key={i}>
              <div>
                <SeatTag seat={i}>{table.name(i)}</SeatTag>
                <b>{plural(h.length, 'card')}</b>
              </div>
              <CardField
                className={h.length > 8 ? 'hh-many' : undefined}
                groups={[{ cards: h, label: names(h) }]}
                size={44}
                label={`${table.whose(i)} cards`}
              />
            </li>
          ) : null,
        )}
      </ul>
    </div>
  );
}

function Guide() {
  return (
    <ul className="hh-guide" aria-label="What you can play">
      {GUIDE.map((g) => (
        <li key={g.name}>
          <CardField groups={[{ cards: g.cards, label: g.name }]} size={48} label={g.name} />
          <b>{g.name}</b>
          <small>{g.note}</small>
        </li>
      ))}
    </ul>
  );
}

export default function View({ state, me, result, move, seq }: ViewProps<typeof game>) {
  const { hand, rounds, turns, cards, scores } = state;
  const seats = scores.length;
  const table = useTable();
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));

  // Plays set the pace. Passes show along with the play before them.
  const plays = turns.filter((t) => t.cards.length);
  const pace = usePace(plays, hand, 650);
  const busy = pace.busy;
  const upTo = pace.shown < plays.length ? turns.indexOf(plays[pace.shown]) : turns.length;
  const seen = turns.slice(0, upTo);
  const climb = climbOf(seen, seats);
  const top: Turn | undefined = climb.plays[climb.plays.length - 1];
  const under: Turn | undefined = climb.plays[climb.plays.length - 2];
  const facing = toBeat(climb);
  const on = facing ? shapeOf(facing.cards) : null;

  const left = state.left.slice();
  for (const t of turns.slice(upTo)) left[t.seat] += t.cards.length;

  const scored = busy ? null : state.scored;
  const active = table.active && !busy;
  const playing = active && !scored;
  const over = !!result && !busy;
  useKeepFocus(active && `${seq}`);

  const options = playing ? shapesIn(count(cards), on) : [];
  const pick = usePick(cards, HAND_SIZE, seq);
  const picked = playing ? pick.picked : [];
  const why = picked.length ? problem(picked, on) : null;
  const chosen = picked.length && !why ? shapeOf(picked) : null;
  const stuck = playing && !options.length;

  const layDown = () => {
    if (chosen) send(() => move('play', picked));
  };
  const skip = () => send(() => move('pass'));
  const auto = useAuto(stuck && skip, { auto: true, wait: 1000 });

  const press = (c: PlayingCard) => {
    setError('');
    pick.set(on ? answer(cards, picked, c, on, options) : opening(cards, picked, c));
  };
  useKeys((k, e) => {
    if (e.repeat || !playing) return;
    const key = k.toLowerCase();
    if (key === 'p' && on) skip();
    else if ((key === 'enter' || key === 'l') && chosen) layDown();
    else if (key === 'escape' && picked.length) pick.clear();
    else return;
    return true;
  });

  const told = (t: Turn) => `${table.name(t.seat)} played ${aName(shapeOf(t.cards)!)}.`;
  const need = on ? needFor(on) : '';

  let hint: ReactNode;
  if (error) hint = error;
  else if (busy)
    hint =
      top && top.seat !== me ? told(top) : `${table.name(pace.next ?? top?.seat ?? 0)} is playing…`;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (scored) {
    if (result) hint = rounds > 1 ? `Final scores after ${rounds} hands.` : 'The hand is over.';
    else if (active) hint = `${table.say(leader(hand + 1, seats), 'lead', 'leads')} the next hand.`;
    else hint = 'Waiting for the others…';
  } else if (!playing) hint = table.waiting;
  else if (stuck)
    hint = auto ? 'Nothing in your hand beats that. Passing…' : 'Nothing in your hand beats that.';
  else if (why) hint = `${why}.`;
  else if (chosen)
    hint =
      picked.length === cards.length
        ? `Play ${picked.length === 1 ? 'it' : 'these'} to go out!`
        : isBomb(chosen)
          ? chosen.size === 4
            ? 'Four of a kind beats even three of a kind.'
            : 'Three of a kind beats any single, pair, or run.'
          : on
            ? `That beats ${aName(on)}.`
            : `Lead with ${aName(chosen)}?`;
  else if (!on)
    hint = climb.over
      ? 'Everyone passed. Lead anything.'
      : `${table.turnOf(me!)} Choose cards to lead.`;
  else if (onlyBombs(options, on))
    hint = `Only your ${kindOf(options[0]).toLowerCase()} beats that. Play it or pass?`;
  else hint = `Play ${need}, or pass.`;

  const shownScores = scores.map((p, i) =>
    busy && state.scored?.winner === i ? p - state.scored.points : p,
  );
  const many = rounds > 1;
  const topShape = top && shapeOf(top.cards)!;
  const passed = climb.passed.map((s) => table.name(s));
  const span = (t: Turn) => 1 + 0.45 * (t.cards.length - 1);
  const wide = top ? span(top) + (under && !climb.over ? 0.6 * span(under) + 0.3 : 0) : 1;
  const size = Math.round(Math.min(84, 320 / wide));

  return (
    <Board accent="clay" width={640} className="higher">
      <Seats
        compact
        scores={many ? shownScores : left}
        notes={
          over && many
            ? undefined
            : left.map((n) => (many ? plural(n, 'card') : n === 1 ? 'card' : 'cards'))
        }
        turn={busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label={many ? 'Scores' : 'Cards left'}
      />
      <TableBar>
        <span>{many ? `Hand ${hand + 1} of ${rounds}` : 'One hand'}</span>
        <span>3 is low, 2 is high</span>
      </TableBar>

      <CardTable className="hh-table">
        {scored ? (
          <Recap scored={scored} last={turns[turns.length - 1]} />
        ) : top && topShape ? (
          <div className="hh-climb" data-over={climb.over || undefined}>
            <div className="hh-who">
              <SeatTag seat={top.seat}>{table.name(top.seat)}</SeatTag>
              <Badge tone={isBomb(topShape) ? 'accent' : undefined}>{kindOf(topShape)}</Badge>
            </div>
            <div className="hh-top">
              {under && !climb.over && (
                <CardField
                  className="hh-under"
                  size={Math.round(size * 0.6)}
                  label="Beaten play"
                  groups={[
                    {
                      cards: under.cards,
                      dim: true,
                      label: `${table.whose(under.seat)} ${nameOf(shapeOf(under.cards)!)}`,
                    },
                  ]}
                />
              )}
              <CardField
                size={size}
                label={climb.over ? 'Last play' : 'Play to beat'}
                groups={[
                  {
                    cards: top.cards,
                    dim: climb.over,
                    label: `${table.whose(top.seat)} ${kindOf(topShape).toLowerCase()}: ${names(top.cards)}`,
                  },
                ]}
              />
            </div>
            <p className="hh-news">
              {climb.over
                ? `Nobody beat ${top.seat === me ? 'your' : table.whose(top.seat)} ${nameOf(topShape)}.`
                : passed.length
                  ? `${passed.join(' and ')} passed.`
                  : under
                    ? `Beat ${under.seat === me ? 'your' : table.whose(under.seat)} ${nameOf(shapeOf(under.cards)!)}.`
                    : `${table.name(top.seat)} led.`}
            </p>
          </div>
        ) : (
          <Guide />
        )}
      </CardTable>

      <Status error={!!error} turn={active && me} done={over}>
        {hint}
      </Status>

      {scored && !result && active && (
        <Button primary onClick={() => send(() => move('next'))}>
          Deal hand {hand + 2}
        </Button>
      )}

      {me !== null && !scored && (
        <>
          <Hand
            cards={cards}
            deal={hand}
            onPlay={playing ? press : undefined}
            selected={pick.has}
            playable={playing && on ? (c) => usable(options, c) : undefined}
            onRefuse={() =>
              setError(need ? `That can't beat it. Play ${need}.` : 'Nothing beats four 2s.')
            }
            empty="No cards left"
          />
          {!result && (
            <Row className="hh-acts">
              {on ? (
                <Button primary={stuck} disabled={!playing} onClick={skip}>
                  Pass
                </Button>
              ) : (
                <Button disabled={!picked.length} onClick={() => pick.clear()}>
                  Clear
                </Button>
              )}
              <Button primary={!stuck} disabled={!chosen} onClick={layDown}>
                {chosen ? `Play ${nameOf(chosen)}` : 'Play'}
              </Button>
            </Row>
          )}
        </>
      )}

      {!over && !scored && (
        <div className="hh-foot">
          <Reference title="How to play">
            <Scorecard rows={REFERENCE} />
          </Reference>
          {me !== null && <AutoSwitch label="Auto-pass" auto />}
        </div>
      )}
    </Board>
  );
}
