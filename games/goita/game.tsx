import {
  AutoSwitch,
  Board,
  BoutActions,
  Bouts,
  Button,
  type CardFaces,
  CardTable,
  defineGame,
  Figure,
  Hand,
  Heading,
  Seats,
  SeatTag,
  SIDE_WINS,
  Spread,
  Status,
  shedSeats,
  TableBar,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRoom,
  useSend,
  useSound,
  useTable,
  type ViewProps,
  without,
} from 'zolvery';
import { choose, keeps } from './bot';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: 'Goita',
  description: 'Match the attack, strike back with a piece of your own, and finish on a big one.',
  seats: 4,
  teams: 2,
  settings: {
    target: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: '150', label: 'To 150 points' },
        { value: '80', label: 'To 80 points' },
        { value: '0', label: 'One hand' },
      ],
      default: '150',
    },
  },
  setup: ({ settings, random }) => r.start(Number(settings.target), random),
  turn: r.acting,
  moves: {
    play: (s, args: [r.Piece, r.Piece], { seat }) => r.playPair(s, seat, args),
    pass: (s, _, { seat }) => r.pass(s, seat),
    keep: (s, keep: boolean, { random }) => r.answer(s, keep, random),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.phase === 'scored') return ['next'];
    if (v.phase === 'ask') return ['keep', keeps(v, strength, random)];
    return choose(v, seat, strength, random);
  },
  boards: { wins: SIDE_WINS },
});

const nameOf = (c: r.Piece) => `${r.NAME[c]}, ${r.VALUE[c]} points`;
const low = (c: r.Piece) => r.NAME[c].toLowerCase();

const FACES: CardFaces<r.Piece> = {
  draw: (c) => (
    <svg viewBox="0 0 60 84" className="g-face" aria-hidden="true">
      <text className="g-value" x="30" y="19" textAnchor="middle">
        {r.VALUE[c]}
      </text>
      <Figure art={r.ART[c]} still at={[9, 22, 42]} />
      <text className="g-name" x="30" y="77" textAnchor="middle">
        {r.NAME[c]}
      </text>
    </svg>
  ),
  name: nameOf,
  back: 'Face-down piece',
  className: 'g-card',
  least: 56,
  material: 'wood',
};

const SMALL: CardFaces<r.Piece> = {
  ...FACES,
  draw: (c) => (
    <svg viewBox="0 0 60 60" className="g-face" aria-hidden="true">
      <Figure art={r.ART[c]} still at={[6, 6, 48]} />
    </svg>
  ),
  className: 'g-card g-small',
};

const FIVES: r.Piece[] = ['P', 'P', 'P', 'P', 'P'];

export default function View({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const wide = !useRoom().portrait;
  const [error, setError] = useDraft('');
  const [picked, setPicked] = useDraft<number | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(v.pairs, v.dealt, 650);
  const busy = pace.busy;
  const active = table.active && !busy;
  useKeepFocus(active && `${seq}:${picked}`);

  const pairs = busy ? v.pairs.slice(0, pace.shown) : v.pairs;
  const left = v.left.slice();
  for (const p of v.pairs.slice(pairs.length)) left[p.seat] += 2;
  const recap = busy ? null : v.scored;
  useSound(recap ? v.dealt : 0, (_, now) => now > 0 && 'coin');

  const us = r.side(table.bottom);
  const mate = me === null ? null : r.mateOf(me);
  const scores = v.scores.map((n, t) =>
    busy && v.scored && r.side(v.scored.winner) === t ? n - v.scored.points : n,
  );
  const sideName = (t: number) => (me === null ? `Team ${t + 1}` : t === us ? 'Us' : 'Them');

  const cards = r.sorted(v.cards);
  const playing = active && v.phase === 'play';
  const asking = active && v.phase === 'ask';
  const f = v.phase === 'play' ? r.facing(v, v.turn) : null;
  const shown = r.kingShown(v.pairs);
  const options = playing ? r.firsts(cards, f) : [];
  // One kind of answer needs no choosing.
  const only = f && options.length === 1 ? cards.indexOf(options[0]) : null;
  const at = playing ? (only ?? picked) : null;
  const first = at === null ? null : cards[at];
  const seconds = first ? r.attacks(cards, first, f, shown) : [];
  const stuck = playing && !options.length;
  const auto = useAuto(stuck && (() => move('pass')), { auto: true, wait: 1000 });
  const last = v.pairs[v.pairs.length - 1];
  const most = wide ? 4 : 2;
  const closing = cards.length === 2;

  const usable = (c: r.Piece, i: number) =>
    first ? i === at || seconds.includes(c) : options.includes(c);
  const press = (c: r.Piece, i: number) => {
    setError('');
    if (!first) setPicked(i);
    else if (i !== at) send(() => move('play', [first, c]));
    else if (only !== null && seconds.includes(c)) send(() => move('play', [first, c]));
    else if (only === null) setPicked(null);
  };
  const pass = () => {
    if (playing && f) send(() => move('pass'));
  };
  useKeys((k, e) => {
    if (e.repeat || !active) return;
    if (k === 'Escape' && picked !== null) setPicked(null);
    else if (k.toLowerCase() === 'p' && playing && f) pass();
    else if (k === 'Enter' && recap) send(() => move('next'));
    else return;
    return true;
  });

  const prize = (c: r.Piece) => (first ? r.worth(first, c, !f) : 0);
  const best = seconds.reduce((n, c) => Math.max(n, prize(c)), 0);
  const holder = r.mateOf(v.turn);

  let hint: string;
  if (busy) {
    const p = pairs[pairs.length - 1];
    hint =
      pace.next !== null
        ? `${table.name(pace.next)} is playing…`
        : p
          ? `${table.name(p.seat)} attacked with a ${low(p.attack)}.`
          : 'Pieces are landing…';
  } else if (error) hint = error;
  else if (result) {
    if (result.forfeit !== undefined) hint = 'The game ended early.';
    else if (me === null) hint = `${sideName(r.side(result.winners[0]))} won.`;
    else hint = result.winners.includes(me) ? 'Your team won!' : 'The other team won.';
  } else if (recap) hint = active ? `First team to ${v.target} wins.` : 'Waiting for the others…';
  else if (v.phase === 'ask')
    hint = asking ? 'Play this hand, or deal again?' : `${table.name(v.turn)} is deciding…`;
  else if (!playing) hint = table.waiting;
  else if (stuck) hint = `Nothing matches the ${low(f!)}.${auto ? ' Passing…' : ''}`;
  else if (first && closing)
    hint =
      seconds.length > 1 && prize(seconds[0]) !== prize(seconds[1])
        ? `Choose your last attack to score up to ${best}.`
        : `Play your last attack to score ${best}.`;
  else if (first && only !== null)
    hint =
      last.seat === mate
        ? 'Partner attacked. Pass or attack.'
        : `Your ${low(first)} matches. Attack or pass.`;
  else if (first) hint = 'Now choose a piece to attack with.';
  else if (f)
    hint =
      last.seat === mate ? 'Partner attacked. Pass or match it.' : `Match the ${low(f)}, or pass.`;
  else hint = v.pairs.length ? 'All passed. Hide a piece face down.' : 'Hide any piece face down.';

  const earlier = r.sorted(
    pairs
      .slice(0, Math.max(0, pairs.length - most))
      .flatMap((p) => (p.first ? [p.first, p.attack] : [p.attack])),
  );
  const notes = r.SEATS.map((i) => {
    const passed = !busy && !recap && v.passed.includes(i);
    if (i === mate) return 'partner';
    return passed ? 'passed' : null;
  });
  const rest = first ? without(cards, first) : cards;

  return (
    <Board accent="sand" width={wide ? 840 : undefined} className="goita">
      <Seats
        {...shedSeats(left, [], { unit: 'piece', notes })}
        turn={busy ? (pace.next !== null ? [pace.next] : []) : recap && !result ? [] : undefined}
      />
      <TableBar className="g-bar">
        <span>
          {v.target ? (
            <>
              {sideName(us)} <b>{scores[us]}</b> · {sideName(1 - us)} <b>{scores[1 - us]}</b>
              {` · to ${v.target}`}
            </>
          ) : (
            'One hand'
          )}
        </span>
        {me !== null && <AutoSwitch label="Auto-pass" auto />}
      </TableBar>

      <CardTable className="g-table">
        {recap ? (
          <div className="g-recap" data-wide={wide || undefined}>
            <Heading kicker={r.how(recap)}>
              {`${table.say(recap.winner, 'score', 'scores')} ${recap.points}`}
            </Heading>
            <Spread
              cards={recap.pieces}
              faces={FACES}
              size={wide ? 64 : 72}
              label="Pieces that scored"
            />
            <div className="g-left">
              {r.SEATS.filter((i) => recap.hands[i].length).map((i) => (
                <div key={i}>
                  <SeatTag seat={i} />
                  <Spread
                    cards={r.sorted(recap.hands[i])}
                    faces={SMALL}
                    size={26}
                    label={`${table.whose(i)} pieces left`}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : v.phase === 'ask' ? (
          <div className="g-recap">
            <Heading
              kicker="Five pawns"
              detail={
                asking
                  ? 'Everyone has seen them. As their partner, you decide whether to play on.'
                  : 'Their partner decides whether to play on or deal again.'
              }
            >
              {holder === me ? 'You were dealt five pawns' : `${table.name(holder)} has five pawns`}
            </Heading>
            <Spread cards={FIVES} faces={FACES} size={52} label="Five pawns" />
          </div>
        ) : (
          <div className="g-felt">
            <Bouts
              bouts={pairs.map(r.boutOf)}
              faces={FACES}
              layout="reply-across"
              columns={most}
              most={most}
              latest
              tags
              deal={v.dealt}
              size={wide ? 84 : 76}
              mark={(i) => i === pairs.length - 1}
              onSkip={busy ? pace.skip : undefined}
              label="Latest plays"
              empty="No pieces played yet"
            />
            <div className="g-earlier">
              {earlier.length > 0 && (
                <>
                  <span>Earlier</span>
                  <Spread
                    cards={earlier}
                    faces={SMALL}
                    size={wide ? 30 : 24}
                    deal={v.dealt}
                    label="Pieces played earlier"
                  />
                </>
              )}
            </div>
          </div>
        )}
      </CardTable>

      <BoutActions
        inline={v.phase === 'play' || !!recap}
        status={
          <Status
            error={!!error && !busy}
            turn={active && !recap && !(stuck && auto) && me}
            done={!!result && !busy}
          >
            {hint}
          </Status>
        }
      >
        {me !== null &&
          (recap ? (
            <Button primary disabled={!active} onClick={() => send(() => move('next'))}>
              Next hand
            </Button>
          ) : v.phase === 'ask' ? (
            asking && (
              <>
                <Button primary onClick={() => send(() => move('keep', true))}>
                  Play on
                </Button>
                <Button onClick={() => send(() => move('keep', false))}>Redeal</Button>
              </>
            )
          ) : picked !== null && playing ? (
            <Button onClick={() => setPicked(null)}>Undo</Button>
          ) : (
            <Button primary={stuck} disabled={!playing || !f} onClick={pass}>
              Pass
            </Button>
          ))}
      </BoutActions>

      {me !== null && !recap && (
        <Hand
          cards={cards}
          faces={FACES}
          layout="rack"
          size={wide ? 80 : 64}
          holds={r.HAND}
          deal={v.dealt}
          onPlay={playing ? press : undefined}
          playable={playing ? usable : undefined}
          selected={playing ? (_, i) => i === at : undefined}
          onRefuse={(c) =>
            setError(
              first && rest.includes(c)
                ? 'A king attacks only once the other king has shown.'
                : f
                  ? c === 'K'
                    ? `A king can't match a ${low(f)}.`
                    : `Match the ${low(f)} with another ${low(f)}.`
                  : '',
            )
          }
          empty="No pieces left"
        />
      )}
    </Board>
  );
}
