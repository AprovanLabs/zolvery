import {
  Badge,
  Board,
  Button,
  CardField,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  Pile,
  type PlayingCard,
  type Rank,
  Row,
  Seats,
  SeatTag,
  Status,
  TableBar,
  useKeepFocus,
  useKeys,
  usePick,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'I Doubt It',
  description: 'Play cards face down, claim the rank you need, and call out anyone bluffing.',
  seats: [3, 5],
  setup: ({ seats, random }) => r.start(seats, random),
  turn: r.acting,
  moves: {
    play: (s, cards: PlayingCard[], { seat }) => r.lay(s, seat, cards),
    doubt: (s, turn: number, { seat }) => r.doubt(s, seat, turn),
    trust: (s, _, { seat }) => r.trust(s, seat),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (r.wantsDoubt(v, seat, strength, random)) return ['doubt', v.turns];
    if (r.closing(v, v.left)) return ['trust'];
    return ['play', r.chooseCards(v, strength, random)];
  },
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

const NAMES: Record<string, [string, string]> = {
  A: ['ace', 'aces'],
  '2': ['two', 'twos'],
  '3': ['three', 'threes'],
  '4': ['four', 'fours'],
  '5': ['five', 'fives'],
  '6': ['six', 'sixes'],
  '7': ['seven', 'sevens'],
};
const NUM = ['', 'one', 'two', 'three', 'four'];
const claimText = (n: number, rank: Rank) => `${NUM[n]} ${NAMES[rank][n === 1 ? 0 : 1]}`;
const cardsText = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

export default function View({ state: v, me, result, move, myTurn, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const active = myTurn && !result;
  useKeepFocus(active && `${seq}`);
  const closing = r.closing(v, v.left);
  const final = r.isFinal(v.claim, v.left);
  const playing = active && !closing;
  const pick = usePick(v.cards, r.MOST, v.turns);
  const picked = playing ? pick.picked : [];
  const rank = v.ranks[v.at];
  const max = r.limit(v.left.length);
  const lying = picked.some((c) => c[0] !== rank);

  const lay = () => picked.length && send(() => move('play', picked));
  const doubt = () => active && v.claim && send(() => move('doubt', v.turns));
  const trust = () => active && closing && send(() => move('trust'));
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    const key = k.toLowerCase();
    if (key === 'd' && v.claim) doubt();
    else if (key === 'enter' && picked.length) lay();
    else if (key === 'escape' && picked.length) pick.clear();
    else return;
    return true;
  });

  const d = v.doubt;
  const fresh = d && !v.claim && v.doubted === v.turns ? d : null;
  const told = (x: r.Doubt) =>
    `${x.lied ? 'Caught bluffing!' : 'It was true!'} ${table.name(x.taker)} took ${cardsText(x.took)}.`;

  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (fresh && !fresh.lied && !v.left[fresh.claim.seat]) hint = told(fresh);
    else if (v.left.includes(0))
      hint = `Nobody doubted. ${table.say(v.left.indexOf(0), 'are', 'is')} out.`;
    else hint = 'No turns left. Fewest cards wins.';
  } else if (closing && v.claim) {
    const who = table.name(v.claim.seat);
    if (active)
      hint = final
        ? `${who} played the last of their cards. Doubt it?`
        : 'That was the last play. Doubt it?';
    else
      hint = final
        ? `Will anyone doubt ${v.claim.seat === me ? 'you' : who}?`
        : `${table.name(v.turn)} is deciding…`;
  } else if (!active) hint = `${table.name(v.turn)} is ${v.claim ? 'deciding' : 'playing'}…`;
  else if (picked.length)
    hint = lying ? "That's a bluff. Hope nobody doubts you." : "That's the truth.";
  else if (fresh) {
    hint = told(fresh);
    if (me === fresh.taker) tone = 'bad';
    else if (me === fresh.by || me === fresh.claim.seat) tone = 'good';
  } else if (v.claim) hint = `Doubt it, or claim ${NAMES[rank][1]} yourself.`;
  else hint = `Choose cards to play as ${NAMES[rank][1]}.`;

  const ahead = [0, 1, 2, 3].map((k) => v.ranks[(v.at + k) % v.ranks.length]);

  return (
    <Board accent="stone" width={600} className="doubt">
      <Seats
        compact
        scores={v.left}
        notes={v.left.map((n) => (n === 1 ? 'card' : 'cards'))}
        label="Cards left"
      />
      <TableBar>
        <span>
          {max - v.turns <= v.left.length * 3 && !result
            ? `${max - v.turns} ${max - v.turns === 1 ? 'turn' : 'turns'} left`
            : result || closing
              ? 'Last play'
              : `Next: ${NAMES[rank][1]}`}
        </span>
        {!result && !closing && (
          <span
            className="d-ahead"
            role="img"
            aria-label={`Next ranks: ${ahead.map((x) => NAMES[x][1]).join(', ')}`}
          >
            {ahead.map((x, i) => (
              <b key={x} data-now={i === 0 || undefined}>
                {x}
              </b>
            ))}
          </span>
        )}
      </TableBar>

      <CardTable className="d-table">
        {v.claim ? (
          <div className="d-center" key={v.turns}>
            <SeatTag seat={v.claim.seat}>{table.name(v.claim.seat)}</SeatTag>
            <Heading kicker={v.claim.seat === me ? 'claim' : 'claims'}>
              “{claimText(v.claim.count, v.claim.rank)}”
            </Heading>
            <Pile count={v.pile} label="Pile" note={`${cardsText(v.pile)} in the pile`} />
          </div>
        ) : fresh ? (
          <div className="d-center" key={`d${v.turns}`}>
            <span className="d-who">
              <SeatTag seat={fresh.by}>{table.name(fresh.by)}</SeatTag> doubted{' '}
              {claimText(fresh.claim.count, fresh.claim.rank)}
            </span>
            <CardField
              size={64}
              label="Revealed cards"
              groups={fresh.cards.map((c) => ({ cards: [c], label: cardName(c) }))}
            />
            <Badge tone={fresh.lied ? 'bad' : 'good'}>{fresh.lied ? 'Bluff' : 'Truth'}</Badge>
          </div>
        ) : result ? (
          <div className="d-center">
            <Heading kicker="Final play">
              {v.left.includes(0) ? 'Nobody doubted' : 'Out of turns'}
            </Heading>
            {v.pile > 0 && <Pile count={v.pile} label="Pile" note={cardsText(v.pile)} />}
          </div>
        ) : (
          <div className="d-center">
            <Heading kicker="The first claim is">Aces</Heading>
            <Pile label="Pile" note="Empty pile" />
          </div>
        )}
      </CardTable>
      {d && v.claim && v.turns - v.doubted <= v.left.length && (
        <p className="d-news">
          Earlier: {table.name(d.by)} doubted{' '}
          {d.claim.seat === me ? 'you' : table.name(d.claim.seat)}. {told(d)}
        </p>
      )}

      <Status turn={active && me} tone={tone} done={!!result}>
        {hint}
      </Status>

      {me !== null && (
        <Hand
          cards={v.cards}
          group={(c) => c[0]}
          mark={
            playing
              ? (c) => c[0] === rank && 'the rank to claim'
              : fresh?.taker === me
                ? (c) => fresh.cards.includes(c) && 'just picked up'
                : undefined
          }
          {...(playing ? pick.hand : {})}
          empty="No cards left"
        />
      )}
      {me !== null && !result && (
        <Row className="d-acts">
          <Button primary={active && closing} disabled={!active || !v.claim} onClick={doubt}>
            I doubt it!
          </Button>
          {closing ? (
            <Button disabled={!active} onClick={trust}>
              Let it stand
            </Button>
          ) : (
            <Button primary={picked.length > 0} disabled={!picked.length} onClick={lay}>
              {picked.length ? `Claim ${claimText(picked.length, rank)}` : 'Claim'}
            </Button>
          )}
        </Row>
      )}
    </Board>
  );
}
