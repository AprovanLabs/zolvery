import { useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  defineGame,
  Hand,
  Heading,
  Meter,
  type PlayingCard,
  rankLabel,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  Steady,
  seatColor,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  answer,
  dare,
  type Ended,
  GOAL,
  HAND,
  next,
  outcome,
  pending,
  playCard,
  power,
  RULES,
  see,
  start,
  type Taken,
  tricksOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Trick and Tie',
  description: 'Three cards each, threes are highest, and one dare can stake the whole game.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: acting,
  moves: {
    play(s, card: PlayingCard, { seat }) {
      playCard(s, seat, card);
    },
    dare(s, _, { seat }) {
      dare(s, seat);
    },
    accept(s, _, { seat }) {
      answer(s, seat, true);
    },
    fold(s, _, { seat }) {
      answer(s, seat, false);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => (v.over ? ['next'] : choose(v, seat, strength, random)),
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

const ORDER = ['3', '2', 'A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4'];
const HOW: Record<Ended['how'], string> = {
  played: '',
  folded: 'By a fold',
  dared: 'Won the dare',
};

/** Every rank, strongest first, with the ones in play picked out. */
function Ladder({ held, led }: { held: string[]; led?: string }) {
  return (
    <div
      className="tt-ladder"
      role="img"
      aria-label={`Ranks from highest to lowest: ${ORDER.join(', ')}`}
    >
      <span>High</span>
      <ol>
        {ORDER.map((r) => (
          <li key={r} data-held={held.includes(r) || undefined} data-led={r === led || undefined}>
            {r}
          </li>
        ))}
      </ol>
      <span>Low</span>
    </div>
  );
}

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { hand, trick, done, over } = v;
  const last = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${hand}:${done.length}` : null, {
    rules: RULES,
    hold: over ? 1500 : 1000,
  });
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const [asking, setAsking] = useDraft(false);
  const busy = shown.busy;
  const active = table.active && !busy;
  const dared = !over && pending(v);
  const canPlay = active && !over && !dared;
  useKeepFocus(active && `${hand}.${done.length}.${dared}.${asking}.${over}`);
  useSound(v.dare, (was, now) => was === null && now !== null && 'knockHeavy');
  useSound(v.accepted, (was, now) => !was && now && 'go');

  const alone = me !== null && !table.shared;
  const ended = over ? v.history[v.history.length - 1] : null;
  const landed = ended && (!busy || shown.taken) ? ended : null;
  const recap = busy ? null : ended;
  const scores = v.scores.map((n, i) =>
    ended && !landed && ended.winner === i ? n - ended.points : n,
  );
  useSound(recap?.how === 'folded' ? hand : -1, (_, now) =>
    now >= 0 && alone && recap ? (recap.winner === me ? 'good' : 'bad') : null,
  );
  const headline = !ended
    ? ''
    : ended.winner === null
      ? 'Trick and tie'
      : `${table.say(ended.winner, 'win', 'wins')} ${ended.how === 'dared' ? 'the game' : '1 point'}`;
  const why = !ended
    ? ''
    : ended.winner === null
      ? 'Nobody scores.'
      : ended.how === 'folded'
        ? `${table.name(1 - ended.winner)} folded.`
        : ended.how === 'dared'
          ? 'The dare decided it.'
          : `${tricksOf(done, ended.winner)} ${tricksOf(done, ended.winner) === 1 ? 'trick' : 'tricks'} to ${tricksOf(done, 1 - ended.winner)}.`;
  const board = (turn?: readonly number[]) => (
    <Seats
      scores={scores}
      turn={turn}
      notes={scores.map((n, i) => (
        <Meter key={i} label="Points" value={n} max={GOAL} seat={i} hideLabel />
      ))}
    />
  );

  if (result && !busy) {
    const from = Math.max(0, v.history.length - 8);
    const rows = v.history.slice(from).map((h, i) => ({
      label: (
        <>
          <span className="tt-hand">Hand {from + i + 1}</span>
          {h.winner === null ? <span>Tie</span> : <SeatTag seat={h.winner} />}
          <span className="tt-note">{HOW[h.how]}</span>
        </>
      ),
      name: `Hand ${from + i + 1}: ${h.winner === null ? 'a tie' : `${table.name(h.winner)} won`}${HOW[h.how] ? `, ${HOW[h.how].toLowerCase()}` : ''}`,
      value: h.winner === null ? '–' : `+${h.points}`,
      seat: h.winner ?? undefined,
    }));
    return (
      <Board accent="clay" className="trick-and-tie">
        {board()}
        {rows.length > 0 && (
          <CardTable label="Hands">
            <Heading kicker={from ? 'The last eight hands' : 'Hand by hand'}>How it went</Heading>
            <Scorecard className="tt-scores" rows={rows} />
          </CardTable>
        )}
        <Status done>
          {result.forfeit !== undefined ? 'The game ended early.' : `First to ${GOAL} points wins.`}
        </Status>
      </Board>
    );
  }

  const seen: Taken[] = shown.held && !shown.taken ? done.slice(0, -1) : done;
  const led = trick[0]?.card;
  const aimed = canPlay && aim && v.cards.includes(aim) ? aim : null;
  const told = (t: Taken) => (t.winner === null ? 'A tie.' : `${table.name(t.winner)} took it.`);
  const fatal = me !== null && v.scores[1 - me] === GOAL - 1;

  let hint: string;
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (busy) {
    if (!shown.taken) hint = shown.waiting;
    else if (ended) {
      hint = `${headline}.`;
      if (alone && ended.winner !== null) tone = ended.winner === me ? 'good' : 'bad';
    } else
      hint =
        shown.taken.winner === null
          ? 'A tie. Nobody takes it.'
          : `${table.name(shown.taken.winner)} took the trick.`;
  } else if (recap) hint = active ? why : 'Waiting for the others…';
  else if (dared) {
    if (!active) hint = `${table.name(1 - v.dare!)} is deciding…`;
    else {
      tone = 'hold';
      hint = fatal
        ? `${table.say(v.dare!, 'dare', 'dares')} ${table.them(me!)}. Folding loses the game.`
        : `${table.say(v.dare!, 'dare', 'dares')} ${table.them(me!)}. Folding gives up 1 point.`;
    }
  } else if (!canPlay) hint = table.waiting;
  else if (asking) {
    tone = 'hold';
    hint = 'They fold for 1 point or play for the game.';
  } else if (aimed && led) {
    const d = power(aimed) - power(led);
    hint =
      d > 0 ? 'This wins the trick.' : d < 0 ? 'This loses the trick.' : 'This ties the trick.';
  } else if (led) hint = `Beat the ${rankLabel(led)}, or give it up.`;
  else if (last) hint = `${told(last)} Your lead.`;
  else hint = 'Your lead. Win two of three tricks.';

  const staked = v.dare !== null && recap?.how !== 'folded';

  return (
    <Board accent="clay" className="trick-and-tie">
      {board(recap ? (recap.winner === null ? [] : [recap.winner]) : shown.lit)}
      <Ladder
        held={recap ? [] : v.cards.map(rankLabel)}
        led={led && !recap ? rankLabel(led) : undefined}
      />
      <CardTable steady className={staked ? 'tt-hot' : undefined}>
        <TableBar>
          <span>Hand {hand + 1}</span>
          <span className="tt-stake" data-on={staked || undefined}>
            {!staked ? 'For 1 point' : v.accepted ? 'For the whole game' : 'A dare for the game'}
          </span>
        </TableBar>
        <Trick
          {...shown.trick}
          past={!recap && shown.trick.past}
          sweep={!over && shown.trick.sweep}
        >
          <ol className="tt-tricks" aria-label="Tricks this hand">
            {Array.from({ length: HAND }, (_, i) => {
              const t = seen[i];
              const now = !t && i === seen.length && !recap;
              return (
                <li
                  key={i}
                  data-now={now || undefined}
                  data-done={t ? (t.winner === null ? 'tie' : 'won') : undefined}
                  style={t && t.winner !== null ? { background: seatColor(t.winner) } : undefined}
                  aria-label={`Trick ${i + 1}: ${!t ? 'not played' : t.winner === null ? 'tied' : `${table.name(t.winner)} won`}`}
                >
                  {!t ? i + 1 : t.winner === null ? '=' : '★'}
                </li>
              );
            })}
          </ol>
        </Trick>
      </CardTable>
      <Status tone={tone} turn={!tone && canPlay && me}>
        {hint}
      </Status>
      {(me !== null || recap) && (
        <Steady>
          {recap ? (
            <>
              <Heading>{headline}</Heading>
              {active && (
                <Button primary onClick={() => send(() => move('next'))}>
                  Deal hand {hand + 2}
                </Button>
              )}
            </>
          ) : (
            <>
              <Hand
                cards={v.cards}
                deal={hand}
                holds={HAND}
                onAim={setAim}
                onPlay={
                  canPlay && !asking
                    ? (c) => {
                        setAim(null);
                        send(() => move('play', c));
                      }
                    : undefined
                }
              />
              <Controls height={48}>
                {dared && active && (
                  <>
                    <Button primary onClick={() => send(() => move('accept'))}>
                      Accept
                    </Button>
                    <Button onClick={() => send(() => move('fold'))}>
                      {fatal ? 'Fold and lose' : 'Fold'}
                    </Button>
                  </>
                )}
                {canPlay && asking && (
                  <>
                    <Button primary onClick={() => send(() => move('dare'))}>
                      Dare for the game
                    </Button>
                    <Button onClick={() => setAsking(false)}>Cancel</Button>
                  </>
                )}
                {canPlay && !asking && v.dare === null && (
                  <Button onClick={() => setAsking(true)}>Dare</Button>
                )}
              </Controls>
            </>
          )}
        </Steady>
      )}
    </Board>
  );
}
