import {
  Beside,
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  type PlayingCard,
  Scorecard,
  Seats,
  SeatTag,
  Status,
  Steady,
  SuitMark,
  suitName,
  suitOf,
  TableBar,
  Trick,
  useDraft,
  useKeepFocus,
  useSend,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { chooseCard, chooseStop } from './bot';
import { Chart, cap, pts } from './chart';
import { ahead } from './map';
import {
  acting,
  drive,
  firstLead,
  HAND,
  LENGTHS,
  legal,
  next,
  outcome,
  playCard,
  see,
  start,
  type Taken,
  totals,
  trumpOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Trumpwagon',
  description: 'Win a trick to drive the wagon. The land it stops on sets the next trump.',
  seats: [2, 4],
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'one', label: 'One hand' },
        { value: 'two', label: 'Two hands' },
        { value: 'three', label: 'Three hands' },
      ],
      default: 'two',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, LENGTHS[String(settings.length)] ?? 2, random),
  turn: acting,
  moves: {
    play(s, card: PlayingCard, { seat }) {
      playCard(s, seat, card);
    },
    drive(s, to: number, { seat }) {
      drive(s, seat, to);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.over) return ['next'];
    if (v.driver >= 0) return ['drive', chooseStop(v, seat, strength, random)];
    return ['play', chooseCard(v, seat, strength, random)];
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

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const { hand, cards, trick, done, land, over, driver } = state;
  const table = useTable();
  const send = useSend();
  const last: Taken | undefined = done[done.length - 1];
  const shown = useTrick(trick, last, last ? `${hand}:${done.length}` : null, {
    rules: { trump: trick.length || !last ? trumpOf(state) : last.trump },
  });
  const [aim, setAim] = useDraft<number | null>(null);
  const [refused, setRefused] = useDraft('');

  // The wagon waits where it stood until the finished trick has been shown.
  const busy = shown.busy;
  const early = !!shown.held && state.route.length > done.length;
  const route = early ? state.route.slice(0, -1) : state.route;
  const here = route[route.length - 1];
  const scores = totals(state);
  if (early) scores[last.winner] -= land.points[state.route[state.route.length - 1]];
  const ended = (over || !!result) && !busy;
  const open = ended ? [] : ahead(land.near, route);
  const trump = shown.held?.trump ?? land.suits[here];
  const owners = [-1, ...done.map((t) => t.winner)];

  const live = table.active && !busy;
  const driving = live && !over && driver >= 0;
  const playing = live && !over && driver < 0;
  const options = playing ? legal(cards, trick) : [];
  useKeepFocus(live && `${hand}.${done.length}.${route.length}.${over}`);

  const played = done.length - (shown.held ? 1 : 0);
  const final = played === HAND - 1;
  const boxed = open.length > 0 && !land.near[here].includes(open[0]);
  const news = last ? `${table.say(last.winner, 'won', 'won')} the trick.` : '';
  const arrived =
    last && state.route.length > done.length
      ? `${table.name(last.winner)} took ${pts(land.points[here])}.`
      : '';

  let hint: string;
  if (busy) hint = shown.taken ? news : shown.waiting;
  else if (refused) hint = refused;
  else if (result) hint = result.forfeit !== undefined ? 'The match ended early.' : 'Journey over.';
  else if (over)
    hint = live
      ? `${table.say(firstLead(state, hand + 1), 'lead', 'leads')} next hand.`
      : table.waiting;
  else if (driving) {
    if (aim !== null)
      hint = `Take ${pts(land.points[aim])} and make ${suitName(land.suits[aim])} trump.`;
    else hint = boxed ? 'Boxed in. Drive to a nearby region.' : 'You won! Drive to a new region.';
  } else if (driver >= 0) hint = `${table.name(driver)} is driving…`;
  else if (!playing) hint = table.waiting;
  else if (!trick.length) {
    const lead = final ? 'Last trick. Your lead.' : 'Your lead.';
    hint = done.length ? `${arrived} ${lead}` : 'Your lead. Pick a card.';
  } else {
    const led = suitOf(trick[0].card);
    hint =
      suitOf(options[0]) === led
        ? `Follow ${suitName(led)}.`
        : `No ${suitName(led)}. Play any card.`;
  }

  const aiming = driving && aim !== null;
  const marked = aiming ? land.suits[aim] : trump;

  const side = (
    <>
      <TableBar>
        <span className="tw-trump" data-next={aiming || undefined}>
          <span key={marked} className="tw-trump-mark z-bump">
            <SuitMark suit={marked} />
          </span>
          <span>
            {ended ? 'Last trump' : aiming ? 'Next trump' : 'Trump'}: <b>{cap(suitName(marked))}</b>
          </span>
        </span>
        <span>
          {state.length > 1 && `Hand ${hand + 1}/${state.length} · `}
          Trick {Math.min(HAND, played + 1)}/{HAND}
        </span>
      </TableBar>
      <CardTable steady className="tw-table">
        {ended && state.history.length > 0 && over ? (
          <Scorecard
            className="tw-scores"
            columns={scores.map((_, s) => <SeatTag key={s} seat={s} />)}
            rows={[
              ...state.history.map((h, i) => ({ label: `Hand ${i + 1}`, value: h })),
              ...(state.history.length > 1
                ? [{ label: 'Total', value: state.scores, total: true }]
                : []),
            ]}
          />
        ) : (
          <Trick {...shown.trick} turn={driver >= 0 ? null : shown.trick.turn} />
        )}
      </CardTable>
      <Status
        className="tw-hint"
        error={!!refused && !busy}
        turn={live && me}
        done={!!result && !busy}
      >
        {hint}
      </Status>
      {me !== null && (
        <Steady className="tw-foot">
          {ended ? (
            live && (
              <Button primary onClick={() => send(() => move('next'))}>
                Deal hand {hand + 2}
              </Button>
            )
          ) : (
            <Hand
              cards={cards}
              deal={hand}
              holds={HAND}
              group={suitOf}
              mark={(c) => (suitOf(c) === marked ? 'trump' : undefined)}
              onRefuse={() =>
                trick.length && setRefused(`Follow suit with ${suitName(suitOf(trick[0].card))}.`)
              }
              onPlay={playing ? (c) => send(() => move('play', c)) : undefined}
              playable={playing ? (c) => options.includes(c) : undefined}
            />
          )}
        </Steady>
      )}
    </>
  );

  return (
    <Board accent="leaf" width={1040} className="trumpwagon">
      <Seats scores={scores} turn={shown.lit} compact />
      <Beside side={side} width={440}>
        <Chart
          key={hand}
          land={land}
          route={route}
          owners={owners}
          open={open}
          aim={driving ? aim : null}
          onAim={setAim}
          onDrive={driving ? (i) => send(() => move('drive', i)) : undefined}
          name={table.name}
        />
      </Beside>
    </Board>
  );
}
