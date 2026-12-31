import { useMemo, useState } from 'react';
import {
  Board,
  Button,
  Card,
  CardField,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  Pile,
  type PlayingCard,
  Row,
  rankOf,
  Scorecard,
  Seats,
  Status,
  sortByRank,
  sortHand,
  suitOf,
  TableBar,
  useDraft,
  useKeepFocus,
  useKeys,
  usePick,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Rummy 500',
  description: 'Lay down sets and runs, and dig into the discard pile for the cards you need.',
  seats: [2, 4],
  settings: {
    target: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '250', label: 'To 250 points' },
        { value: '0', label: 'One hand' },
        { value: '500', label: 'To 500 points' },
      ],
      default: '250',
    },
  },
  setup: ({ seats, settings, random }) => r.start(seats, Number(settings.target), random),
  turn: r.acting,
  moves: {
    draw: (s, _, { seat }) => r.draw(s, seat),
    take: (s, i: number, { seat }) => r.take(s, seat, i),
    lay: (s, lays: r.Lay[], { seat }) => r.lay(s, seat, lays),
    discard: (s, card: PlayingCard, { seat }) => r.discard(s, seat, card),
    stop: (s) => r.stop(s),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { strength, random }) => (v.phase === 'scored' ? ['next'] : choose(v, strength, random)),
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

const plain = (n: number) => (n < 0 ? `−${-n}` : String(n));
const signed = (n: number) => (n > 0 ? `+${n}` : plain(n));
const count = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

export default function View({ state: v, me, result, move, myTurn, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [byRank, setByRank] = useState(false);
  const [error, setError] = useDraft('');
  const [dig, setDig] = useDraft<number | null>(null);
  const active = myTurn && !result;
  useKeepFocus(active && `${seq}`);
  const drawing = active && v.phase === 'draw';
  const playing = active && v.phase === 'play';
  const cards = byRank ? sortByRank(v.cards, { low: true }) : sortHand(v.cards, { low: true });
  const pick = usePick(cards, 13, seq);
  const picked = playing ? pick.picked : [];

  const usable = useMemo(
    () =>
      drawing ? v.pile.map((c, i) => r.useFor(c, v.cards.concat(v.pile.slice(i)), v.melds)) : [],
    [drawing, v.pile, v.cards, v.melds],
  );
  const anyUsable = usable.some(Boolean);

  const fresh: r.Lay | null =
    picked.length >= 3 && r.arrange(picked, () => 0) ? { cards: picked, onto: -1 } : null;
  const fits = v.melds.map((m) => picked.length > 0 && !!r.extend(m, picked, 0));
  const onto = fits.indexOf(true);
  const offer: r.Lay | null = fresh ?? (onto >= 0 ? { cards: picked, onto } : null);

  const lay = (l: r.Lay | null) => l && send(() => move('lay', [l]));
  const draw = () => drawing && v.stock > 0 && send(() => move('draw'));
  const take = () => drawing && dig !== null && send(() => move('take', dig));
  const discard = () => picked.length === 1 && send(() => move('discard', picked[0]));
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    const key = k.toLowerCase();
    if (key === 'd' && drawing && v.stock) draw();
    else if (key === 'enter' && dig !== null) take();
    else if (key === 'l' && offer) lay(offer);
    else if (key === 'x' && picked.length === 1) discard();
    else if (key === 'escape' && (picked.length || dig !== null)) {
      pick.clear();
      setDig(null);
    } else return;
    return true;
  });

  const n = v.news;
  const news =
    n?.card && n.seat !== me
      ? `${table.name(n.seat)} ${n.took > 1 ? `took ${n.took} discards and ` : n.took ? 'took a discard and ' : ''}threw the ${cardName(n.card).toLowerCase()}.`
      : '';

  let hint: string;
  if (error) hint = error;
  else if (result)
    hint = result.forfeit !== undefined ? 'The game ended early.' : 'Highest score wins.';
  else if (v.scored) hint = active ? `Game to ${v.target}.` : 'Waiting for the others…';
  else if (!active) hint = `${table.name(v.turn)} is playing…`;
  else if (drawing) {
    if (dig !== null) {
      const l = usable[dig]!;
      hint = `Takes ${count(v.pile.length - dig)} and lays ${l.onto < 0 ? `a ${l.cards[0][0] === l.cards[1][0] ? 'set' : 'run'}` : 'it on a meld'} for +${r.gain(v.melds, l)}.`;
    } else if (!v.stock)
      hint = anyUsable
        ? 'The stock is empty. Take a discard or end the hand.'
        : 'The stock is empty.';
    else
      hint = anyUsable
        ? 'Draw, or take a highlighted discard.'
        : news
          ? `${news} Draw a card.`
          : 'Draw a card.';
  } else if (offer) {
    if (fits.filter(Boolean).length > 1 || (fresh && onto >= 0))
      hint = 'Tap a meld to add to it, or use the button.';
    else hint = `Worth +${r.gain(v.melds, offer)}.`;
  } else if (picked.length === 1) hint = 'Discard it, or pick more for a meld.';
  else if (picked.length > 1) hint = "Those cards don't make a set or a run yet.";
  else hint = 'Pick cards to lay down or discard.';

  const recap = v.scored;
  const size = v.melds.length > 8 ? 40 : 48;

  return (
    <Board accent="stone" width={640} className="rummy">
      <Seats
        compact
        scores={v.scores.map(plain)}
        notes={recap ? undefined : v.left.map(count)}
        turn={recap && !result ? [] : undefined}
        label="Scores"
      />
      <TableBar>
        <span>{v.target ? `Hand ${v.hand} · To ${v.target}` : 'One hand'}</span>
        {me !== null && !recap && <span>Laid +{v.laid[me]}</span>}
        {me !== null && !recap && (
          <button type="button" className="r-sort" onClick={() => setByRank(!byRank)}>
            Sort by {byRank ? 'suit' : 'rank'}
          </button>
        )}
      </TableBar>

      <CardTable className="r-table">
        {recap ? (
          <div className="r-recap">
            <Heading kicker={v.target ? `Hand ${v.hand}` : 'Final hand'}>
              {recap.out === null ? 'The hand ran out' : `${table.name(recap.out)} went out`}
            </Heading>
            <Scorecard
              columns={['Laid', 'Held', 'Total']}
              rows={v.scores.map((_, i) => ({
                label: table.name(i),
                value: [
                  `+${recap.laid[i]}`,
                  plain(-recap.held[i]),
                  signed(recap.laid[i] - recap.held[i]),
                ],
              }))}
            />
            {active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {v.hand + 1}
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="r-piles">
              <Pile
                count={v.stock}
                label="Draw pile"
                note={`${v.stock} left`}
                onPick={drawing && v.stock ? draw : undefined}
                movable={false}
                target={drawing && v.stock > 0 && dig === null}
              />
              <fieldset className="r-discards" aria-label="Discard pile">
                {v.pile.length ? (
                  v.pile.map((c, i) => (
                    <Card
                      key={c}
                      card={c}
                      mark={usable[i] ? 'you can use this' : undefined}
                      className={drawing ? (usable[i] ? 'r-can' : 'r-off') : undefined}
                      selected={dig !== null && i >= dig ? true : undefined}
                      onClick={
                        drawing
                          ? () => {
                              if (!usable[i]) {
                                setDig(null);
                                setError('You need a set or run for that card.');
                              } else {
                                setError('');
                                setDig(dig === i ? null : i);
                              }
                            }
                          : undefined
                      }
                    />
                  ))
                ) : (
                  <span className="z-muted">No discards</span>
                )}
              </fieldset>
            </div>
            <CardField
              className="r-melds"
              label="Melds"
              size={size}
              deal={v.hand}
              empty="Melds go here"
              groups={v.melds.map((m, i) => ({
                cards: m.cards,
                seat: m.owner,
                tag: m.cards.reduce((t, _, k) => t + r.worth(m, k), 0),
                dim: picked.length > 0 && onto >= 0 && !fits[i],
                mark: picked.length ? fits[i] : m.cards.some((c) => v.fresh.includes(c)),
                label: `${table.whose(m.owner ?? m.by[0])} ${m.run ? 'run' : 'set'}: ${m.cards.map(cardName).join(', ')}${fits[i] ? ', add here' : ''}`,
              }))}
              onPick={
                picked.length
                  ? (i) =>
                      fits[i]
                        ? lay({ cards: picked, onto: i })
                        : setError("Those cards don't fit that meld.")
                  : undefined
              }
            />
          </>
        )}
      </CardTable>

      <Status error={!!error} turn={active && !recap && me} done={!!result}>
        {hint}
      </Status>

      {me !== null && !recap && (
        <>
          <Hand
            cards={cards}
            deal={v.hand}
            group={byRank ? rankOf : suitOf}
            mark={(c) => v.got.includes(c) && 'just drawn'}
            {...(playing
              ? {
                  ...pick.hand,
                  onPlay: (c: PlayingCard) => {
                    setError('');
                    pick.toggle(c);
                  },
                }
              : {})}
          />
          {!result && (
            <Row className="r-acts">
              {v.phase === 'draw' ? (
                <>
                  {v.stock ? (
                    <Button primary={drawing && dig === null} disabled={!drawing} onClick={draw}>
                      Draw
                    </Button>
                  ) : (
                    <Button
                      primary={drawing && dig === null}
                      disabled={!drawing}
                      onClick={() => send(() => move('stop'))}
                    >
                      End hand
                    </Button>
                  )}
                  <Button primary={dig !== null} disabled={dig === null} onClick={take}>
                    {dig === null ? 'Take discard' : `Take ${count(v.pile.length - dig)}`}
                  </Button>
                </>
              ) : (
                <>
                  <Button primary={!!offer} disabled={!offer} onClick={() => lay(offer)}>
                    {offer
                      ? `${offer.onto < 0 ? 'Lay down' : 'Add'} +${r.gain(v.melds, offer)}`
                      : 'Lay down'}
                  </Button>
                  <Button
                    primary={!offer && picked.length === 1}
                    disabled={picked.length !== 1}
                    onClick={discard}
                  >
                    Discard
                  </Button>
                </>
              )}
            </Row>
          )}
        </>
      )}
    </Board>
  );
}
