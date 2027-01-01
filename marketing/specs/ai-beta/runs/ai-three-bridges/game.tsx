import {
  aceLow,
  Board,
  bestOf,
  CardTable,
  deal,
  deck,
  defineGame,
  Hand,
  type PlayingCard,
  rankOf,
  refuse,
  type Seat,
  Seats,
  Spread,
  Status,
  Tile,
  useDraft,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import './style.css';

const LANES = [0, 1, 2];
const NAMES = ['First', 'Second', 'Third'];

// Each card counts once for every card of its number in the same row.
const total = (cards: PlayingCard[]) =>
  cards.reduce((sum, c) => sum + aceLow(c) * cards.filter((d) => rankOf(d) === rankOf(c)).length, 0);

const bridgesWon = (rows: PlayingCard[][][], seat: Seat) =>
  LANES.filter((l) => total(rows[seat][l]) > total(rows[1 - seat][l])).length;

export const game = defineGame({
  name: 'Three Bridges',
  description: 'Play your cards to win two of three bridges, and match numbers to multiply them.',
  seats: 2,
  setup: ({ random }) => {
    const cards = deck({ ranks: ['A', '2', '3', '4', '5', '6', '7', '8', '9'] }, random);
    const { hands, rest } = deal(cards, 2, 4);
    return {
      hands,
      deck: rest,
      rows: [
        [[], [], []],
        [[], [], []],
      ] as PlayingCard[][][],
      turn: 0,
      last: null as PlayingCard | null,
    };
  },
  turn: (s) => s.turn,
  moves: {
    play(s, a: { card: PlayingCard; lane: number }, { seat }) {
      const at = s.hands[seat].indexOf(a?.card as PlayingCard);
      if (at < 0) refuse('That card is not in your hand');
      if (!LANES.includes(a.lane)) refuse('Pick a bridge');
      if (s.rows[seat][a.lane].length >= 3) refuse('Your side of that bridge is full');
      s.hands[seat].splice(at, 1);
      s.rows[seat][a.lane].push(a.card);
      const next = s.deck.shift();
      if (next) s.hands[seat].push(next);
      s.last = a.card;
      s.turn = 1 - seat;
    },
  },
  view: (s, seat) => ({
    hand: seat === null ? [] : s.hands[seat],
    rows: s.rows,
    last: s.last,
  }),
  end: (s) => {
    if (s.rows.some((side) => side.some((row) => row.length < 3))) return null;
    const a = bridgesWon(s.rows, 0);
    const b = bridgesWon(s.rows, 1);
    if (a !== b) return { winners: [a > b ? 0 : 1], label: `Bridges ${Math.max(a, b)} to ${Math.min(a, b)}` };
    const sum = (seat: number) => s.rows[seat].reduce((n, row) => n + total(row), 0);
    const x = sum(0);
    const y = sum(1);
    if (x === y) return { winners: [], label: 'A perfect tie' };
    return { winners: [x > y ? 0 : 1], label: `Bridges tied, won on points ${Math.max(x, y)} to ${Math.min(x, y)}` };
  },
  bot: (v, { seat, random, strength }) => {
    const options = v.hand.flatMap((card) =>
      LANES.filter((lane) => v.rows[seat][lane].length < 3).map((lane) => ({ card, lane })),
    );
    const noise = strength === 'easy' ? 0.6 : strength === 'medium' ? 0.2 : 0.01;
    const choice = bestOf(
      options,
      (o) => {
        const open = 18 - v.rows.flat(2).length;
        return LANES.reduce((score, l) => {
          const mine = l === o.lane ? [...v.rows[seat][l], o.card] : v.rows[seat][l];
          const theirs = v.rows[1 - seat][l];
          const lead = total(mine) + (3 - mine.length) * 6 - total(theirs) - (3 - theirs.length) * 6;
          return score + 1 / (1 + Math.exp(-lead / (2 + open / 2)));
        }, random.next() * noise);
      },
      random,
    );
    return choice ? ['play', choice] : null;
  },
});

export default function View({ state, move, me, myTurn, turn, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [picked, pick] = useDraft<PlayingCard | null>(null);
  const near = table.bottom;
  const far = 1 - near;
  const mark = (c: PlayingCard) => c === state.last;

  return (
    <Board width={440} accent="sea">
      <Seats
        scores={[bridgesWon(state.rows, 0), bridgesWon(state.rows, 1)]}
        notes={['bridges', 'bridges']}
      />
      <CardTable label="Bridges">
        <div className="bridges">
          {LANES.map((l) => {
            const a = total(state.rows[near][l]);
            const b = total(state.rows[far][l]);
            const open = myTurn && !!picked && state.rows[near][l].length < 3;
            return (
              <div className="bridge" key={l}>
                <Spread size={34} cards={state.rows[near][l]} mark={mark} label={`${table.whose(near)} side`} />
                <Tile
                  seat={a > b ? near : b > a ? far : undefined}
                  caption={open ? 'Play here' : undefined}
                  label={`${NAMES[l]} bridge, ${a} to ${b}${open ? ', play here' : ''}`}
                  onClick={open ? () => send(() => move('play', { card: picked, lane: l })) : undefined}
                >
                  {a} : {b}
                </Tile>
                <Spread size={34} cards={state.rows[far][l]} mark={mark} label={`${table.whose(far)} side`} />
              </div>
            );
          })}
        </div>
      </CardTable>
      <Status turn={!result && myTurn ? me : false} done={!!result}>
        {result
          ? result.label
          : !myTurn
            ? table.turnOf(turn[0])
            : picked
              ? 'Now tap a bridge score.'
              : 'Pick a card. Pairs count double!'}
      </Status>
      <Hand
        cards={state.hand}
        onPlay={myTurn ? (c) => pick(c) : undefined}
        selected={(c) => c === picked}
        label="Your hand"
      />
    </Board>
  );
}
