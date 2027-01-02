import { type CSSProperties, useMemo, useState } from 'react';
import {
  Board,
  Choice,
  defineGame,
  type Edge,
  EdgeBoard,
  type EdgeCell,
  edgeNet,
  Private,
  Row,
  Seats,
  SeatTag,
  Status,
  Tile,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { crosses } from './map';
import {
  ahead,
  type Claim,
  claim,
  look,
  outcome,
  over,
  PER_TURN,
  points,
  type Route,
  seatsOf,
  start,
  TOLL,
  TURNS,
  tally,
  travel,
  turnsLeft,
} from './rules';
import { frame, scenery } from './scenery';
import './style.css';

export const game = defineGame({
  name: 'Sealed Routes',
  description: 'Claim roads across a shared map to join your secret pairs of towns.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => s.turn,
  moves: {
    claim(s, c: Claim) {
      claim(s, c);
    },
  },
  view: look,
  end: outcome,
  bot: (v, { strength, random }) => ['claim', choose(v, strength, random)],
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

const SPARE = 3;
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Shown {
  route: Route;
  spare: boolean;
  done: boolean;
  /** Can still be finished in the turns left. */
  open: boolean;
  need: number;
  tolls: number;
  worth: number;
  roads: number[];
}

export default function View({ state: v, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { towns, names, roads, divide } = v;
  const { ground, drawn } = useMemo(() => {
    // Two bare corners widen the board so names at its sides fit.
    const [l, t, r, b] = frame(towns);
    const at = [...towns, [l, t], [r, b]].map(([x, y]) => [x / 100, y / 100] as const);
    return {
      ground: scenery({ towns, names, roads, divide }),
      drawn: edgeNet(
        at,
        roads.map(([p, q]) => [p, q] as const),
      ),
    };
  }, [towns, names, roads, divide]);
  const townName = (i: number) => v.names[i];
  const pair = (a: number, b: number) => `${townName(a)}–${townName(b)}`;
  const crossing = v.divide.kind === 'river' ? 'bridge' : 'pass';
  const me = v.me;
  const n = seatsOf(v);
  const ended = over(v);
  const active = table.active && me >= 0 && !ended;

  const [first, setFirst] = useDraft(-1, undefined, 'first');
  const [focus, setFocus] = useState(-1);
  const [viewer, setViewer] = useState(-1);
  const play = (c: Claim) => {
    if (c.spare) setFocus(-1);
    send(() => move('claim', c));
  };
  const confirm = useConfirm<number>((e) =>
    play({ roads: first >= 0 && v.roads[e][2] === 1 ? [first, e] : [e] }),
  );
  useKeepFocus(active && v.played + 1);

  const held = active ? first : -1;
  const pending = active ? confirm.held : null;

  // Whose routes are on show.
  const seat = ended ? (viewer >= 0 ? viewer : me >= 0 ? me : (result?.winners[0] ?? 0)) : me;
  const left = seat >= 0 ? turnsLeft(v, seat) : 0;
  const final = useMemo(() => (ended ? tally(v, v.routes as Route[][]) : null), [v, ended]);

  const shown = useMemo(() => {
    const hand = seat >= 0 ? v.routes[seat] : null;
    if (!hand) return [];
    const owner = v.owner.slice();
    for (const e of [held, pending ?? -1]) if (e >= 0) owner[e] = me + 1;
    const t = { towns: v.towns, roads: v.roads, owner };
    const list = v.spare ? [...hand, v.spare] : hand;
    return list.map((route, i): Shown => {
      const spare = i >= hand.length;
      const now = travel(t, seat, route);
      if (now.done)
        return {
          route,
          spare,
          done: true,
          open: true,
          need: 0,
          tolls: now.tolls.length,
          worth: now.points,
          roads: now.roads,
        };
      const room = (left - (spare ? 1 : 0)) * PER_TURN;
      const way = ended ? null : ahead(t, seat, route, room);
      return {
        route,
        spare,
        done: false,
        open: !!way && way.need <= room,
        need: way?.need ?? 0,
        tolls: way?.tolls ?? 0,
        worth: way ? route[2] - way.tolls * TOLL : route[2],
        roads: way?.roads ?? [],
      };
    });
  }, [v, seat, me, held, pending, left, ended]);

  const chosen = shown[focus] as Shown | undefined;
  const lit = new Set<number>();
  const ends = new Set<number>();
  const goals = new Set<number>();
  for (const s of shown) {
    if (!s.spare) {
      goals.add(s.route[0]);
      goals.add(s.route[1]);
    }
    if (chosen ? s === chosen : !s.spare && (ended ? s.done : !s.done && s.open))
      for (const e of s.roads) if (chosen || ended || !v.owner[e]) lit.add(e);
  }
  if (chosen) {
    ends.add(chosen.route[0]);
    ends.add(chosen.route[1]);
  }

  const press = (e: number) => {
    if (!active || v.owner[e]) return;
    if (focus === SPARE && v.spare) setFocus(-1);
    if (e === held) {
      confirm.clear();
      setFirst(-1);
    } else if (v.roads[e][2] === 2) {
      setFirst(-1);
      confirm.press(e);
    } else if (held < 0 && v.roads.some((r, k) => k !== e && r[2] === 1 && !v.owner[k])) {
      confirm.clear();
      setFirst(e);
    } else confirm.press(e);
  };
  const pick = (i: number) => {
    if (i === SPARE && v.spare) {
      setFirst(-1);
      confirm.clear();
    }
    setFocus(i === focus ? -1 : i);
  };
  useKeys((k) => {
    if (k === 'Escape' && (held >= 0 || chosen)) {
      if (held >= 0) setFirst(-1);
      else setFocus(-1);
      return true;
    }
    const i = Number(k) - 1;
    if (k.length === 1 && i >= 0 && i < shown.length) {
      pick(i);
      return true;
    }
  });

  const roadName = (e: number) => `${townName(v.roads[e][0])} to ${townName(v.roads[e][1])}`;
  const edge = (e: number): Edge => {
    const by = v.owner[e] - 1;
    const long = v.roads[e][2] === 2;
    const mine = e === held || e === pending;
    const on = lit.has(e);
    const toll = on && by >= 0 && by !== seat && (!!chosen || ended);
    const words = [roadName(e), long ? 'long road' : 'short road'];
    if (crosses(v.divide, v.roads[e][0], v.roads[e][1])) words.push(crossing);
    if (by >= 0) words.push(table.whose(by));
    else if (mine) words.push('chosen');
    else if (on) words.push('on your way');
    if (toll) words.push('toll');
    return {
      seat: by >= 0 ? by : mine ? me : undefined,
      last: !ended && !chosen && !!v.last?.roads.includes(e),
      hint: on && (by < 0 || !!chosen || ended) && !mine,
      dim: (!!chosen || ended) && by >= 0 && !on && lit.size > 0,
      disabled: !active || by >= 0,
      label: words.join(', '),
      className: mine ? 'sr-held' : undefined,
      content: toll ? (
        <span className="sr-toll">−{TOLL}</span>
      ) : long && by < 0 && !ended ? (
        <span className="sr-long">2</span>
      ) : undefined,
    };
  };
  const cell = (i: number): EdgeCell =>
    i >= v.towns.length
      ? {}
      : {
          content: <span className="sr-town">{townName(i)}</span>,
          label: goals.has(i) || ends.has(i) ? `${townName(i)}, end of a route` : townName(i),
          tone: ends.has(i)
            ? 'hold'
            : goals.has(i) && !ended
              ? 'ink'
              : goals.has(i)
                ? 'soft'
                : undefined,
          seat: ended && !chosen && goals.has(i) ? seat : undefined,
        };

  const describe = (s: Shown) => {
    const name = pair(s.route[0], s.route[1]);
    const tolls = s.tolls ? ` after ${plural(s.tolls, 'toll')}` : '';
    if (s.done) return `${name} is joined for ${points(s.worth)}${tolls}.`;
    if (ended) return `${name} was left unfinished and costs ${points(s.route[2])}.`;
    if (!s.open) return `${name} is out of reach and will cost ${points(s.route[2])}.`;
    return `${name} needs ${s.need} more road to earn ${points(s.worth)}${tolls}.`;
  };

  const offering = active && !!chosen?.spare;
  let hint: string;
  if (final) {
    const got = final.earned[seat];
    hint = chosen
      ? describe(chosen)
      : `${table.say(seat, 'joined', 'joined')} ${final.done[seat]} of ${v.routes[seat]!.length} routes${got ? ` and collected ${plural(got, 'toll')}` : ''}.`;
  } else if (result) hint = 'The game ended early.';
  else if (me < 0) hint = 'Routes stay sealed until the end.';
  else if (pending !== null) hint = 'Tap the road again to claim it.';
  else if (held >= 0) hint = 'Pick a second short road.';
  else if (offering)
    hint = `Spend this turn on ${pair(chosen.route[0], chosen.route[1])}? Left unfinished, it costs ${chosen.route[2]}.`;
  else if (chosen) hint = describe(chosen);
  else if (!active)
    hint =
      v.last?.spare && v.last.seat !== me
        ? `${table.say(v.last.seat, 'took', 'took')} on a fourth route.`
        : table.waiting;
  else if (left === 1) hint = 'Last turn. Claim one road marked 2, or two plain ones.';
  else if (left === TURNS)
    hint = 'Join each pair of towns. Claim one road marked 2, or two plain ones.';
  else hint = 'Claim one road marked 2, or two plain ones.';

  const round = Math.min(TURNS, Math.floor(v.played / n) + 1);
  const tiles = (
    <Row columns={shown.length} className="sr-routes">
      {shown.map((s, i) => {
        const [a, b, worth] = s.route;
        const state = s.done
          ? s.spare
            ? `Ready ${signed(s.worth)}`
            : `${signed(s.worth)} done`
          : !s.open
            ? s.spare
              ? 'Too far'
              : `${signed(-worth)} lost`
            : `need ${s.need}`;
        return (
          <Tile
            key={i}
            className={`sr-route${s.done && !s.spare ? ' sr-done' : ''}${!s.open && !s.spare ? ' sr-lost' : ''}`}
            selected={i === focus}
            empty={s.spare}
            seat={s.done && !s.spare && i !== focus ? seat : undefined}
            onClick={() => pick(i)}
            label={`${s.spare ? 'Spare route' : 'Route'} ${townName(a)} to ${townName(b)}, worth ${points(worth)}. ${describe(s)}`}
            caption={
              <>
                <span className="sr-worth">{s.spare ? `Spare ${worth}` : `${worth} pts`}</span>
                <span className="sr-state">{state}</span>
              </>
            }
          >
            <span className="sr-end">{townName(a)}</span>
            <span className="sr-end">{townName(b)}</span>
          </Tile>
        );
      })}
    </Row>
  );

  const action = offering ? (
    <button type="button" className="sr-act" onClick={() => play({ roads: [], spare: true })}>
      Take on spare
    </button>
  ) : pending !== null ? (
    <button type="button" className="sr-act" onClick={confirm.confirm}>
      Claim
    </button>
  ) : held >= 0 ? (
    <button type="button" onClick={() => setFirst(-1)}>
      Cancel
    </button>
  ) : (
    `Turn ${round} of ${TURNS}`
  );

  return (
    <Board
      accent="stone"
      width={480}
      className="sealed-routes"
      style={{ '--sr-ground': ground } as CSSProperties}
    >
      <Seats
        compact
        scores={final?.scores.map((x) => (x < 0 ? `−${-x}` : x))}
        notes={v.took.map((took, s) =>
          final
            ? n > 2
              ? `${final.done[s]}/${took ? 4 : 3} done`
              : `${final.done[s]} of ${took ? 4 : 3} done`
            : plural(took ? 4 : 3, 'route'),
        )}
      />
      <EdgeBoard
        grid={drawn}
        label={`Map with a ${v.divide.kind} and two ${v.divide.kind === 'river' ? 'bridges' : 'passes'}`}
        dots={false}
        maxCell={n > 2 ? 100 : 112}
        aim={me >= 0 ? me : null}
        edge={edge}
        cell={cell}
        onEdge={press}
      />
      {ended ? (
        <section className="sr-reveal" aria-label="Revealed routes">
          <Choice
            label="Whose routes"
            value={seat}
            onChange={(s) => {
              setViewer(s);
              setFocus(-1);
            }}
            options={v.took.map((_, s) => ({
              value: s,
              label: <SeatTag seat={s}>{table.name(s)}</SeatTag>,
            }))}
          />
          {tiles}
        </section>
      ) : me >= 0 ? (
        <Private label="Your secret routes" aside={action}>
          {tiles}
        </Private>
      ) : null}
      <Status className="sr-hint" turn={active && me} done={!!result && !chosen}>
        {hint}
      </Status>
    </Board>
  );
}
