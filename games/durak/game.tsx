import {
  Board,
  BoutActions,
  Bouts,
  Button,
  boutCards,
  CardChip,
  CardTable,
  countOf,
  defineGame,
  Hand,
  type PlayingCard,
  Seats,
  SeatTag,
  ShedRecap,
  Status,
  SuitMark,
  shedEmpty,
  shedPlace,
  shedSeats,
  sortByTrump,
  suitName,
  suitOf,
  TableBar,
  useBoutPick,
  useBoutRound,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  useShedEnd,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Durak',
  description: "Beat every attack or pick up the cards. Don't be the last one holding any.",
  seats: [2, 6],
  settings: {
    transfer: {
      type: 'toggle',
      label: 'Pass attacks on',
      description: 'Add a card of the same rank to pass an attack to the next player.',
      default: false,
    },
  },
  setup: ({ seats, settings, random }) => r.start(seats, settings.transfer === true, random),
  turn: (s) => s.turn,
  moves: {
    attack: (s, card: PlayingCard, { seat }) => r.attack(s, seat, card),
    defend: (s, args: [PlayingCard, number], { seat }) => r.defend(s, seat, args),
    'pass-on': (s, card: PlayingCard, { seat }) => r.passOn(s, seat, card),
    take: (s) => r.take(s),
    done: (s) => r.done(s),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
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

export default function View({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const room = useRoom();
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const round = useBoutRound(v.bouts, v.last, v.last ? v.rounds : null, { keep: true });
  const busy = round.busy;
  const active = table.active && !busy;
  const over = busy ? null : v.over;
  useKeepFocus(active && `${seq}`);

  const n = v.left.length;
  const cards = sortByTrump(v.cards, v.trump);
  const guard = r.defending(v);
  const guarding = active && guard;
  const striking = active && !guard;
  const options = striking ? r.attacks(v, cards) : [];
  const canPass = (c: PlayingCard) => r.canPassOn(v, v.left, c);
  const passOn = (c: PlayingCard) => send(() => move('pass-on', c));
  const pick = useBoutPick(
    v.bouts,
    r.beatsWith(v.trump),
    (c, i) => send(() => move('defend', [c, i])),
    guarding,
    { can: canPass, play: passOn },
  );
  const usable = (c: PlayingCard) => (guard ? pick.can(c) || canPass(c) : options.includes(c));
  const stuck = guarding && !cards.some(usable);
  const pile = boutCards(v.bouts).length;
  const act = () => {
    if (guarding) send(() => move('take'));
    else if (striking && v.bouts.length) send(() => move('done'));
  };
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    const key = k.toLowerCase();
    if ((key === 't' && guarding) || (key === 'd' && striking && v.bouts.length)) act();
    else return;
    return true;
  });

  const told = (x: r.Round) =>
    x.taken === null
      ? `${table.name(x.defender)} beat off the attack.`
      : `${table.name(x.taken)} took ${countOf(boutCards(x.bouts).length, 'card')}.`;
  const news = round.past && v.last ? `${told(v.last)} ` : '';
  const end = useShedEnd(v.out, n);
  const loser = over ? end.loser : null;

  let hint: string;
  if (busy) {
    const next = round.lit?.[0];
    hint = round.landed
      ? told(round.landed)
      : next !== undefined
        ? `${table.name(next)} is playing…`
        : 'Cards are landing…';
  } else if (error) hint = error;
  else if (result) hint = end.hint;
  else if (!active) {
    if (me !== null && shedPlace(v.out, me)) hint = 'The others play on.';
    else if (v.taking && v.defender === me) hint = 'You may be handed a few more cards…';
    else if (v.bouts.length && !guard && v.defender === me) hint = 'Waiting to see if more come…';
    else hint = table.waiting;
  } else if (pick.held)
    hint = canPass(pick.held)
      ? 'Tap the attack to beat it, or pass it on.'
      : 'Choose which attack to beat.';
  else if (stuck) hint = `Nothing beats that. Take ${pile === 1 ? 'the card' : 'the cards'}.`;
  else if (guarding)
    hint = cards.some(canPass)
      ? 'Beat the attack, pass it on, or take it.'
      : `Beat it with a higher card or ${suitName(v.trump)}.`;
  else if (!v.bouts.length) hint = news ? `${news}Your attack.` : 'Attack with any card.';
  else if (v.taking) hint = `${table.say(v.defender, 'are', 'is')} taking. Add more, or finish.`;
  else if (v.limit - v.bouts.length === 1) hint = 'Add one last matching rank, or finish.';
  else hint = 'Add a matching rank, or finish.';

  const title =
    loser !== null
      ? `${table.say(loser, 'are', 'is')} the durak`
      : over?.some((h) => h.length)
        ? 'Called off'
        : 'All square';

  return (
    <Board accent="rose" width={room.portrait ? undefined : 840} className="durak">
      <Seats {...shedSeats(v.left, v.out, { loser })} turn={round.lit} />
      <TableBar className="dk-bar">
        <span className="dk-trump">
          Trumps
          {v.stock ? (
            <CardChip card={v.under} />
          ) : (
            <span role="img" aria-label={suitName(v.trump)}>
              <SuitMark suit={v.trump} />
            </span>
          )}
        </span>
        {!over && (
          <SeatTag seat={round.shown ? round.shown.defender : v.defender}>
            {round.shown
              ? round.shown.taken === null
                ? 'held firm'
                : 'picked up'
              : v.taking
                ? 'takes'
                : 'defending'}
          </SeatTag>
        )}
        <span>{v.stock ? `${v.stock} in stock` : 'Stock is empty'}</span>
      </TableBar>

      <CardTable className="dk-table">
        {over ? (
          <ShedRecap
            out={v.out}
            hands={over.map((h) => sortByTrump(h, v.trump))}
            title={title}
            kicker={loser !== null ? 'Last one holding cards' : undefined}
          />
        ) : (
          <Bouts
            {...round.table}
            {...pick.table}
            most={r.HAND}
            tags={n > 2}
            empty="The table is clear"
          />
        )}
      </CardTable>

      <BoutActions
        status={
          <Status error={!!error && !busy} turn={active && me} done={!!result && !busy}>
            {hint}
          </Status>
        }
      >
        {me !== null && (
          <>
            {pick.held && canPass(pick.held) && (
              <Button primary onClick={() => passOn(pick.held!)}>
                Pass on
              </Button>
            )}
            {guard || (!v.bouts.length && v.defender === me) ? (
              <Button primary={stuck} disabled={!guarding} onClick={act}>
                {pile > 1 ? `Take ${pile} cards` : 'Take card'}
              </Button>
            ) : (
              <Button disabled={!striking || !v.bouts.length} onClick={act}>
                Done attacking
              </Button>
            )}
          </>
        )}
      </BoutActions>

      {me !== null && !over && (
        <Hand
          cards={cards}
          deal={0}
          holds={r.HAND}
          group={suitOf}
          onPlay={
            guarding ? pick.press : striking ? (c) => send(() => move('attack', c)) : undefined
          }
          playable={active ? usable : undefined}
          {...pick.hand}
          mark={(c) => (guarding && canPass(c) ? 'can pass the attack on' : undefined)}
          onRefuse={() =>
            setError(
              guard
                ? 'Beat it with a higher card of the same suit, or a trump.'
                : 'Add a card that matches a rank on the table.',
            )
          }
          empty={shedEmpty(v.out, me)}
        />
      )}
    </Board>
  );
}
