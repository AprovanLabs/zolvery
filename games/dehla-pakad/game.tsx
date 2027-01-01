import {
  Board,
  CardChip,
  CardTable,
  defineGame,
  Hand,
  HandRecap,
  Pile,
  type PlayingCard,
  Seats,
  SeatTag,
  SIDE_WINS,
  Status,
  SuitMark,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Trick,
  teamSeats,
  useDraft,
  useKeepFocus,
  useSend,
  useSound,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseCard } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Dehla Pakad',
  description:
    'Win two tricks in a row to sweep up the pile, and catch the tens with your partner.',
  seats: 4,
  teams: 2,
  settings: {
    hands: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '3', label: '3 hands' },
        { value: '1', label: '1 hand' },
        { value: '5', label: '5 hands' },
      ],
      default: '3',
    },
  },
  setup: ({ settings, random }) => r.start(Number(settings.hands), random),
  turn: r.acting,
  moves: {
    play: (s, card: PlayingCard, { seat, random }) => r.playCard(s, seat, card, random),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) =>
    v.phase === 'scored' ? ['next'] : ['play', chooseCard(v, seat, strength, random)],
  boards: { wins: SIDE_WINS },
});

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { hand, trick, trump } = v;
  const done = Math.floor(v.history.length / 4);
  const shown = useTrick(trick, v.lastTrick, v.lastTrick ? `${hand}:${done}` : null, {
    rules: r.rulesFor(trump),
    hold: v.lastTrick?.took ? 1500 : 1000,
  });
  const busy = shown.busy;
  const active = myTurn && !result && !busy;
  const [error, setError] = useDraft('');
  useKeepFocus(active && `${hand}:${v.phase}:${done}`);

  const us = r.teamOf(table.bottom);
  const them = 1 - us;
  const sideName = (t: number) => (me === null ? `Team ${t + 1}` : t === us ? 'Us' : 'Them');
  const cards = sortHand(v.cards);
  const playing = active && v.phase === 'play';
  const options = playing ? r.legal(cards, trick) : [];
  const recap = busy ? null : v.scored;
  const led = trick.length ? suitOf(trick[0].card) : null;

  // Hold back the trick still being shown.
  const held = shown.held && !shown.taken ? shown.held : null;
  const pot = held ? (held.took || v.pot) - 1 : v.pot;
  const potTens = held ? held.before : v.potTens;
  const streak = held ? held.streak : v.streak;
  const tens = v.tens.map((l) => l.length);
  if (held?.took)
    tens[r.teamOf(held.winner)] -=
      held.before.length + held.plays.filter((p) => r.isTen(p.card)).length;
  const scores = v.scores.map((n, t) => (busy && v.scored?.winner === t ? n - v.scored.points : n));
  useSound(tens[0] + tens[1], (was, now) =>
    now > was ? (me === null || r.teamOf(v.lastTrick!.winner) === us ? 'good' : 'bad') : null,
  );

  let news = '';
  if (shown.taken) {
    const t = shown.taken;
    const caught = t.before.length + t.plays.filter((p) => r.isTen(p.card)).length;
    news = !t.took
      ? `${table.name(t.winner)} won.`
      : caught
        ? `${table.name(t.winner)} caught ${count(caught, 'ten')}!`
        : `${table.name(t.winner)} took the pile.`;
  }
  const need = r.needed(us, v.dealer);
  const fresh = v.dealt > 0 && done === v.dealt && !trick.length;

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (error) hint = error;
  else if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (!result.winners.length) hint = 'Both teams finished level.';
    else if (me === null) hint = `${sideName(r.teamOf(result.winners[0]))} won.`;
    else hint = result.winners.includes(me) ? 'Your team won!' : 'The other team won.';
  } else if (recap)
    hint = active ? `${count(v.length - hand, 'hand')} to go.` : 'Waiting for the others…';
  else if (fresh)
    hint = `Eight more cards. ${playing ? 'Your lead.' : `${table.name(v.turn)} leads.`}`;
  else if (!playing) hint = news || `${table.name(v.turn)} is playing…`;
  else if (!led) {
    if (!done) hint = `Your lead. Your team needs ${need} tens.`;
    else if (done === 12) hint = 'Last trick. The winner takes the pile.';
    else if (v.streak === me) hint = 'Win again to take the pile.';
    else hint = news ? `${news} Your lead.` : 'Your lead.';
  } else if (suitOf(options[0]) !== led)
    hint = trump
      ? `No ${suitName(led)}. Trump or throw any card.`
      : `No ${suitName(led)}. Your card sets trump.`;
  else if (v.streak === me) hint = `Follow ${suitName(led)}. Win to take the pile.`;
  else if (v.streak !== null && r.teamOf(v.streak) !== us && v.potTens.length)
    hint = `Follow ${suitName(led)}. Stop their streak!`;
  else hint = `Your turn. Follow ${suitName(led)}.`;

  const mate = me === null ? null : r.partnerOf(me);
  const notes = r.SEATS.map((i) => {
    const text =
      !recap && streak === i
        ? 'Streak'
        : i === mate
          ? 'Partner'
          : i === v.dealer
            ? 'Dealer'
            : i === v.maker && !recap
              ? 'Set trump'
              : '–';
    return (
      <span
        key={i}
        className={i === mate ? 'dp-mate' : undefined}
        data-streak={text === 'Streak' || undefined}
      >
        {i === mate && text !== 'Partner' && <span className="z-hidden">Partner, </span>}
        {text}
      </span>
    );
  });

  const side = (t: number) => (
    <span className="dp-side" data-made={tens[t] >= r.needed(t, v.dealer) || undefined}>
      <span className={t === us && me !== null ? 'dp-mate' : undefined}>{sideName(t)}</span>
      <b title={`Tens caught. ${r.needed(t, v.dealer)} win the hand.`}>
        {tens[t]}/{r.needed(t, v.dealer)}
      </b>
      <small>tens</small>
    </span>
  );

  const won = recap && recap.winner === us;
  return (
    <Board accent="stone" className="dehla">
      <Seats
        compact
        scores={r.SEATS.map((i) => scores[r.teamOf(i)])}
        notes={notes}
        turn={recap && !result ? [] : shown.lit}
        label="Team scores"
      />
      <TableBar>
        {recap ? (
          <>
            <span>{v.length > 1 ? `Hand ${hand} of ${v.length}` : 'One hand'}</span>
            <span>
              <SuitMark suit={trump!} /> {capital(suitName(trump!))} trump
            </span>
          </>
        ) : (
          <>
            {side(us)}
            <span>
              {trump ? (
                <>
                  <SuitMark suit={trump} /> Trump
                </>
              ) : (
                'No trump'
              )}
            </span>
            {side(them)}
          </>
        )}
      </TableBar>

      <CardTable steady={!result || busy} className="dp-table">
        {recap ? (
          <HandRecap
            title={
              me === null
                ? `${sideName(recap.winner)} won the hand`
                : recap.kot
                  ? won
                    ? 'Kot! All four tens'
                    : 'They caught all four'
                  : won
                    ? 'Your team won the hand'
                    : 'The other team won the hand'
            }
            detail={
              recap.split
                ? "A 2–2 split goes to the dealer's opponents."
                : recap.kot
                  ? `Catching every ten is worth ${r.KOT} points.`
                  : undefined
            }
            columns={['Tens']}
            rows={[us, them].map((t) => ({
              seats: teamSeats(t, 4),
              name: me === null ? undefined : sideName(t),
              note: r.teamOf(v.dealer) === t ? 'Dealt' : undefined,
              values: [recap.tens[t]],
              change: recap.winner === t ? recap.points : 0,
              total: v.length > 1 ? v.scores[t] : undefined,
            }))}
            next={`Deal hand ${hand + 1}`}
            onNext={active ? () => move('next') : undefined}
            waiting={result || me === null ? undefined : 'Waiting…'}
          />
        ) : (
          <>
            <div className="dp-pot" data-rich={potTens.length > 0 || undefined}>
              <Pile className="dp-pile" count={pot * 4} label={`Pile of ${count(pot, 'trick')}`} />
              <div className="dp-about">
                <b>{pot ? `${count(pot, 'trick')} in the pile` : 'Empty pile'}</b>
                <span>
                  {potTens.length ? (
                    potTens.map((c) => <CardChip key={c} card={c} />)
                  ) : (
                    <small>{pot ? 'No tens' : 'Win two in a row'}</small>
                  )}
                </span>
              </div>
              <div className="dp-claim">
                {done === 12 && !held ? (
                  <small>Last trick takes it</small>
                ) : streak !== null ? (
                  <>
                    <SeatTag seat={streak} />
                    <small>Needs one more</small>
                  </>
                ) : (
                  <small>
                    {v.length > 1
                      ? `Hand ${hand} of ${v.length}`
                      : `Trick ${Math.min(13, done + 1)} of 13`}
                  </small>
                )}
              </div>
            </div>
            <Trick {...shown.trick} />
          </>
        )}
      </CardTable>

      <Status error={!!error && !busy} turn={active && !recap && me} done={!!result && !busy}>
        {hint}
      </Status>

      {me !== null && !recap && (
        <Hand
          cards={cards}
          deal={hand}
          holds={13}
          group={suitOf}
          mark={(c) => (r.isTen(c) ? 'a ten to catch' : undefined)}
          onPlay={playing ? (c) => send(() => move('play', c)) : undefined}
          playable={playing ? (c) => options.includes(c) : undefined}
          onRefuse={() => led && setError(`Follow suit with ${suitName(led)}.`)}
        />
      )}
    </Board>
  );
}
