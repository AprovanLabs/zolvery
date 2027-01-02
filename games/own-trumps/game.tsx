import type { ReactNode } from 'react';
import {
  Board,
  type Bout,
  BoutActions,
  Bouts,
  Button,
  CardChip,
  CardTable,
  countOf,
  defineGame,
  Hand,
  nextInPlay,
  type PlayingCard,
  Seats,
  SeatTag,
  ShedRecap,
  Spread,
  Status,
  type Suit,
  SuitMark,
  shedEmpty,
  shedPlace,
  shedSeats,
  sortByTrump,
  suitName,
  suitOf,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRoom,
  useSend,
  useShedEnd,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Own Trumps',
  description: 'Everyone has a trump suit of their own. Beat the top card or pick up a few.',
  seats: [2, 4],
  setup: ({ seats, random }) => r.start(seats, random),
  turn: (s) => s.turn,
  moves: {
    play: (s, card: PlayingCard, { seat }) => r.playCard(s, seat, card),
    take: (s) => r.take(s),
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

const GONE = { seat: -1 };

function Trump({ suit, children }: { suit: Suit; children?: ReactNode }) {
  return (
    <span className="ot-trump">
      <span role="img" aria-label={`${suitName(suit)} are trumps`}>
        <SuitMark suit={suit} />
      </span>
      {children}
    </span>
  );
}

const boutOf = (pair: r.Laid[]): Bout[] =>
  pair.length === 2
    ? [{ attack: pair[0].card, by: pair[0].by, defense: pair[1].card, foe: pair[1].by }]
    : pair.map((l) => ({ attack: l.card, by: l.by }));

export default function View({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const wide = !useRoom().portrait;
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const skipped = v.moves - v.steps.length;
  const pace = usePace([...Array(skipped).fill(GONE), ...v.steps], 0, 560);
  const busy = pace.busy;
  const at = Math.max(0, pace.shown - skipped);
  const last: r.Step | undefined = v.steps[at - 1];
  const left = v.left.slice();
  for (const t of v.steps.slice(at).reverse()) left[t.seat] = t.left + (t.card ? 1 : -t.took);
  const out = busy ? v.out.filter((s) => !left[s]) : v.out;
  const pair = busy ? (last?.pair ?? []) : v.pair;
  const size = busy ? (last?.size ?? 0) : v.size;
  useSound(pace.shown, (was, now) => now > was && !!last?.took && 'sweep');

  const active = table.active && !busy;
  const over = busy ? null : v.over;
  useKeepFocus(active && `${seq}`);

  const n = v.left.length;
  const mine = me === null ? null : v.trumps[me];
  const cards = sortByTrump(v.cards, mine);
  const free = v.free || !v.top;
  const options = active && mine ? r.options(cards, v.top, free, mine) : [];
  const stuck = active && !options.length;
  const price = !free && mine ? r.cost(v.top!, v.size, mine) : 0;
  const taken = active ? v.peek.slice(v.peek.length - price).reverse() : [];
  const beneath = active && v.peek.length > price ? v.peek[0] : null;
  const next = me === null ? 0 : nextInPlay(me, n, v.out);
  const take = () => {
    if (active && !free) send(() => move('take'));
  };
  useKeys((k, e) => {
    if (e.repeat || !active || free || k.toLowerCase() !== 't') return;
    take();
    return true;
  });

  const end = useShedEnd(v.out, n);
  const loser = over ? end.loser : null;
  const told = (t: r.Step): ReactNode =>
    t.card ? (
      <>
        {table.name(t.seat)} {t.beat ? 'beat it with' : 'played'} <CardChip card={t.card} />
        {t.left ? '.' : ' and got out.'}
      </>
    ) : (
      `${table.name(t.seat)} took ${countOf(t.took, 'card')}.`
    );
  const news = last && last.seat !== me && (last.took || !last.left) ? `${told(last)} ` : '';

  let hint: ReactNode;
  if (busy)
    hint =
      pace.next !== null && pace.next >= 0
        ? `${table.name(pace.next)} is playing…`
        : last
          ? told(last)
          : 'Cards are landing…';
  else if (error) hint = error;
  else if (result) hint = end.hint;
  else if (!active)
    hint = me !== null && shedPlace(v.out, me) ? 'The others play on.' : table.waiting;
  else if (free)
    hint =
      cards.length === 1
        ? 'Play your last card.'
        : `${news}Leave any card for ${table.them(next)}.`;
  else if (stuck) hint = `${news}Nothing beats it.`;
  else if (v.top![1] === mine) hint = `${news}Only a higher trump beats it.`;
  else hint = `${news}Beat it with a higher card or ${suitName(mine!)}.`;

  const title =
    loser !== null
      ? `${table.say(loser, 'are', 'is')} left holding cards`
      : over?.some((h) => h.length)
        ? 'Called off'
        : 'All square';
  const late = r.MOST_MOVES - v.moves;

  return (
    <Board accent="sea" width={wide ? 840 : undefined} className="own-trumps">
      <Seats
        {...shedSeats(left, out, {
          loser,
          notes: v.trumps.map((t) => <Trump suit={t}>trumps</Trump>),
        })}
        turn={busy ? (pace.next !== null && pace.next >= 0 ? [pace.next] : []) : undefined}
      />
      <CardTable className="ot-table">
        {over ? (
          <ShedRecap
            out={v.out}
            hands={over.map((h, i) => sortByTrump(h, v.trumps[i]))}
            title={title}
          />
        ) : (
          <div className="ot-felt" data-wide={wide || undefined}>
            <div className="ot-pile">
              <Bouts
                bouts={boutOf(pair)}
                layout="beside"
                most={1}
                size={wide ? 84 : 80}
                label="Top of the pile"
                empty="The pile is empty"
                onSkip={busy ? pace.skip : undefined}
              />
              <span className="ot-count">
                {n > 2 && pair.length > 0 && <SeatTag seat={pair[pair.length - 1].by} />}
                {late <= 30
                  ? `${countOf(late, 'move')} left`
                  : `${countOf(size, 'card')} in the pile`}
              </span>
            </div>
            <div className="ot-under">
              {taken.length > 1 ? (
                <>
                  <div>
                    <span>You'd also take</span>
                    <Spread
                      cards={taken.slice(1)}
                      size={wide ? 44 : taken.length > 5 ? 30 : 34}
                      label="Cards you would take with the top one"
                    />
                  </div>
                  {beneath && (
                    <div className="ot-beneath">
                      <span>Then on top</span>
                      <Spread cards={[beneath]} size={wide ? 44 : 34} label="Card left on top" />
                    </div>
                  )}
                </>
              ) : taken.length ? (
                <span className="ot-next">Taking it empties the pile</span>
              ) : active && free && cards.length > 1 ? (
                <span className="ot-next">
                  <SeatTag seat={next}>next</SeatTag>
                  <Trump suit={v.trumps[next]}>trumps with {suitName(v.trumps[next])}</Trump>
                </span>
              ) : v.gone.length ? (
                <span className="ot-next">{countOf(v.gone.length, 'card')} out of play</span>
              ) : null}
            </div>
          </div>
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
          <Button primary={stuck} disabled={!active || free} onClick={take}>
            {price && !busy ? `Take ${countOf(price, 'card')}` : 'Take cards'}
          </Button>
        )}
      </BoutActions>

      {me !== null && !over && (
        <Hand
          cards={cards}
          deal={0}
          holds={Math.ceil(36 / n) + 1}
          group={suitOf}
          onPlay={active ? (c) => send(() => move('play', c)) : undefined}
          playable={active ? (c) => options.includes(c) : undefined}
          mark={(c) =>
            active && free && c[1] === v.trumps[next] && cards.length > 1
              ? `one of ${table.their(next)} trumps`
              : undefined
          }
          onRefuse={() =>
            setError(
              v.top && v.top[1] === mine
                ? 'Only a higher trump beats one of your trumps.'
                : `Beat it with a higher card of the same suit, or ${suitName(mine!)}.`,
            )
          }
          empty={shedEmpty(v.out, me)}
        />
      )}
    </Board>
  );
}
