import { type ReactNode, useMemo } from 'react';
import {
  Board,
  Button,
  CardChip,
  CardField,
  type CardGroup,
  CardTable,
  cardName,
  defineGame,
  Hand,
  Heading,
  Pile,
  Piles,
  type PlayingCard,
  Reference,
  Row,
  rankLabel,
  rankValue,
  Scorecard,
  type Seat,
  Seats,
  SeatTag,
  Status,
  sortByRank,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { chosen, NONE, type Offer, offers, onto, type Pick, press, tossed, whyNot } from './pick';
import {
  BONUS,
  CANASTA,
  discard,
  drawCard,
  find,
  goOut,
  isCanasta,
  isWild,
  type Lay,
  layDown,
  laysFor,
  type Meld,
  OUT,
  outcome,
  type Play,
  plainLay,
  points,
  rankIn,
  rewind,
  see,
  start,
  type Tally,
  takePile,
  tryLay,
  tryTake,
  wayOut,
  wildsIn,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Quick Canasta',
  description: 'Build sets of a kind and carry off the whole discard pile.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => [s.turn],
  moves: {
    draw(s, _, { seat }) {
      drawCard(s, seat);
    },
    take(s, _, { seat }) {
      takePile(s, seat);
    },
    lay(s, lays: Lay[], { seat }) {
      layDown(s, seat, lays);
    },
    discard(s, card: PlayingCard, { seat }) {
      discard(s, seat, card);
    },
    out(s, _, { seat }) {
      goOut(s, seat);
    },
  },
  view: see,
  end: outcome,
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

const FACES: Record<string, string> = { J: 'jacks', Q: 'queens', K: 'kings', A: 'aces' };
const plural = (r: string) => FACES[r] ?? `${r === 'T' ? '10' : r}s`;
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const power = (c: PlayingCard) => (isWild(c) ? 0 : rankValue(c));
const sorted = (cards: PlayingCard[]) => sortByRank(cards, { low: true, power });

const GUIDE = [
  { label: 'Each card laid down', value: '+1' },
  { label: `Canasta: ${CANASTA} cards, or all 4 of a rank`, value: `+${BONUS}` },
  { label: 'Going out', value: `+${OUT}` },
  { label: 'Each card left in hand', value: '−1' },
];

function offerLabel(o: Offer) {
  const wilds = o.extra ? ` with ${o.extra === 1 ? 'a 2' : 'two 2s'}` : '';
  if (o.canasta) return `Canasta${wilds}`;
  return `${o.grows ? 'Add' : 'Lay down'}${wilds}`;
}

function group(m: Meld, seat: Seat): CardGroup {
  const big = isCanasta(m);
  const w = wildsIn(m);
  const what = `${big ? 'Canasta' : 'Set'} of ${plural(rankIn(m)!)}, ${many(m.length, 'card')}${
    w ? ` with ${many(w, 'wild card')}` : ''
  }`;
  return {
    // A natural card stays on top, so the set's rank is plain.
    cards: [...m.filter(isWild), ...m.filter((c) => !isWild(c))],
    tag: big ? `★ ${m.length}` : `${m.length}/${CANASTA}`,
    seat: big ? seat : undefined,
    label: what,
  };
}

function Recap({ tally, out }: { tally: Tally[]; out: Seat | null }) {
  const table = useTable();
  const both = (f: (t: Tally) => ReactNode) => tally.map(f);
  return (
    <div className="qc-recap">
      <Heading>{out === null ? 'The deck ran out' : `${table.name(out)} went out`}</Heading>
      <Scorecard
        className="qc-scores"
        columns={[0, 1].map((s) => (
          <SeatTag key={s} seat={s}>
            {table.name(s)}
          </SeatTag>
        ))}
        rows={[
          { label: 'Cards laid down', value: both((t) => t.cards) },
          { label: 'Canastas', value: both((t) => t.canastas) },
          ...(out === null ? [] : [{ label: 'Going out', value: both((t) => t.out) }]),
          { label: 'Left in hand', value: both((t) => (t.left ? `−${t.left}` : 0)) },
          { label: 'Total', value: both((t) => t.total), total: true },
        ]}
      />
    </div>
  );
}

export default function View({ state, me, result, move, seq }: ViewProps<typeof game>) {
  const { cards, plays, phase } = state;
  const table = useTable();
  const [error, setError] = useDraft('');
  const [pick, setPick] = useDraft<Pick>(NONE);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));

  // Only the other player's moves are paced, so one's own follow each other freely.
  const others = plays.filter((p) => p.seat !== me);
  const pace = usePace(others, 0, 550);
  const busy = pace.busy;
  const upTo = pace.shown < others.length ? plays.indexOf(others[pace.shown]) : plays.length;
  const { pile, stock, counts, melds } = rewind(state, upTo);
  const seen = plays.slice(0, upTo);
  const last: Play | undefined = seen[seen.length - 1];
  const over = phase === 'over' && !busy;
  const active = table.active && !busy && phase !== 'over';
  const drawing = active && phase === 'draw';
  const playing = active && phase === 'play';
  useKeepFocus(active && `${seq}`);

  const low = me ?? table.bottom;
  const high = 1 - low;
  const mine = state.melds[low];
  const top: PlayingCard | undefined = pile[pile.length - 1];

  const taking = drawing ? tryTake(cards, mine, pile) : '';
  const canTake = drawing && typeof taking !== 'string';

  const quick = useMemo(() => {
    if (!playing) return { out: false, lays: [] as Lay[] };
    return {
      out: !!wayOut(cards, mine),
      lays: laysFor(mine, plainLay(cards, mine).melds),
    };
  }, [playing, cards, mine]);
  const quickCount = quick.lays.reduce((n, l) => n + l.cards.length, 0);

  const held = playing ? chosen(cards, pick) : [];
  const toss = playing ? tossed(pick) : null;
  const list = playing ? offers(cards, mine, pick) : [];
  const targets = playing ? mine.map((m) => onto(cards, mine, pick, m)) : [];
  const lone = playing && !pick.card && pick.wilds.length ? targets.filter(Boolean) : [];

  const draw = () => send(() => move('draw'));
  const take = () => {
    if (canTake) send(() => move('take'));
    else if (drawing && typeof taking === 'string') setError(`${taking}.`);
  };
  const put = (lays: Lay[]) => send(() => move('lay', lays));
  const drop = () => toss && send(() => move('discard', toss));
  const leave = () => send(() => move('out'));

  const tap = (c: PlayingCard) => {
    setError('');
    // A second tap throws away a card that has nothing else to do.
    if (pick.card === c && !list.length) {
      drop();
      return;
    }
    setPick(press(cards, mine, pick, c));
  };
  const tapSet = (i: number) => {
    const l = targets[i];
    if (l) put([l]);
    else setError(whyNot(cards, mine, pick, mine[i]));
  };

  useKeys((k, e) => {
    if (e.repeat) return;
    const key = k.toLowerCase();
    if (drawing && key === 'd') draw();
    else if (canTake && key === 't') take();
    else if (playing && key === 'l' && (list[0] || (!held.length && quickCount)))
      put(list[0] ? [list[0].lay] : quick.lays);
    else if (playing && key === 'd' && toss) drop();
    else if (held.length && key === 'escape') setPick(NONE);
    else return;
    return true;
  });

  // Cards that arrived this turn.
  let from = seen.length - 1;
  while (from >= 0 && seen[from].kind === 'lay') from--;
  const opened: Play | undefined = seen[from];
  const fresh: PlayingCard[] =
    opened && opened.seat === me && playing
      ? opened.kind === 'take'
        ? opened.cards
        : state.drew
          ? [state.drew]
          : []
      : [];

  // What the other player did on their latest turn.
  const theirs = (seat: Seat) => {
    const turn: Play[] = [];
    for (let i = seen.length - 1; i >= 0 && seen[i].seat === seat; i--) turn.unshift(seen[i]);
    return turn;
  };
  const recent = last && last.seat !== me ? theirs(last.seat) : [];
  const laidNow = recent.flatMap((p) =>
    p.kind === 'lay' ? p.cards : p.kind === 'take' ? p.laid : [],
  );
  const tell = (turn: Play[]): ReactNode => {
    if (!turn.length) return null;
    const who = table.name(turn[0].seat);
    const took = turn.find((p) => p.kind === 'take');
    const laid = turn.reduce((n, p) => n + (p.kind === 'lay' ? p.cards.length : 0), 0);
    const end = turn[turn.length - 1];
    const bits: ReactNode[] = [];
    if (took?.kind === 'take') bits.push(`took the pile of ${took.cards.length}`);
    if (laid) bits.push(`laid down ${laid}`);
    if (end.kind === 'discard')
      bits.push(
        <span key="d">
          discarded <CardChip card={end.card} />
        </span>,
      );
    if (!bits.length) return `${who} drew a card.`;
    return (
      <>
        {who}{' '}
        {bits.map((b, i) => (
          <span key={i}>
            {i === 0 ? '' : i === bits.length - 1 ? ' and ' : ', '}
            {b}
          </span>
        ))}
        .
      </>
    );
  };
  const news = tell(recent);

  const why = (): string => {
    if (!pick.card) {
      if (lone.length) return 'Tap one of your sets to add the wild card.';
      return 'Choose a pair to go with this wild card.';
    }
    const r = rankIn([pick.card])!;
    if (list.some((o) => o.canasta)) return `That makes a canasta of ${plural(r)} for +${BONUS}.`;
    if (list.length)
      return list[0].grows
        ? `Add to your ${plural(r)}, or discard.`
        : `Lay down your ${plural(r)}, or discard one.`;
    const group = held.filter((c) => !isWild(c));
    if (group.length >= 3 || find(mine, r)) {
      const a = tryLay(cards, mine, [{ cards: group }]);
      if (typeof a === 'string') return `${a}.`;
    }
    return `Tap again to discard the ${rankLabel(pick.card)}.`;
  };

  let hint: ReactNode;
  if (error) hint = error;
  else if (busy) hint = news ?? `${table.name(pace.next ?? last?.seat ?? 0)} is playing…`;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (over) {
    const [a, b] = state.tally!.map((t) => t.total);
    hint =
      a === b
        ? 'The scores are tied.'
        : `${table.say(a > b ? 0 : 1, 'win', 'wins')} by ${many(Math.abs(a - b), 'point')}.`;
  } else if (!active) hint = news && last!.kind !== 'discard' ? news : table.waiting;
  else if (drawing) {
    const ask = canTake ? `Draw, or take the pile with your ${plural(top![0])}.` : 'Draw a card.';
    hint = news ? (
      <>
        {news} {ask}
      </>
    ) : (
      `${table.turnOf(me!)} ${ask}`
    );
  } else if (held.length) hint = why();
  else if (quick.out) hint = 'You can go out now!';
  else if (stock === 0) hint = 'Last turn. Lay down what you can, then discard.';
  else if (quickCount) hint = 'Lay down your matching cards, then discard.';
  else if (cards.some(isWild)) hint = 'Discard a card, or build a set with a wild 2.';
  else hint = 'Choose a card to discard.';

  const side = (seat: Seat) => {
    const own = seat === me && playing;
    const groups = melds[seat].map((m, i): CardGroup => {
      const g = group(m, seat);
      if (own) {
        const ok = !!targets[i];
        return {
          ...g,
          mark: ok,
          dim: held.length > 0 && !ok,
          label: ok ? `${g.label}, add ${many(targets[i]!.cards.length, 'card')}` : g.label,
        };
      }
      return { ...g, mark: m.some((c) => laidNow.includes(c)) };
    });
    const left = over ? sorted(state.shown[seat] ?? []) : [];
    for (let i = 0; i < left.length; i += 6) {
      const part = left.slice(i, i + 6);
      groups.push({
        cards: part,
        tag: `−${part.length}`,
        dim: true,
        label: `Left in hand: ${part.map(cardName).join(', ')}`,
      });
    }
    const width = groups.reduce((n, g) => n + 1 + (g.cards.length - 1) * 0.36, 0);
    return (
      <div className="qc-side">
        <CardField
          groups={groups}
          size={width > 18 ? 36 : width > 12 ? 42 : 52}
          onPick={own ? tapSet : undefined}
          label={`${table.whose(seat)} sets`}
          empty={over ? 'No sets' : seat === me ? 'Your sets go here' : 'Their sets go here'}
        />
      </div>
    );
  };

  const scores = [0, 1].map((s) => (over ? state.tally![s].total : points(melds[s])));
  const notes = [0, 1].map((s) => {
    if (over) return state.out === s ? 'Went out' : ' ';
    return many(counts[s], 'card');
  });

  // The newest cards of the pile fan out, tighter as it grows.
  const fan = pile.slice(-7);
  const order = sorted(cards);

  return (
    <Board accent="stone" width={640} className="canasta">
      <Seats
        compact
        scores={scores}
        notes={notes}
        turn={busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label="Scores"
      />
      <CardTable className="qc-table">
        {side(high)}
        {over ? (
          <Recap tally={state.tally!} out={state.out} />
        ) : (
          <Piles label="Piles" className="qc-piles">
            <Pile
              className="qc-deck"
              count={stock}
              label="Deck"
              note={
                drawing ? (
                  <span className="qc-go" data-soft={canTake || undefined}>
                    Draw · {stock}
                  </span>
                ) : (
                  `${stock} left`
                )
              }
              onPick={draw}
              disabled={!drawing}
              movable={false}
            />
            <Pile
              className="qc-pile"
              cards={fan}
              spread="right"
              label={`Discard pile, ${many(pile.length, 'card')}`}
              note={
                canTake ? (
                  <span className="qc-go">
                    Take {pile.length === 1 ? 'card' : `all ${pile.length}`}
                  </span>
                ) : toss ? (
                  <span className="qc-go" data-soft>
                    Discard here
                  </span>
                ) : pile.length ? (
                  `Pile of ${pile.length}`
                ) : (
                  'Empty pile'
                )
              }
              onPick={toss ? drop : take}
              disabled={!(drawing || toss)}
              movable={false}
            />
          </Piles>
        )}
        {side(low)}
      </CardTable>

      <Status error={!!error} turn={active && me} done={!!result && !busy}>
        {hint}
      </Status>

      {me !== null && !over && (
        <>
          <Hand
            cards={order}
            deal={0}
            group={(c) => (isWild(c) || cards.some((x) => x !== c && x[0] === c[0]) ? c[0] : '')}
            onPlay={playing ? tap : undefined}
            selected={playing ? (c) => held.includes(c) : undefined}
            mark={(c) =>
              canTake && c[0] === top![0]
                ? 'matches the pile'
                : fresh.includes(c)
                  ? 'new'
                  : undefined
            }
            empty="No cards left"
          />
          {!result && (
            <Row className="qc-acts">
              {drawing && (
                <>
                  <Button primary={!canTake} onClick={draw}>
                    Draw
                  </Button>
                  {canTake && (
                    <Button primary onClick={take}>
                      {pile.length === 1 ? 'Take card' : `Take ${pile.length} cards`}
                    </Button>
                  )}
                </>
              )}
              {playing &&
                !held.length &&
                (quick.out ? (
                  <Button primary onClick={leave}>
                    Go out +{OUT}
                  </Button>
                ) : quickCount > 0 ? (
                  <Button primary onClick={() => put(quick.lays)}>
                    Lay down {many(quickCount, 'card')}
                  </Button>
                ) : null)}
              {playing && held.length > 0 && (
                <>
                  {list.map((o, i) => (
                    <Button key={i} primary={i === 0} onClick={() => put([o.lay])}>
                      {offerLabel(o)}
                    </Button>
                  ))}
                  {lone.length === 1 && (
                    <Button primary onClick={() => put([lone[0]!])}>
                      Add to {plural(lone[0]!.onto!)}
                    </Button>
                  )}
                  {toss && (
                    <Button primary={!list.length && !lone.length} onClick={drop}>
                      {cards.length === 1 ? `Go out +${OUT}` : `Discard ${rankLabel(toss)}`}
                    </Button>
                  )}
                </>
              )}
            </Row>
          )}
        </>
      )}

      {!over && (
        <Reference title="Scoring">
          <Scorecard rows={GUIDE} />
        </Reference>
      )}
    </Board>
  );
}
