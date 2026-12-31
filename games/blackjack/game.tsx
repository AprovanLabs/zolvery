import { type CSSProperties, useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  type PlayingCard,
  Status,
  seatColor,
  TableBar,
  Text,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  type ViewProps,
} from 'zolvery';
import { actionFor, stakeFor } from './bot';
import * as t from './table';
import './style.css';

export const game = defineGame({
  name: 'Blackjack',
  description: 'Ten hands against the dealer, played for points. Get close to 21.',
  seats: [1, 4],
  daily: { optional: true, attempts: 1 },
  setup: ({ seats }) => t.open(seats),
  turn: (s) => t.turnOf(s),
  moves: {
    stake: (s, points: number, { seat, random }) => t.stake(s, seat, points, random),
    sitOut: (s, _, { seat, random }) => t.sitOut(s, seat, random),
    hit: (s, _, { seat }) => t.hit(s, seat),
    stand: (s, _, { seat }) => t.stand(s, seat),
    double: (s, _, { seat }) => t.double(s, seat),
  },
  view: (s) => t.view(s),
  end: (s) => {
    if (s.phase !== 'over') return null;
    const points = s.players.map((p) => p.points);
    if (points.length === 1) {
      const n = points[0];
      return {
        winners: n > t.START ? [0] : [],
        label: n ? `Finished with ${n} point${n === 1 ? '' : 's'}` : 'Out of points',
      };
    }
    const top = Math.max(...points);
    return { winners: points.flatMap((n, i) => (n === top ? [i] : [])) };
  },
  bot: (v, { seat, strength, random }) =>
    v.phase === 'stake'
      ? ['stake', stakeFor(v, seat, strength)]
      : [actionFor(v, seat, strength, random)],
  boards: {
    today: {
      title: "Today's deal",
      period: 'day',
      keep: 'first',
      when: (_, f) => f.daily,
      score: (s, f) => s.players[f.seat].points,
    },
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

const PRESETS = [5, 10, 25, 50];

function totalText(cards: readonly (PlayingCard | null)[], settled: boolean) {
  const { total, soft } = t.count(cards);
  return soft && !settled && total < 21 ? `${total - 10} or ${total}` : String(total);
}

function outcomeText(o: t.Outcome, staked: number) {
  if (o === 'win') return `Won ${staked}`;
  if (o === 'push') return 'Push';
  return `${o === 'bust' ? 'Bust' : 'Lost'} −${staked}`;
}

function Tag({ outcome, staked }: { outcome: t.Outcome | null; staked: number }) {
  if (!outcome) return staked ? <span className="b-tag">{staked} staked</span> : null;
  return (
    <span className="b-tag" data-outcome={outcome}>
      {outcomeText(outcome, staked)}
    </span>
  );
}

export default function View({
  state,
  me,
  seats,
  turn,
  result,
  move,
  myTurn,
  daily,
}: ViewProps<typeof game>) {
  const { hand, phase, staked } = state;
  const shown = me ?? 0;
  const round = phase === 'stake' && hand > 1 ? hand - 1 : hand;
  // The dealer's cards turn over one at a time before the outcome shows.
  const live = state.players.some((p) => p.cards.length && p.outcome !== 'bust');
  const open = phase === 'play' ? 1 : state.dealer.length;
  const up = useReveal(open, round, live ? 320 : 0, 1);
  const revealing = up < open;
  const dealer = state.dealer.slice(0, Math.max(2, up)).map((c, i) => (i < up ? c : null));
  const players = revealing
    ? state.players.map((p, i) => {
        const back = p.outcome === 'win' ? staked[i] * 2 : p.outcome === 'push' ? staked[i] : 0;
        return { ...p, points: p.points - back, outcome: p.outcome === 'bust' ? p.outcome : null };
      })
    : state.players;
  const mine = players[shown];
  const active = myTurn && !result && !revealing;
  useKeepFocus(active && `${hand}${phase}${mine.cards.length}`);
  const [typed, setTyped] = useState('10');
  const [edited, setEdited] = useState(0);
  const [error, setError] = useState('');
  const send = useSend((out) => setError(out.ok ? '' : out.reason));

  const staking = active && phase === 'stake';
  const playing = active && phase === 'play';
  const doubles = playing && t.canDouble(mine, state.left);
  // A stake carried over from an earlier hand shrinks to what remains.
  const text = edited !== hand && Number(typed) > mine.points ? String(mine.points) : typed;
  const edit = (v: string) => {
    setTyped(v);
    setEdited(hand);
    setError('');
  };
  const amount = /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
  const valid = amount >= 1 && amount <= mine.points;

  const place = () => {
    if (!staking) return;
    if (!valid) {
      setError(`Stake a whole number from 1 to ${mine.points}`);
      return;
    }
    edit(text);
    send(() => move('stake', amount));
  };
  const act = (a: 'hit' | 'stand' | 'double') => {
    if (playing && (a !== 'double' || doubles)) send(() => move(a));
  };

  useKeys((key, e) => {
    if (e.repeat) return;
    const k = key.toLowerCase();
    if (k === 'h') act('hit');
    else if (k === 's') act('stand');
    else if (k === 'd') act('double');
  });

  const name = (i: number) => seats[i].name;
  const settled = phase !== 'play' && !revealing;
  const others = players.flatMap((_, i) => (i === shown ? [] : [i]));
  const dealt = dealer.length > 0;

  let hint: string;
  if (error) hint = error;
  else if (revealing) hint = 'The dealer plays…';
  else if (result)
    hint =
      result.forfeit !== undefined
        ? 'The match ended early.'
        : `Everyone started with ${t.START} points.`;
  else if (playing)
    hint = `Dealer shows ${t.total(dealer)}. ${doubles ? 'Hit, stand, or double?' : 'Hit or stand?'}`;
  else if (phase === 'play') hint = `${name(state.turn)} is playing…`;
  else if (staking) {
    if (hand === 1)
      hint = daily ? "Today's cards are the same for everyone." : 'Stake some points to deal.';
    else if (!dealt) hint = 'Nobody played that hand.';
    else if (mine.outcome === 'win') hint = `You won ${staked[shown]} points.`;
    else if (mine.outcome === 'push') hint = 'A push. Your points came back.';
    else if (mine.outcome === 'bust') hint = `Over 21. You lost ${staked[shown]} points.`;
    else if (mine.outcome === 'lose') hint = `The dealer won. You lost ${staked[shown]} points.`;
    else hint = 'You sat that hand out.';
  } else if (me !== null && mine.points === 0 && !mine.stake) hint = "You're out of points.";
  else hint = `Waiting for ${turn.map(name).join(', ')}…`;

  const house = t.total(dealer);
  const presets = PRESETS.filter((n) => n < mine.points);

  return (
    <Board className="blackjack">
      <TableBar className="b-top">
        <span>
          Hand {round} of {t.HANDS}
        </span>
        <span className="b-points">
          <b>{mine.points}</b> {me === null ? `points for ${name(shown)}` : 'points'}
        </span>
      </TableBar>

      <CardTable className="b-table">
        <div className="b-side">
          <div className="b-head">
            <span>Dealer</span>
            {dealt && (
              <b className="b-total">{house > 21 ? `${house} bust` : totalText(dealer, true)}</b>
            )}
          </div>
          <Hand cards={dealer} deal={round} slots={dealt ? 0 : 2} label="Dealer's cards" />
        </div>

        {others.length > 0 && (
          <ul className="b-others" aria-label="Other players">
            {others.map((i) => {
              const p = players[i];
              return (
                <li
                  key={i}
                  data-active={(phase === 'play' && state.turn === i) || undefined}
                  style={{ '--seat': seatColor(i) } as CSSProperties}
                >
                  <div className="b-head">
                    <span className="b-name">{name(i)}</span>
                    <b className="b-total">
                      {p.points}
                      <span className="b-sr"> points</span>
                    </b>
                  </div>
                  {p.cards.length > 0 ? (
                    <Hand cards={p.cards} deal={round} label={`${name(i)}'s cards`} small />
                  ) : (
                    <span className="b-note">
                      {p.points === 0 && !p.stake
                        ? 'Out of points'
                        : dealt
                          ? 'Sat out'
                          : 'No cards yet'}
                    </span>
                  )}
                  <div className="b-foot">
                    {p.cards.length > 0 && (
                      <b className="b-sum">
                        <span className="b-sr">Total </span>
                        {t.total(p.cards)}
                      </b>
                    )}
                    <Tag outcome={p.outcome} staked={p.cards.length ? staked[i] : 0} />
                    {phase === 'stake' && p.stake !== null && (
                      <span className="b-note">
                        {p.stake ? `${hand > 1 ? 'Next' : 'Staked'}: ${p.stake}` : 'Sitting out'}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="b-side" data-outcome={mine.outcome ?? undefined}>
          <div className="b-head">
            <span>{me === null ? name(shown) : 'You'}</span>
            {mine.cards.length > 0 && (
              <b className="b-total">{totalText(mine.cards, settled || !playing)}</b>
            )}
            <Tag outcome={mine.outcome} staked={mine.cards.length ? staked[shown] : 0} />
          </div>
          <Hand
            cards={mine.cards}
            deal={round}
            slots={mine.cards.length ? 0 : 2}
            label={me === null ? `${name(shown)}'s cards` : 'Your hand'}
          />
        </div>
      </CardTable>

      <Status error={!!error} turn={playing && me}>
        {hint}
      </Status>

      {!result && me !== null && (
        <div className="b-actions">
          {staking && (
            <div className="b-stake">
              {hand > 1 && (
                <span className="b-note">
                  Stake for hand {hand} of {t.HANDS}
                </span>
              )}
              <fieldset className="b-presets" aria-label="Quick stakes">
                {[...presets, mine.points].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={amount === n}
                    aria-label={n === mine.points ? `All ${n}` : String(n)}
                    onClick={() => edit(String(n))}
                  >
                    {n === mine.points ? 'All' : n}
                  </button>
                ))}
                <input
                  aria-label="Points to stake"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') place();
                  }}
                />
              </fieldset>
              <div className="b-row">
                {t.canSitOut(state) && (
                  <Button onClick={() => send(() => move('sitOut'))}>Sit out</Button>
                )}
                <Button primary onClick={place}>
                  {valid ? `Deal for ${amount}` : 'Deal'}
                </Button>
              </div>
            </div>
          )}
          {(phase === 'play' || revealing) && me !== null && (
            <div className="b-row">
              <Button primary disabled={!playing} onClick={() => act('hit')} aria-keyshortcuts="H">
                Hit
              </Button>
              <Button disabled={!playing} onClick={() => act('stand')} aria-keyshortcuts="S">
                Stand
              </Button>
              <Button disabled={!doubles} onClick={() => act('double')} aria-keyshortcuts="D">
                Double
              </Button>
            </div>
          )}
        </div>
      )}
      <Text look="label">Play points only. They have no value outside this game.</Text>
    </Board>
  );
}
