import { useState } from 'react';
import {
  AutoSwitch,
  Badge,
  Board,
  Button,
  CardTable,
  DOMINO_FACES,
  type Domino,
  DominoBoard,
  type DominoEnd,
  type DominoPlay,
  type DominoTarget,
  defineGame,
  Hand,
  Heading,
  layDomino,
  lineEnds,
  linePlays,
  Row,
  Seats,
  SeatTag,
  Spread,
  Status,
  TableBar,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useReveal,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  choices,
  count,
  type Event,
  knock,
  LENGTHS,
  lay,
  next,
  outcome,
  points,
  pull,
  replay,
  see,
  start,
  toFive,
  weight,
  worth,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'All Fives',
  description: 'Match dominoes so the open ends add up to a multiple of five.',
  seats: [2, 4],
  settings: {
    length: {
      type: 'choice',
      label: 'Play to',
      options: [
        { value: '50', label: '50' },
        { value: '100', label: '100' },
        { value: '150', label: '150' },
      ],
      default: '100',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, LENGTHS[String(settings.length)] ?? 100, random),
  turn: acting,
  moves: {
    lay(s, play: DominoPlay, { seat }) {
      lay(s, seat, play);
    },
    draw(s, _, { seat }) {
      pull(s, seat);
    },
    pass(s, _, { seat }) {
      knock(s, seat);
    },
    next(s, _, { seat, random }) {
      next(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.over) return ['next'];
    if (linePlays(v.line, v.tiles).length) return ['lay', choose(v, seat, strength, random)];
    return v.yard ? ['draw'] : ['pass'];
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

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function View({ state, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const pace = usePace(state.events, state.round, 650);
  const [picked, setPicked] = useDraft<Domino | null | 'none'>(null);
  const [error, setError] = useDraft('');

  // The last domino of a round stays on the table for a moment.
  const key = `${state.round}.${state.over ? 1 : 0}`;
  const [opened] = useState(key);
  const settled = useReveal(1, key, 1500, 0);
  const holding = !!state.over && !settled && key !== opened;

  const events = state.events.slice(0, pace.shown);
  const later = state.events.slice(pace.shown);
  const line = later.length ? replay(events, events.length) : state.line;
  const scores = state.scores.slice();
  const left = state.left.slice();
  let yard = state.yard;
  for (const e of later) {
    if (e.kind === 'lay') {
      scores[e.seat] -= e.n;
      left[e.seat]++;
    } else if (e.kind === 'draw') {
      left[e.seat] -= e.n;
      yard += e.n;
    }
  }
  if (later.length && state.over && state.over.winner !== null)
    scores[state.over.winner] -= state.over.bonus;

  const live = table.active && !state.over && !pace.busy;
  const all = live ? choices(line, state.tiles) : [];
  const stuck = live && !all.length;
  const step = () => send(() => move(state.yard ? 'draw' : 'pass'));
  useAuto(stuck && step, { auto: true, wait: 900 });
  useKeepFocus(live && seq);

  const fits = [...new Set(all.map((p) => p.tile))];
  const only = fits.length === 1 ? fits[0] : null;
  const tile = !live || picked === 'none' ? null : (picked ?? only);
  const ways = all.filter((p) => p.tile === tile).map((p) => ({ ...p, n: worth(line, p) }));
  const go = (p: DominoPlay) => send(() => move('lay', { tile: p.tile, end: p.end }));

  const press = (d: Domino) => {
    setError('');
    if (d !== tile) return setPicked(d);
    if (ways.length === 1) go(ways[0]);
    else setPicked('none');
  };
  useKeys((k) => {
    if (k === 'Escape' && tile) {
      setPicked('none');
      return true;
    }
  });

  const news = (e: Event) => {
    if (e.kind === 'draw') return `${table.say(e.seat, 'drew', 'drew')} ${e.n}.`;
    if (e.kind === 'pass') return `${table.say(e.seat, 'passed', 'passed')}.`;
    return e.n ? `${table.say(e.seat, 'scored', 'scored')} ${e.n}.` : '';
  };
  // What happened since this player last laid a domino.
  let from = events.length;
  while (from > 0 && !(events[from - 1].seat === me && events[from - 1].kind === 'lay')) from--;
  const recent = events.slice(from).map(news).filter(Boolean).slice(-2).join(' ');

  let laid: Event | undefined;
  for (const e of events) if (e.kind === 'lay') laid = e;
  const latest = events[events.length - 1];

  if (state.over && !pace.busy && !holding) {
    const { winner, blocked, bonus, hands } = state.over;
    const early = !blocked && winner !== null && hands[winner].length > 0;
    let title: string;
    if (winner === null) title = 'Nobody can move';
    else if (early) title = `${table.say(winner, 'reach', 'reaches')} ${state.target}`;
    else if (blocked) title = `${table.say(winner, 'have', 'has')} the lightest hand`;
    else title = `${table.say(winner, 'went', 'went')} out`;
    const waiting = state.ready.flatMap((r, i) => (r ? [] : [table.name(i)]));
    let said = '';
    if (!early && winner !== null)
      said = bonus
        ? `${table.say(winner, 'score', 'scores')} ${bonus} for the pips left over.`
        : 'Too few pips left over to score.';
    else if (winner === null) said = 'The lightest hands tie, so nobody scores.';
    if (!result && !table.active && me !== null)
      said = `${said} Waiting for ${waiting.join(' and ')}…`.trim();
    return (
      <Board accent="sea" width={520} className="fives">
        <Seats scores={state.scores} turn={result ? undefined : winner === null ? [] : [winner]} />
        <Heading
          kicker={blocked ? `Round ${state.round + 1} is blocked` : `Round ${state.round + 1}`}
        >
          {title}
        </Heading>
        <ul className="f-hands" aria-label="Dominoes left">
          {hands.map((h, i) =>
            h.length ? (
              <li key={i}>
                <Row spread>
                  <SeatTag seat={i}>{table.name(i)}</SeatTag>
                  <span className="f-pips">
                    {plural(weight(h), 'pip')}
                    {!blocked && !early && <small> worth {toFive(weight(h))}</small>}
                  </span>
                </Row>
                <Spread cards={h} faces={DOMINO_FACES} label={`${table.whose(i)} dominoes`} />
              </li>
            ) : null,
          )}
        </ul>
        <Status>{said}</Status>
        {!result && table.active && (
          <Button primary onClick={() => send(() => move('next'))}>
            Next round
          </Button>
        )}
      </Board>
    );
  }

  const ends = lineEnds(line);
  const total = count(line);
  const targets: Partial<Record<DominoEnd, DominoTarget>> = {};
  const where = (end: DominoEnd) => (ends ? `on the ${ends[end === 'left' ? 0 : 1]}` : 'to start');
  for (const w of ways)
    targets[w.end] = {
      note: w.n ? `+${w.n}` : '+',
      strong: w.n > 0,
      label: `Play ${where(w.end)}${w.n ? ` for ${w.n} points` : ''}`,
    };

  let status: string;
  if (holding && !pace.busy) status = (latest && news(latest)) || 'The round is over.';
  else if (pace.busy)
    status = (latest && news(latest)) || `${table.name(pace.next ?? latest.seat)} is playing…`;
  else if (result) status = 'The match ended early.';
  else if (!live) status = `${(latest && news(latest)) || ''} ${table.waiting}`.trim();
  else if (error) status = error;
  else if (stuck)
    status = state.yard
      ? 'Nothing fits. Draw until a domino does.'
      : 'Nothing fits and none are left to draw.';
  else if (ways.length > 1)
    status = `${picked ? '' : `${recent} `}It fits both ends. Pick one.`.trim();
  else if (ways.length === 1 && picked) {
    const w = ways[0];
    status = w.n
      ? `That makes ${w.n}, worth ${w.n} points.`
      : `That makes ${count(layDomino(line, w.tile, w.end))}, which scores nothing.`;
  } else if (!ends) status = 'You start. Pick any domino.';
  else status = `${recent} Your turn.`.trim();

  const lit = pace.busy
    ? [pace.next ?? latest.seat]
    : holding && latest
      ? [latest.seat]
      : undefined;

  return (
    <Board accent="sea" width={580} className="fives">
      <Seats scores={scores} notes={left.map((n) => `${n} left`)} turn={lit} />
      <TableBar>
        <span>First to {state.target}</span>
        <span className="f-count">
          Ends total <Badge tone={points(line) ? 'accent' : undefined}>{ends ? total : '–'}</Badge>
        </span>
        <span>{yard ? `${yard} to draw` : 'None to draw'}</span>
      </TableBar>
      <CardTable className="f-table">
        <DominoBoard
          line={line}
          ends={targets}
          onEnd={(end) => tile && go({ tile, end })}
          last={laid?.tile}
          note={laid?.n && !tile ? `+${laid.n}` : undefined}
          empty="The table is empty"
        />
      </CardTable>
      <Status className="f-status" error={!!error && live} turn={live && me}>
        {status}
      </Status>
      {me !== null && (
        <Hand
          cards={state.tiles}
          faces={DOMINO_FACES}
          layout="rack"
          size={44}
          label="Your dominoes"
          deal={state.round}
          onPlay={live ? press : undefined}
          playable={live ? (d) => fits.includes(d) : undefined}
          selected={(d) => d === tile}
          mark={(d) => (!pace.busy && state.drawn.includes(d) ? 'just drawn' : undefined)}
          onRefuse={() =>
            ends &&
            setError(
              ends[0] === ends[1]
                ? `You need a ${ends[0]}.`
                : `You need a ${ends[0]} or a ${ends[1]}.`,
            )
          }
        />
      )}
      <div className="f-acts">
        {stuck && (
          <Button primary onClick={step}>
            {state.yard ? 'Draw' : 'Pass'}
          </Button>
        )}
        {ways.map((w) => (
          <Button key={w.end} primary={ways.length === 1} onClick={() => go(w)}>
            {ways.length > 1 ? `On the ${ends![w.end === 'left' ? 0 : 1]}` : 'Play'}
            {w.n ? ` for ${w.n}` : ''}
          </Button>
        ))}
        <AutoSwitch label="Auto-draw" auto />
      </div>
    </Board>
  );
}
