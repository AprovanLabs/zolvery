import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  Meter,
  Row,
  Seats,
  Status,
  TableBar,
  type Trail,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Banner, Block, Hill, Woods } from './art';
import { choose } from './bot';
import {
  type Clash,
  EACH,
  FLAGS,
  forecast,
  g,
  HILL,
  HOLD,
  holders,
  isCommander,
  isLate,
  look,
  type Order,
  onFlag,
  order,
  outcome,
  REACH,
  ROUNDS,
  route,
  type View as Seen,
  SIZE,
  sees,
  sideOf,
  start,
  startOf,
  steps,
  tally,
  WOODS,
  waiting,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Late Orders',
  description: 'Hold two flags with secret orders that reach far-off companies a round late.',
  seats: 2,
  serverHosted: true,
  setup: ({ random }) => start(random),
  turn: waiting,
  moves: {
    order(s, o: Order, { seat }) {
      order(s, seat, o);
    },
  },
  view: look,
  end: outcome,
  bot: (v, { strength, random }) => ['order', choose(v, strength, random)],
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

/** Seconds each round of the review stays on screen. */
const BEAT = 1.1;

const kind = (p: number) => (isCommander(p) ? 'commander' : 'company');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The routes of this side's pieces once `o` is given. */
function ahead(v: Seen, o: Order | null) {
  const { routes, rounds, stuck } = forecast(v, o);
  return (p: number) => ({
    cells:
      stuck[p] >= 0 ? [...routes[p], ...route(routes[p].at(-1)!, stuck[p]).slice(1)] : routes[p],
    late: isLate(v.at, p),
    rounds: rounds[p],
    stuck: stuck[p] >= 0,
  });
}

export default function View({ state: v, move, result, turn }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [pick, setPick] = useDraft(-1, v.round);
  const [hover, setHover] = useDraft<number | null>(null, v.round);
  const me = v.me;
  const active = table.active && me >= 0;
  const chosen = active ? pick : -1;
  const give = (o: Order) => send(() => move('order', o));
  const commit = (to: number) => give({ piece: chosen % EACH, to });
  const { held: pending, press: aim, confirm, clear } = useConfirm<number>(commit, v.round);
  const select = (p: number) => {
    clear();
    setHover(null);
    setPick(p);
  };
  useKeepFocus(active && `${v.round}:${chosen}`);

  // The review plays by itself when the match ends in front of the player.
  const frames = v.frames;
  const last = frames ? frames.length - 1 : 0;
  const [runs, setRuns] = useState(frames ? 0 : -1);
  const [still, setStill] = useState<number | null>(null);
  const [from, setFrom] = useState(0);
  const count = runs < 0 ? (frames ? 1 : 0) : runs;
  const show = useReplay<{ seat: number; from: number }, { time: number }>(
    { count, recent: count ? [{ seat: 1 - table.bottom, from }] : [] },
    (run) => ({ time: (last + 1 - run.from) * BEAT }),
    { lead: runs < 0 ? 1.4 : 0, rest: 0 },
  );
  const playing = show.busy && show.t >= 0;
  const frame = !frames
    ? null
    : playing
      ? Math.min(last, from + Math.floor(show.t / BEAT))
      : show.busy && from > 0
        ? from
        : (still ?? last);
  const seek = (n: number) => {
    if (show.busy) show.skip();
    setStill(Math.max(0, Math.min(last, n)));
  };
  const replay = (n: number) => {
    setStill(null);
    setFrom(n);
    setRuns(count + 1);
  };

  const at = frames && frame !== null ? frames[frame].at : v.at;
  const held = frames ? holders(at) : v.held;
  const clashes: Clash[] = frames && frame !== null ? frames[frame].clashes : v.clashes;
  const scores = tally(held);
  const streak = [0, 1].map((s) => {
    if (!frames || frame === null) return v.streak[s];
    let n = 0;
    for (let k = frame; k > 0 && tally(holders(frames[k].at))[s] >= 2; k--) n++;
    return n;
  });

  const mineAt = (i: number) => {
    for (let p = me * EACH; me >= 0 && p < me * EACH + EACH; p++) if (v.at[p] === i) return p;
    return -1;
  };
  const moving = chosen >= 0 && (v.goal[chosen] >= 0 || v.late[chosen] >= 0);

  const press = (i: number) => {
    if (!active) return;
    const p = mineAt(i);
    if (p >= 0) select(p === chosen ? -1 : p);
    else if (chosen >= 0) aim(i);
  };
  useKeys(
    chosen >= 0
      ? (k) => {
          if (k !== 'Escape') return;
          select(-1);
          return true;
        }
      : frame !== null
        ? (k) => {
            if (k === 'ArrowLeft') seek(frame - 1);
            else if (k === 'ArrowRight') seek(frame + 1);
            else return;
            return true;
          }
        : undefined,
  );

  const trail: Trail[] = [];
  const ends = new Set<number>();
  const aimed = chosen >= 0 && hover !== null && mineAt(hover) < 0 ? hover : -1;
  const target = chosen < 0 ? -1 : (pending ?? aimed);
  const plan = target >= 0 ? ahead(v, { piece: chosen % EACH, to: target })(chosen) : null;
  const draw = (cells: number[], late: boolean, strong: boolean) => {
    if (cells.length < 2) return;
    ends.add(cells[cells.length - 1]);
    trail.push({
      cells,
      arrow: true,
      dashed: late,
      width: strong ? 0.12 : 0.09,
      color: strong ? 'var(--z-ink)' : '#6f6f78',
      inset: 0.1,
    });
  };
  if (!frames && me >= 0) {
    const sent = v.order && v.order.piece >= 0 ? me * EACH + v.order.piece : -1;
    const now = ahead(v, v.order);
    for (let p = me * EACH; p < me * EACH + EACH; p++) {
      if (p === chosen && plan) continue;
      const r = now(p);
      draw(r.cells, p === sent && r.late, p === sent || p === chosen);
    }
    if (plan) draw(plan.cells, plan.late, true);
  }

  const fog = !frames && me >= 0;
  const boss = me >= 0 ? v.at[me * EACH] : -1;
  const reachFrom = chosen >= 0 && isCommander(chosen) && target >= 0 ? target : boss;

  // One faded mark per square, the newest.
  const ghosts = new Map<number, number>();
  if (fog)
    for (let p = 0; p < v.at.length; p++) {
      const i = v.seen[p];
      if (v.at[p] >= 0 || i < 0 || v.at.includes(i)) continue;
      const other = ghosts.get(i);
      if (other === undefined || v.when[p] > v.when[other]) ghosts.set(i, p);
    }

  const lower = table.bottom;
  const odds = (c: Clash) => `${c.power[lower]}–${c.power[1 - lower]}`;

  const cell = (i: number): Cell => {
    const p = at.indexOf(i);
    const ghost = ghosts.get(i) ?? -1;
    const ground = v.map[i];
    const flag = FLAGS.indexOf(i);
    const owner = flag >= 0 ? held[flag] : -1;
    const clash = clashes.find((c) => c.at === i);
    const lit = !fog || onFlag(i) || sees(v.map, v.at, me, i);
    const slow = fog && p >= 0 && sideOf(p) === me && isLate(v.at, p);
    const words = [g.name(i)];
    if (flag >= 0) words.push(owner >= 0 ? `flag held by ${table.name(owner)}` : 'flag');
    if (ground === WOODS) words.push('woods');
    if (ground === HILL) words.push('hill');
    if (p >= 0) words.push(`${table.whose(sideOf(p))} ${kind(p)}`);
    if (slow) words.push('orders arrive late');
    if (ghost >= 0)
      words.push(
        `${table.whose(sideOf(ghost))} ${kind(ghost)} last seen here in round ${v.when[ghost]}`,
      );
    if (clash) words.push(`clash ${odds(clash)}`);
    if (ends.has(i)) words.push('destination');
    return {
      label: words.join(', '),
      piece: p >= 0 ? undefined : false,
      selected: p >= 0 && p === chosen,
      disabled: !active || (chosen < 0 && mineAt(i) < 0),
      seat: owner >= 0 ? owner : undefined,
      tone: chosen >= 0 && pending === i ? 'hold' : undefined,
      className: [
        'lo-cell',
        !lit && 'lo-fog',
        ground === WOODS && 'lo-wood',
        ground === HILL && 'lo-high',
        flag >= 0 && 'lo-flag',
        chosen >= 0 && steps(i, reachFrom) <= REACH && 'lo-reach',
        p >= 0 && 'lo-full',
        ends.has(i) && 'lo-end',
      ]
        .filter(Boolean)
        .join(' '),
      content: (
        <>
          {ground === WOODS && <Woods />}
          {ground === HILL && <Hill />}
          {flag >= 0 && <Banner seat={owner} />}
          {ghost >= 0 && <Block id={ghost} seat={sideOf(ghost)} boss={isCommander(ghost)} ghost />}
          {p >= 0 && <Block id={p} seat={sideOf(p)} boss={isCommander(p)} slow={slow} />}
          {clash && <b className="lo-clash">{odds(clash)}</b>}
        </>
      ),
    };
  };

  const tell = (list: Clash[]) => {
    if (!list.length) return '';
    if (list.length > 1) {
      const won = list.filter((c) => c.won === lower).length;
      const lost = list.filter((c) => c.won === 1 - lower).length;
      const tied = list.length - won - lost;
      const parts = [won && `won ${won}`, lost && `lost ${lost}`, tied && `tied ${tied}`];
      return `${table.say(lower, 'had', 'had')} ${list.length} clashes: ${parts.filter(Boolean).join(', ')}.`;
    }
    const c = list[0];
    if (c.won < 0) return `Tied ${odds(c)}, both step back.`;
    return `${table.say(c.won, 'won', 'won')} a clash ${c.power[c.won]}–${c.power[1 - c.won]}.`;
  };

  let hint: string;
  if (frame !== null) {
    hint =
      show.busy && !playing
        ? 'Revealing the whole map…'
        : tell(clashes) || (!frame ? 'Both sides at the start.' : 'No clashes this round.');
  } else if (result) hint = 'The match ended early.';
  else if (me < 0) hint = 'Pieces stay hidden until the end.';
  else if (!active) hint = `Order sent. Waiting for ${table.name(turn[0] ?? 1 - me)}…`;
  else if (chosen >= 0) {
    if (plan) {
      const when = plan.late ? 'Starts next round' : 'Starts now';
      hint = plan.stuck
        ? 'One of your pieces blocks the way.'
        : target === startOf(v, chosen)
          ? 'Stops on that square.'
          : v.round + plan.rounds > ROUNDS
            ? `${when}, too late to arrive by round ${ROUNDS}.`
            : `${when}, arrives in ${plural(plan.rounds, 'round')}.`;
    } else if (isLate(v.at, chosen))
      hint = 'Far from your commander, so this order starts next round.';
    else hint = 'Choose a destination. This order starts now.';
  } else {
    const news = tell(clashes);
    const next = streak[me]
      ? 'Keep two flags this round to win.'
      : streak[1 - me]
        ? `Take a flag this round or ${table.name(1 - me)} wins.`
        : v.round === ROUNDS - 1
          ? 'Most flags after this round wins.'
          : 'Pick a piece to order.';
    if (!v.round) hint = 'Hold two flags for two rounds. Pick a piece to order.';
    else hint = news ? `${news} ${next}` : next;
  }

  const round =
    frame !== null
      ? frame
        ? `Review: round ${frame} of ${last}`
        : 'Review: start'
      : `Round ${Math.min(ROUNDS, v.round + 1)} of ${ROUNDS}`;
  const note =
    frame !== null
      ? 'Both sides shown'
      : chosen >= 0
        ? 'Outlined: in command range'
        : fog
          ? 'Grey squares are out of sight'
          : '';

  return (
    <Board accent="leaf" width={480} className="late-orders">
      <Seats
        scores={scores.map((n, s) => (
          <span key={s} className="lo-score" role="img" aria-label={plural(n, 'flag')}>
            <Banner seat={s} />
            {n}
          </span>
        ))}
        notes={[0, 1].map((s) => (
          <Meter key={s} label="Rounds held" value={Math.min(2, streak[s])} max={2} seat={s} />
        ))}
      />
      <TableBar>
        <span>{round}</span>
        <span>{note}</span>
      </TableBar>
      <Grid
        columns={SIZE}
        look="framed"
        gap={3}
        maxCell={64}
        label="Map"
        flip={table.bottom === 1}
        cell={cell}
        trail={trail}
        onCell={frames ? undefined : press}
        onAim={chosen >= 0 ? setHover : undefined}
      />
      <Status className="lo-hint" turn={active && me}>
        {hint}
      </Status>
      <Row className="lo-actions">
        {frame !== null ? (
          <>
            <Button
              onClick={() => seek(frame - 1)}
              disabled={frame === 0}
              aria-label="Previous round"
            >
              Back
            </Button>
            {show.busy ? (
              <Button onClick={() => seek(frame)}>Pause</Button>
            ) : (
              <Button onClick={() => replay(frame === last ? 0 : frame)}>
                {frame === last ? 'Replay' : 'Play'}
              </Button>
            )}
            <Button
              onClick={() => seek(frame + 1)}
              disabled={frame === last}
              aria-label="Next round"
            >
              Next
            </Button>
          </>
        ) : !active ? null : chosen < 0 ? (
          <Button onClick={() => give(HOLD)}>Keep current orders</Button>
        ) : (
          <>
            {pending !== null ? (
              <Button primary onClick={confirm}>
                Send order
              </Button>
            ) : (
              moving && <Button onClick={() => commit(startOf(v, chosen))}>Stop here</Button>
            )}
            <Button onClick={() => select(-1)}>Cancel</Button>
          </>
        )}
      </Row>
    </Board>
  );
}
