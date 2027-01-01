import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Heading,
  Pile,
  Piles,
  type PlayingCard,
  Row,
  Seats,
  SIDE_WINS,
  Status,
  type Suit,
  SuitMark,
  sortHand,
  suitName,
  suitOf,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseCard, chooseDiscard, chooseTrump } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Euchre',
  description: 'Team up with a partner, choose trump, and take three of the five tricks.',
  seats: 4,
  teams: 2,
  settings: {
    target: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '5', label: 'To 5 points' },
        { value: '10', label: 'To 10 points' },
      ],
      default: '5',
    },
  },
  setup: ({ settings, random }) => r.start(Number(settings.target), random),
  turn: r.acting,
  moves: {
    make: (s, call: [Suit, boolean], { seat }) => r.make(s, seat, call),
    pass: (s, _, { seat }) => r.pass(s, seat),
    discard: (s, card: PlayingCard, { seat }) => r.discard(s, seat, card),
    play: (s, card: PlayingCard, { seat }) => r.playCard(s, seat, card),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'scored') return ['next'];
    if (v.phase === 'discard') return ['discard', chooseDiscard(v.cards, v.trump!)];
    if (v.phase === 'play') return ['play', chooseCard(v, seat, strength, random)];
    const c = chooseTrump(v, seat, strength, random);
    return c ? ['make', c] : ['pass'];
  },
  boards: { wins: SIDE_WINS },
});

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { phase, hand, trick, trump, maker } = v;
  const rules = trump ? r.RULES[trump] : {};
  const out = r.sittingOut(v);
  const done = Math.floor(v.history.length / (out === null ? 4 : 3));
  const shown = useTrick(trick, v.lastTrick, v.lastTrick ? `${hand}:${done}` : null, { rules });
  const busy = shown.busy;
  const active = myTurn && !result && !busy;
  const [error, setError] = useDraft('');
  const [alone, setAlone] = useDraft(false);
  useKeepFocus(active && `${hand}:${phase}:${done}`);

  const up = suitOf(v.up);
  const calling = active && (phase === 'order' || phase === 'name');
  const dropping = active && phase === 'discard';
  const playing = active && phase === 'play';
  const recap = busy ? null : v.scored;
  const preview = trump ?? (phase === 'order' ? up : null);
  const cards = sortHand(v.cards, {
    ...(preview ? r.RULES[preview] : {}),
    suits: preview ? [preview, ...ORDER.filter((s) => s !== preview)] : ORDER,
  });
  const options = playing ? r.legal(cards, trick, trump!) : dropping ? cards : [];
  const led = trick.length && trump ? r.RULES[trump].suit(trick[0].card) : null;
  const others = ORDER.filter((s) => s !== up);
  const forced = r.mustName(v);

  const call = (s: Suit) => calling && send(() => move('make', [s, alone]));
  const pass = () => calling && !forced && send(() => move('pass'));
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    const key = k.toUpperCase();
    if (recap && k === 'Enter') send(() => move('next'));
    else if (!calling) return;
    else if (key === 'P') pass();
    else if (key === 'A') setAlone(!alone);
    else if (phase === 'order' && key === 'O') call(up);
    else if (phase === 'name' && others.includes(key as Suit)) call(key as Suit);
    else return;
    return true;
  });

  const us = r.teamOf(table.bottom);
  const mate = me === null ? null : r.partnerOf(me);
  const news = shown.taken ? `${table.name(shown.taken.winner)} took the trick.` : '';

  let hint: string;
  if (busy) hint = news || shown.waiting;
  else if (error) hint = error;
  else if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (me === null) hint = `${table.name(result.winners[0])}'s team won.`;
    else hint = result.winners.includes(me) ? 'Your team won!' : 'The other team won.';
  } else if (recap) hint = active ? `Game to ${v.target}.` : 'Waiting for the others…';
  else if (calling) {
    if (alone) hint = 'Alone, your partner sits out. All five tricks score 4.';
    else if (phase === 'order')
      hint =
        v.dealer === me
          ? `Pick it up and make ${suitName(up)} trump?`
          : `Make ${suitName(up)} trump? ${table.name(v.dealer)} gets this card.`;
    else
      hint = forced
        ? 'Everyone passed. As dealer, you must name trump.'
        : 'Name a trump suit, or pass.';
  } else if (dropping) hint = 'Choose a card to discard.';
  else if (playing) {
    if (!led) hint = news ? `${news} Your lead.` : 'Your lead.';
    else
      hint =
        r.RULES[trump!].suit(options[0]) === led
          ? `Your turn. Follow ${suitName(led)}.`
          : `No ${suitName(led)}. Play any card.`;
  } else if (out !== null && out === me) hint = `${table.name(maker!)} is playing alone.`;
  else if (phase === 'order' || phase === 'name') hint = `${table.name(v.turn)} is deciding…`;
  else if (phase === 'discard') hint = `${table.name(v.turn)} is discarding…`;
  else hint = news || `${table.name(v.turn)} is playing…`;

  const tricks = v.tricks.slice();
  if (shown.held && !shown.taken) tricks[shown.held.winner]--;
  const scores = v.scores.map((n, t) => (busy && v.scored ? n - v.scored.change[t] : n));
  const notes = r.SEATS.map((i) => {
    let text: string;
    if (i === out) text = 'Sits out';
    else if (phase === 'order' || phase === 'name')
      text = v.passed[i] ? 'Pass' : i === v.dealer ? 'Dealer' : '–';
    else text = `${tricks[i]} ${tricks[i] === 1 ? 'trick' : 'tricks'}`;
    if (i === mate && text === '–') text = 'Partner';
    return i === mate ? (
      <span key={i} className="u-mate" title="Your partner">
        {text !== 'Partner' && <span className="z-hidden">Partner, </span>}
        {text}
      </span>
    ) : (
      text
    );
  });

  const sideTricks = (t: number) => tricks[t] + tricks[t + 2];
  const headline = (s: r.Scored) => {
    const mine = me !== null && r.teamOf(s.maker) === us;
    if (s.took < 3)
      return mine ? 'Your team was euchred' : me === null ? 'Euchred!' : 'You euchred them!';
    if (s.took === 5) return s.alone ? 'All five, alone!' : 'A march!';
    return mine ? 'Your team made it' : me === null ? 'Makers made it' : 'They made it';
  };

  return (
    <Board accent="stone" className="euchre5">
      <Seats
        compact
        scores={r.SEATS.map((i) => scores[r.teamOf(i)])}
        notes={notes}
        turn={recap && !result ? [] : shown.lit}
        label="Team scores"
      />
      <TableBar>
        {trump && maker !== null && !recap ? (
          <>
            <span className="u-trump">
              <SuitMark suit={trump} /> {table.name(maker)} {v.alone ? 'alone' : 'called'}
            </span>
            {me !== null && (
              <span>
                <span className="u-mate">Us</span> <b>{sideTricks(us)}</b> · Them{' '}
                <b>{sideTricks(1 - us)}</b>
              </span>
            )}
          </>
        ) : (
          <>
            <span>Hand {hand}</span>
            <span>Game to {v.target}</span>
          </>
        )}
      </TableBar>

      <CardTable steady={!result || busy}>
        {recap ? (
          <div className="u-panel">
            <Heading
              kicker={`${table.name(recap.maker)} called ${suitName(recap.trump)}${recap.alone ? ' alone' : ''} · ${recap.took} ${recap.took === 1 ? 'trick' : 'tricks'}`}
            >
              {headline(recap)}
            </Heading>
            <ol className="u-sides" aria-label="Team scores">
              {[us, 1 - us].map((t) => (
                <li key={t} data-good={recap.change[t] > 0 || undefined}>
                  <span>
                    {table.name(t)} &amp; {table.name(t + 2)}
                  </span>
                  <b>{v.scores[t]}</b>
                  <small>{recap.change[t] ? `+${recap.change[t]}` : '–'}</small>
                </li>
              ))}
            </ol>
            {active && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 1}
              </Button>
            )}
          </div>
        ) : phase === 'order' || phase === 'name' || phase === 'discard' ? (
          <div className="u-panel">
            {phase === 'discard' ? (
              <Heading kicker={`${table.name(maker!)} called ${suitName(trump!)}`}>
                <SuitMark suit={trump!} /> {title(trump!)} are trump
              </Heading>
            ) : (
              <Piles>
                <Pile
                  cards={phase === 'order' ? [null, null, null, v.up] : [null, null, null, null]}
                  label={phase === 'order' ? 'Turned-up card' : 'Turned-down card'}
                  note={
                    phase === 'order'
                      ? me !== null
                        ? `${r.trumpsIn(cards, up)} trump with ${suitName(up)}`
                        : `${table.whose(v.dealer)} deal`
                      : `${title(up)} turned down`
                  }
                />
              </Piles>
            )}
            {calling && phase === 'name' && (
              <fieldset className="u-suits" aria-label="Trump">
                {others.map((s) => (
                  <Button
                    key={s}
                    aria-label={`${title(s)}, ${r.trumpsIn(cards, s)} trump`}
                    onClick={() => call(s)}
                  >
                    <SuitMark suit={s} />
                    <small>{r.trumpsIn(cards, s)} trump</small>
                  </Button>
                ))}
              </fieldset>
            )}
            {calling && (
              <Row className="u-acts">
                {phase === 'order' && (
                  <Button primary onClick={() => call(up)}>
                    {v.dealer === me ? 'Pick it up' : 'Order up'}
                  </Button>
                )}
                {!forced && <Button onClick={pass}>Pass</Button>}
                <Button className="u-alone" aria-pressed={alone} onClick={() => setAlone(!alone)}>
                  Go alone
                </Button>
              </Row>
            )}
          </div>
        ) : (
          <Trick {...shown.trick} />
        )}
      </CardTable>

      <Status error={!!error && !busy} turn={active && !recap && me} done={!!result && !busy}>
        {hint}
      </Status>

      {me !== null && !recap && (
        <Hand
          cards={cards}
          deal={hand}
          group={(c) => (preview ? r.RULES[preview].suit(c) : c[1])}
          mark={dropping ? (c) => c === v.up && 'just picked up' : undefined}
          onPlay={
            playing
              ? (c) => send(() => move('play', c))
              : dropping
                ? (c) => send(() => move('discard', c))
                : undefined
          }
          playable={playing ? (c) => options.includes(c) : undefined}
          onRefuse={() => led && setError(`Follow suit with ${suitName(led)}.`)}
        />
      )}
    </Board>
  );
}
