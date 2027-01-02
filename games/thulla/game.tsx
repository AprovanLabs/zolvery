import {
  Board,
  Bouts,
  CardTable,
  countOf,
  defineGame,
  Hand,
  type PlayingCard,
  Seats,
  ShedRecap,
  Status,
  shedEmpty,
  shedPlace,
  shedSeats,
  sortByTrump,
  suitName,
  suitOf,
  trickWinner,
  useBoutRound,
  useDraft,
  useKeepFocus,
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
  name: 'Thulla',
  description: "Follow suit to shed cards. When someone can't, the highest card picks them all up.",
  seats: [3, 8],
  setup: ({ seats, random }) => r.start(seats, random),
  turn: (s) => s.turn,
  moves: {
    play: (s, card: PlayingCard, { seat, random }) => r.playCard(s, seat, card, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => ['play', choose(v, seat, strength, random)],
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

type Shown = r.Round & { bouts: ReturnType<typeof r.boutsOf> };

export default function View({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const wide = !useRoom().portrait;
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const last: Shown | null = v.last && { ...v.last, bouts: r.boutsOf(v.last.plays) };
  const round = useBoutRound<Shown>(r.boutsOf(v.trick), last, last ? v.tricks : null, {
    keep: true,
    hold: 1300,
  });
  const busy = round.busy;
  const active = table.active && !busy;
  const over = busy ? null : v.over;
  useKeepFocus(active && `${seq}`);

  const n = v.left.length;
  const left = v.left.slice();
  let out = v.out;
  if (round.held) {
    const h = round.held;
    if (h.taken !== null) left[h.taken] -= h.plays.length;
    if (h.drew) left[h.high] -= 1;
    out = out.filter((s) => !h.plays.some((p) => p.seat === s));
  }
  const cards = sortByTrump(v.cards, null);
  const options = active ? r.options(v, cards) : [];
  const led = v.trick.length ? suitOf(v.trick[0].card) : null;
  const off = !!led && options.length > 0 && options[0][1] !== led;
  const high = trickWinner(v.trick);

  const told = (x: r.Round) => {
    if (x.taken !== null)
      return `Thulla! ${table.name(x.taken)} took ${countOf(x.plays.length, 'card')}.`;
    if (x.drew) return `${table.name(x.high)} drew a card to lead again.`;
    return `Cleared. ${table.say(x.high, 'lead', 'leads')} next.`;
  };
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
  else if (!active)
    hint =
      me !== null && shedPlace(v.out, me) ? 'You got away. The others play on.' : table.waiting;
  else if (v.moves === 0) hint = 'Lead the ace of spades.';
  else if (!led) {
    const x = v.last;
    const news = !x
      ? ''
      : x.taken !== null
        ? `You took ${countOf(x.plays.length, 'card')}. `
        : x.drew
          ? 'You drew a card. '
          : 'Cleared. ';
    hint = `${news}Lead any card.`;
  } else if (off && v.tricks === 0) hint = 'No spades. Throw any card.';
  else if (off)
    hint = `No ${suitName(led)}. Throw any card and ${table.say(high!.seat, 'take', 'takes')} the trick.`;
  else if (v.tricks === 0) hint = 'Follow suit. This first trick is always cleared.';
  else hint = `Follow suit with ${suitName(led)}.`;

  const shown = round.shown;
  const plays = shown ? shown.plays : v.trick;
  const best = shown ? shown.high : plays.length > 1 ? high!.seat : null;
  const title =
    loser !== null ? `${table.say(loser, 'are', 'is')} left holding cards` : 'Called off';

  return (
    <Board accent="clay" width={wide ? 840 : undefined} className="thulla">
      <Seats {...shedSeats(left, out, { loser, word: 'away' })} turn={round.lit} />
      <CardTable className="th-table">
        {over ? (
          <ShedRecap out={v.out} hands={over.map((h) => sortByTrump(h, null))} title={title} />
        ) : (
          <Bouts
            {...round.table}
            layout="single"
            most={n}
            columns={!wide && n > 6 ? 4 : undefined}
            tags
            label={shown ? 'Last trick' : 'Trick'}
            mark={(i) => (!busy || !!round.landed) && plays[i]?.seat === best}
            empty="Waiting for the lead"
          />
        )}
      </CardTable>
      <Status error={!!error && !busy} turn={active && me} done={!!result && !busy}>
        {hint}
      </Status>
      {me !== null && !over && (
        <Hand
          cards={cards}
          deal={0}
          holds={Math.ceil(52 / n)}
          group={suitOf}
          onPlay={active ? (c) => send(() => move('play', c)) : undefined}
          playable={active ? (c) => options.includes(c) : undefined}
          onRefuse={() =>
            setError(led ? `Follow suit with ${suitName(led)}.` : 'Lead the ace of spades.')
          }
          empty={shedEmpty(v.out, me)}
        />
      )}
    </Board>
  );
}
