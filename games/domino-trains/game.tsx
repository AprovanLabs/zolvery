import { useState } from 'react';
import {
  AutoSwitch,
  type Beat,
  Board,
  Button,
  CardTable,
  Controls,
  countOf,
  DOMINO_FACES,
  type Domino,
  defineGame,
  Hand,
  Heading,
  isDouble,
  Seats,
  SeatTag,
  type SoundCue,
  Spread,
  Status,
  TableBar,
  useAuto,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useReveal,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  canPlay,
  DEALT,
  type Event,
  endOf,
  knock,
  LENGTHS,
  lay,
  mayUse,
  next,
  outcome,
  type Play,
  plays,
  pull,
  replay,
  type View as Seen,
  see,
  start,
  usable,
} from './rules';
import { type Lane, Yard } from './yard';
import './style.css';

export const game = defineGame({
  name: 'Domino Trains',
  description: 'Build your own line of dominoes from a shared hub and empty your hand first.',
  seats: [2, 6],
  settings: {
    rounds: {
      type: 'choice',
      label: 'Rounds',
      options: [
        { value: '3', label: '3 rounds' },
        { value: '1', label: '1 round' },
      ],
      default: '3',
    },
  },
  setup: ({ seats, settings, random }) =>
    start(seats, LENGTHS[String(settings.rounds)] ?? 3, random),
  turn: acting,
  moves: {
    lay(s, play: Play, { seat }) {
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
    if (canPlay(v, seat, v.tiles)) return ['lay', choose(v, seat, strength, random)];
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

type Names = ReturnType<typeof useTable>;

const list = (ns: number[]) =>
  ns.length < 2 ? String(ns[0]) : `${ns.slice(0, -1).join(', ')} or ${ns[ns.length - 1]}`;

/** News worth words about one move. */
function tell(e: Event, table: Names, seats: number) {
  const mine = table.name(e.seat) === 'You';
  const own = mine ? 'your' : 'their';
  if (e.kind !== 'lay') {
    const did = `${table.name(e.seat)} ${e.kind === 'draw' ? 'drew' : 'passed'}`;
    if (e.again) return `${did} a domino that fits.`;
    return e.gate ? `${did} and opened ${own} train.` : `${did}.`;
  }
  if (e.again) return `${table.name(e.seat)} played a double and ${mine ? 'go' : 'goes'} again.`;
  if (e.gate) return `${table.name(e.seat)} closed ${own} train.`;
  if (e.train !== e.seat && e.train !== seats)
    return `${table.name(e.seat)} played on ${table.their(e.train!)} train.`;
  return '';
}

export default function View({ state: s, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const n = s.left.length;
  const [picked, setPicked] = useDraft<Domino | null | 'none'>(null);
  const [error, setError] = useDraft('');
  const [held, setHeld] = useState<Domino | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));

  const beat = useBeat<Seen>(s, (was, now) => {
    if (now.round !== was.round) return null;
    return now.events
      .slice(was.events.length)
      .slice(-2)
      .map((e): Beat | null => {
        const text = tell(e, table, n);
        if (!text || (e.kind !== 'lay' && !e.gate)) return null;
        if (e.seat === me && e.kind === 'lay') return null;
        return {
          by: e.seat,
          at: e.train !== undefined && e.train !== e.seat && e.train < n ? e.train : undefined,
          text,
          mark: e.gate === 'opened' ? 'Stuck' : e.again ? 'Again' : undefined,
          sound: false,
          hold: false,
        };
      });
  });
  const pace = usePace(s.events, s.round, 500, true);
  const settled = useReveal(s.over ? 1 : 0, `${s.round}.${s.over ? 1 : 0}`, 1300, 0);
  const holding = !!s.over && (!settled || pace.busy);
  const over = s.over && !holding ? s.over : null;

  const events = s.events.slice(0, pace.shown);
  const later = s.events.slice(pace.shown);
  const trains = later.length ? replay(s.events, pace.shown, s.hub, n) : s.trains;
  const board = { hub: s.hub, trains };
  const left = s.left.slice();
  let yard = s.yard;
  for (const e of later) {
    if (e.kind === 'lay') left[e.seat]++;
    if (e.kind === 'draw') {
      left[e.seat]--;
      yard++;
    }
  }
  const scores = s.over && !over ? s.scores.map((x, i) => x - s.over!.added[i]) : s.scores;
  const latest: Event | undefined = events[events.length - 1];
  let laid: Event | undefined;
  for (const e of events) if (e.kind === 'lay') laid = e;

  useSound(`${s.round}.${events.length}`, (was) => {
    const [r, k] = was.split('.').map(Number);
    if (r !== s.round || events.length <= k || !latest) return null;
    const cues: SoundCue[] = [];
    if (latest.kind === 'lay') cues.push({ sound: 'place', material: 'stone' });
    else if (latest.kind === 'draw') cues.push({ sound: 'flip', material: 'stone' });
    else cues.push({ sound: 'knock' });
    if (latest.gate === 'opened') cues.push({ sound: 'open', delay: 220, force: 0.6 });
    if (latest.gate === 'closed') cues.push({ sound: 'click', delay: 220 });
    if (latest.kind === 'lay' && latest.again) cues.push({ sound: 'toot', delay: 260, force: 0.5 });
    return cues;
  });

  const live = table.active && !s.over && !pace.busy;
  const all = live ? plays(s, me!, s.tiles) : [];
  const stuck = live && !all.length;
  const step = () => send(() => move(s.yard ? 'draw' : 'pass'));
  useAuto(stuck && step, { auto: true, wait: 900 });
  useKeepFocus(live && seq);

  const fits = [...new Set(all.map((p) => p.tile))];
  const only = fits.length === 1 ? fits[0] : null;
  const tile = !live || picked === 'none' ? null : (picked ?? only);
  const aimed = live ? (held ?? tile) : null;
  const ways = all.filter((p) => p.tile === aimed);
  const go = (p: Play) => send(() => move('lay', { tile: p.tile, train: p.train }));
  const quick = ways.length === 1 ? ways[0] : ways.find((p) => p.train === me);

  const press = (d: Domino) => {
    setError('');
    if (d !== tile) return setPicked(d);
    if (ways.length === 1) go(ways[0]);
    else setPicked('none');
  };

  // The shared train leads and this player's train sits nearest the hand.
  const order = [n, ...Array.from({ length: n }, (_, k) => (table.bottom + 1 + k) % n)];
  useKeys((k) => {
    if (!tile) return;
    if (k === 'Escape') {
      setPicked('none');
      return true;
    }
    const at = k.length === 1 ? order[Number(k) - 1] : undefined;
    const way = ways.find((p) => p.train === at);
    if (way) {
      go(way);
      return true;
    }
  });

  const nameOf = (i: number) => (i === n ? 'the shared train' : `${table.their(i)} train`);
  const lanes: Lane[] = order.map((i) => {
    const end = endOf(board, i);
    const t = trains[i];
    const target = ways.some((p) => p.train === i);
    const title = i === n ? 'Shared train' : `${table.whose(i)} train`;
    const state = i === n ? '' : t.open ? ', open to all' : i === me ? '' : ', closed';
    return {
      train: i,
      word: i === n ? 'Shared' : i === me ? 'Yours' : undefined,
      usable: me === null || mayUse(board, me, i),
      target,
      label: target
        ? `Play on ${nameOf(i)}, matching ${end}`
        : `${title}, needs ${end}, ${countOf(t.tiles.length, 'domino', 'dominoes')}${state}`,
    };
  });

  const needs =
    me === null ? [] : [...new Set(usable(s, me).map((i) => endOf(s, i)))].sort((a, b) => a - b);

  let from = events.length;
  while (from > 0 && !(events[from - 1].seat === me && events[from - 1].kind === 'lay')) from--;
  const recent = events
    .slice(from)
    .filter((e) => !e.again && (e.kind === 'lay' || e.gate))
    .map((e) => tell(e, table, n))
    .filter(Boolean)
    .pop();

  const single = s.rounds === 1;
  let status: string;
  if (over) {
    if (result) status = result.winners.length ? 'Fewest pips wins.' : 'A tie for fewest pips.';
    else if (table.active) status = `The next hub is double ${s.hub - 1}.`;
    else status = table.waiting;
  } else if (holding) status = 'The round is over.';
  else if (result) status = 'The match ended early.';
  else if (pace.busy) status = (latest && tell(latest, table, n)) || table.waiting;
  else if (!live) status = table.waiting;
  else if (stuck)
    status = s.yard ? 'Nothing fits. Draw one domino.' : 'Nothing fits and none are left to draw.';
  else if (tile && (picked || ways.length > 1)) {
    const extra = isDouble(tile) && s.tiles.length > 1 ? ' A double goes again.' : '';
    status = `${ways.length > 1 ? 'Pick a train.' : `Play it on ${nameOf(ways[0].train)}.`}${extra}`;
  } else if (latest?.seat === me && latest.again)
    status = latest.kind === 'draw' ? 'You drew a match. Play it.' : 'A double! Go again.';
  else if (!events.length) status = `You start. Match ${s.hub}.`;
  else status = recent ?? `Your turn. Match ${needs.length > 3 ? 'an open end' : list(needs)}.`;

  const lit = pace.busy
    ? [pace.next ?? latest?.seat ?? s.turn]
    : holding && latest
      ? [latest.seat]
      : over && !result
        ? over.out === null
          ? []
          : [over.out]
        : undefined;

  const ranking = over ? order.slice(1).sort((a, b) => over.added[a] - over.added[b]) : [];

  return (
    <Board accent="stone" material="stone" width={560} className="dt">
      <Seats
        scores={single && !over ? left : scores}
        notes={
          single
            ? left.map(() => (over ? 'pips' : 'left'))
            : left.map((k, i) => (over ? `+${over.added[i]}` : `${k} left`))
        }
        turn={lit}
        beat={beat}
      />
      <TableBar>
        <span>{single ? 'One round' : `Round ${s.round + 1} of ${s.rounds}`}</span>
        {!(over && result) && <span>Fewest pips wins</span>}
        <span>{yard ? `${yard} to draw` : 'None to draw'}</span>
      </TableBar>
      <CardTable className="dt-table" label={over ? 'Dominoes left' : 'Trains'}>
        <Yard
          hub={s.hub}
          trains={trains}
          lanes={lanes}
          last={laid?.tile}
          round={s.round}
          onPick={(train) => aimed && go({ tile: aimed, train })}
        />
        {over && (
          <div className="dt-over z-appear">
            <Heading>
              {over.out === null ? 'Nobody can move' : `${table.name(over.out)} went out`}
            </Heading>
            <ul className="dt-hands" aria-label="Dominoes left">
              {ranking.map((i) => (
                <li key={i}>
                  <SeatTag seat={i} />
                  {over.hands[i].length ? (
                    <Spread
                      cards={over.hands[i]}
                      faces={DOMINO_FACES}
                      size={n > 3 ? 20 : 28}
                      label={`${table.whose(i)} dominoes`}
                    />
                  ) : (
                    <span className="dt-none">All played</span>
                  )}
                  <b role="img" aria-label={countOf(over.added[i], 'pip')}>
                    +{over.added[i]}
                  </b>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardTable>
      <Status
        className="dt-status"
        error={!!error && live}
        turn={live && me}
        beat={picked || over || (live && stuck) ? undefined : beat}
      >
        {(live && error) || status}
      </Status>
      {me !== null && !over && (
        <Hand
          cards={s.tiles}
          faces={DOMINO_FACES}
          layout="rack"
          size={n > 4 ? 36 : 40}
          holds={DEALT[n]}
          label="Your dominoes"
          deal={s.round}
          onPlay={live ? press : undefined}
          playable={live ? (d) => fits.includes(d) : undefined}
          selected={(d) => d === tile}
          mark={(d) => (d === s.drawn ? 'just drawn' : undefined)}
          onRefuse={() => setError(`Match ${list(needs)}.`)}
          drop={{
            accepts: (d, t) => all.some((p) => p.tile === d && p.train === Number(t)),
            onDrag: setHeld,
            onDrop: (d, t) => go({ tile: d, train: Number(t) }),
          }}
        />
      )}
      <Controls height={48} toolbar={false} className="dt-acts">
        {over && table.active && (
          <Button primary onClick={() => send(() => move('next'))}>
            Next round
          </Button>
        )}
        {stuck && (
          <Button primary onClick={step}>
            {s.yard ? 'Draw' : 'Pass'}
          </Button>
        )}
        {quick && !held && (
          <Button primary onClick={() => go(quick)}>
            {ways.length === 1 ? 'Play' : 'On your train'}
          </Button>
        )}
        {!over && <AutoSwitch label="Auto-draw" auto />}
      </Controls>
    </Board>
  );
}
