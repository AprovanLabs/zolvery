import {
  Board,
  CardTable,
  cardName,
  deck,
  defineGame,
  Hand,
  Meter,
  Pile,
  Piles,
  type PlayingCard,
  rankOf,
  rankValue,
  refuse,
  Seats,
  Stat,
  Stats,
  Status,
  useBeat,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';

const BRIM = 21;

const after = (total: number, card: PlayingCard) => {
  const r = rankOf(card);
  if (r === 'K') return BRIM;
  if (r === 'J') return Math.max(0, total - 10);
  if (r === 'A') return total + 1;
  return total + Math.min(10, rankValue(card));
};

export const game = defineGame({
  name: 'Brimful',
  description: 'Take turns filling the cup, and don’t be the one who spills it.',
  seats: 2,
  setup: ({ random }) => {
    const stock = deck('standard', random);
    const hands = [stock.splice(0, 5), stock.splice(0, 5)];
    return {
      stock,
      hands,
      pile: [] as PlayingCard[],
      used: [] as PlayingCard[],
      total: 0,
      lives: [3, 3],
      turn: 0,
      plays: 0,
      last: null as null | { seat: number; card: PlayingCard; spilled: boolean },
    };
  },
  turn: (s) => s.turn,
  moves: {
    play(s, card: PlayingCard, { seat, random }) {
      const hand = s.hands[seat];
      const i = hand.indexOf(card);
      if (i < 0) refuse('That card is not in your hand');
      const next = after(s.total, card);
      const spilled = next > BRIM;
      s.pile.push(card);
      s.last = { seat, card, spilled };
      s.plays++;
      if (spilled) {
        s.lives[seat]--;
        s.used.push(...s.pile);
        s.pile = [];
        s.total = 0;
      } else {
        s.total = next;
        s.turn = 1 - seat;
      }
      if (!s.stock.length) {
        s.stock = random.shuffle(s.used);
        s.used = [];
      }
      const drawn = s.stock.pop();
      if (drawn) hand[i] = drawn;
      else hand.splice(i, 1);
    },
  },
  view: (s, seat) => ({
    hand: seat === null ? [] : s.hands[seat],
    left: s.stock.length,
    total: s.total,
    lives: s.lives,
    plays: s.plays,
    last: s.last,
  }),
  end: (s) => {
    const out = s.lives.indexOf(0);
    return out < 0 ? null : { winners: [1 - out], label: 'The cup ran over' };
  },
  bot: (v, { random, strength }) => {
    const safe = v.hand.filter((c) => after(v.total, c) <= BRIM);
    if (!safe.length) return ['play', random.pick(v.hand)];
    if (strength === 'easy') return ['play', random.pick(safe)];
    // Push the cup high, but hold on to the cards that rescue later.
    const keep: Partial<Record<string, number>> = { J: 22, K: 10, A: 12, '2': 8, '3': 6, '4': 4 };
    const score = (c: PlayingCard) => after(v.total, c) - (keep[rankOf(c)] ?? 0) + random.next();
    return ['play', safe.map((c) => [score(c), c] as const).sort((a, b) => b[0] - a[0])[0][1]];
  },
});

export default function View({ state, move, me, myTurn, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const beat = useBeat(state, (was, now) => {
    const last = now.last;
    if (now.plays === was.plays || !last?.spilled) return;
    return {
      by: last.seat,
      text: `${table.say(last.seat, 'spill', 'spills')} the cup!`,
      detail: 'One life lost.',
      tone: last.seat === me ? 'bad' : 'good',
      long: true,
    };
  });
  const ready = myTurn && !beat.busy;
  const stuck = state.hand.every((c) => after(state.total, c) > BRIM);
  const last = state.last;
  return (
    <Board accent="sea" material="paper" width={440}>
      <Seats
        beat={beat}
        notes={state.lives.map((n, s) => (
          <Meter key={s} label="Lives" hideLabel figure="heart" value={n} max={3} />
        ))}
      />
      <Stats>
        <Stat
          big
          label="In the cup"
          figure="drop"
          value={`${state.total}/${BRIM}`}
          tone={state.total >= 17 ? 'bad' : undefined}
        />
      </Stats>
      <CardTable>
        <Piles label="Table">
          <Pile count={state.left} label="Draw pile" note={`${state.left} left`} />
          <Pile
            cards={last ? [last.card] : []}
            label={last ? `Last played, ${cardName(last.card)}` : 'Nothing played yet'}
            note={last?.spilled ? 'Spilled' : 'Last card'}
          />
        </Piles>
      </CardTable>
      <Status turn={myTurn ? me : false} beat={beat} done={!!result}>
        {result
          ? result.label
          : !myTurn
            ? table.waiting
            : stuck
              ? 'Every card spills. Pick one to throw.'
              : 'Play a card. J takes 10 away, K fills to 21.'}
      </Status>
      <Hand
        cards={state.hand}
        holds={5}
        playable={() => ready}
        mark={(c) => ready && after(state.total, c) > BRIM && 'would spill'}
        onPlay={(c) => send(() => move('play', c))}
        label="Your hand"
      />
    </Board>
  );
}
