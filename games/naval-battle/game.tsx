import { type CSSProperties, useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  type Outcome,
  refuse,
  Seats,
  seatColor,
  type ViewProps,
} from 'zolvery';
import { aim } from './bot';
import './style.css';
import {
  type Berth,
  chart,
  checkFleet,
  clamp,
  FLEET,
  type Fleet,
  HULLS,
  hull,
  isSunk,
  marks,
  nearest,
  randomFleet,
  SIZE,
  SUNK,
  sea,
  sunkIn,
  UNKNOWN,
  type Waters,
  waters,
} from './fleet';

interface Shot {
  by: number;
  at: number;
  hit: boolean;
  sank: number | null;
}

interface State {
  fleets: Fleet[];
  ready: boolean[];
  /** Shots fired into each fleet's waters. */
  shots: number[][];
  turn: number;
  last: Shot | null;
  /** The seat that sank the other fleet. */
  winner: number | null;
}

interface Seen {
  waters: Waters[];
  turn: number;
  last: Shot | null;
}

export const game = defineGame({
  name: 'Naval Battle',
  description: 'Hide your fleet and hunt for theirs, one shot at a time.',
  seats: 2,
  setup: ({ random }): State => ({
    fleets: [randomFleet(random), randomFleet(random)],
    ready: [false, false],
    shots: [[], []],
    turn: 0,
    last: null,
    winner: null,
  }),
  turn: (s) => (s.ready.every(Boolean) ? s.turn : [0, 1].filter((i) => !s.ready[i])),
  moves: {
    deploy(s, fleet: Fleet, { seat }) {
      if (s.ready[seat]) refuse('Your fleet has already sailed');
      const checked = checkFleet(fleet);
      if (typeof checked === 'string') refuse(checked);
      s.fleets[seat] = checked;
      s.ready[seat] = true;
    },
    fire(s, at: number, { seat }) {
      if (!s.ready.every(Boolean)) refuse('Wait until both fleets are placed');
      if (!sea.isCell(at)) refuse('Pick a cell on the grid');
      const into = 1 - seat;
      const shots = s.shots[into];
      if (shots.includes(at)) refuse(`You already fired at ${sea.name(at)}`);
      shots.push(at);
      const fleet = s.fleets[into];
      const map = chart(fleet);
      const ship = map[at];
      const sank = ship >= 0 && isSunk(fleet[ship], ship, shots) ? ship : null;
      s.last = { by: seat, at, hit: ship >= 0, sank };
      if (sank !== null && shots.filter((c) => map[c] >= 0).length === HULLS) s.winner = seat;
      else s.turn = into;
    },
  },
  view: (s, seat): Seen => ({
    waters: s.fleets.map((f, i) =>
      waters(f, s.shots[i], s.ready[i], i === seat || s.winner !== null),
    ),
    turn: s.turn,
    last: s.last,
  }),
  end: (s) => (s.winner === null ? null : { winners: [s.winner] }),
  bot: (v, { seat, strength, random }) =>
    v.waters[seat].ready
      ? ['fire', aim(v.waters[1 - seat], strength, random)]
      : ['deploy', v.waters[seat].ships as Fleet],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

const afloat = (w: Waters) => sunkIn(w).filter((x) => !x).length;

/** The part of a ship's hull drawn in one cell. */
function Hull({
  berth,
  ship,
  at,
  sunk,
}: {
  berth: Berth;
  ship: number;
  at: number;
  sunk?: boolean;
}) {
  const k = hull(berth, FLEET[ship].length).indexOf(at);
  return (
    <span
      className="n-hull"
      data-down={berth.down || undefined}
      data-bow={k === 0 || undefined}
      data-stern={k === FLEET[ship].length - 1 || undefined}
      data-sunk={sunk || undefined}
    />
  );
}

const MARKS = ['', 'miss', 'hit', 'sunk'];

function Sea({
  w,
  seat,
  label,
  size,
  onFire,
}: {
  w: Waters;
  seat: number;
  label: string;
  size: number;
  onFire?: (c: number) => void;
}) {
  const m = marks(w);
  const map = chart(w.ships);
  const latest = w.shots[w.shots.length - 1];
  return (
    <Grid
      columns={SIZE}
      className="n-sea"
      style={{ '--seat': seatColor(seat) } as CSSProperties}
      label={label}
      maxCell={size}
      coords={size > 30}
      onCell={onFire}
      cell={(c): Cell => {
        const ship = map[c];
        const what = [ship >= 0 && FLEET[ship].name, MARKS[m[c]]].filter(Boolean).join(', ');
        return {
          label: `${sea.name(c)}, ${what || 'open water'}`,
          disabled: m[c] !== UNKNOWN,
          className: c === latest ? 'n-latest' : undefined,
          content: (
            <>
              {ship >= 0 && <Hull berth={w.ships[ship]!} ship={ship} at={c} sunk={m[c] === SUNK} />}
              {m[c] !== UNKNOWN && <span className="n-peg" data-peg={MARKS[m[c]]} />}
            </>
          ),
        };
      }}
    />
  );
}

function Roster({ w, label }: { w: Waters; label: string }) {
  const sunk = sunkIn(w);
  return (
    <ul className="n-roster" aria-label={label}>
      {FLEET.map((s, i) => (
        <li key={s.name} data-sunk={sunk[i] || undefined}>
          <span>{s.name}</span>
          <Pips n={s.length} />
          {sunk[i] && <em>sunk</em>}
        </li>
      ))}
    </ul>
  );
}

const Pips = ({ n }: { n: number }) => (
  <i className="n-pips" aria-hidden="true">
    {Array.from({ length: n }, (_, k) => (
      <b key={k} />
    ))}
  </i>
);

const dice = { pick: <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)] };

function Harbor({
  start,
  seat,
  onReady,
}: {
  start: Fleet;
  seat: number;
  onReady: (f: Fleet) => void;
}) {
  const [fleet, setFleet] = useState(start);
  const [held, setHeld] = useState<number | null>(null);
  const [ghost, setGhost] = useState<Fleet | null>(null);
  const shown = ghost ?? fleet;
  const map = chart(shown);

  const put = (i: number, want: Berth): Fleet => {
    const b = nearest(fleet, i, want);
    return b ? fleet.map((o, j) => (j === i ? b : o)) : fleet;
  };
  const turn = (i: number) => {
    const b = fleet[i];
    const next = put(i, { at: b.at, down: !b.down });
    // Turning a ship that has nowhere near to go would throw it across the sea.
    if (sea.distance(next[i].at, clamp({ at: b.at, down: !b.down }, FLEET[i].length).at) <= 2)
      setFleet(next);
  };
  const press = (c: number) => {
    const i = map[c];
    if (i >= 0 && i === held) turn(i);
    else if (i >= 0) setHeld(i);
    else if (held !== null) setFleet(put(held, { at: c, down: fleet[held].down }));
  };
  const drag = (from: number, to: number, done: boolean) => {
    const i = chart(fleet)[from];
    if (i < 0) return;
    const b = fleet[i];
    const r = Math.max(0, Math.min(SIZE - 1, sea.row(b.at) + sea.row(to) - sea.row(from)));
    const c = Math.max(0, Math.min(SIZE - 1, sea.col(b.at) + sea.col(to) - sea.col(from)));
    const next = put(i, { at: sea.at(r, c), down: b.down });
    setHeld(i);
    setGhost(done ? null : next);
    if (done) setFleet(next);
  };

  return (
    <>
      <Grid
        columns={SIZE}
        className="n-sea"
        style={{ '--seat': seatColor(seat) } as CSSProperties}
        label="Your fleet"
        maxCell={40}
        coords
        onCell={press}
        onDrag={drag}
        onKey={(k, c) => {
          const i = held ?? map[c];
          if ((k === 'r' || k === 'R') && i >= 0) {
            setHeld(i);
            turn(i);
            return true;
          }
          if (k === 'Escape') setHeld(null);
        }}
        cell={(c): Cell => {
          const i = map[c];
          return {
            label: `${sea.name(c)}, ${i >= 0 ? FLEET[i].name : 'open water'}`,
            selected: i >= 0 ? i === held : undefined,
            className: i >= 0 && i === held ? 'n-held' : undefined,
            content: i >= 0 && <Hull berth={shown[i]} ship={i} at={c} />,
          };
        }}
      />
      <p className="n-hint" role="status">
        {held === null
          ? 'Choose a ship to move it, or sail as is.'
          : `Choose a new spot for the ${FLEET[held].name}.`}
      </p>
      <div className="n-actions">
        <Button
          onClick={() => {
            setFleet(randomFleet(dice));
            setHeld(null);
          }}
        >
          Shuffle
        </Button>
        <Button
          disabled={held === null}
          onClick={() => held !== null && turn(held)}
          aria-keyshortcuts="R"
        >
          Turn
        </Button>
        <Button primary onClick={() => onReady(fleet)}>
          Ready
        </Button>
      </div>
    </>
  );
}

export default function View({ state, me, seats, result, move, myTurn }: ViewProps<typeof game>) {
  const { waters: all, turn, last } = state;
  const busy = useRef(false);
  const placing = !all.every((w) => w.ready);
  const name = (s: number) => seats[s].name;
  const whose = (s: number) => (name(s) === 'You' ? 'Your' : `${name(s)}'s`);

  const send = async (go: () => Promise<Outcome>, retry = false) => {
    if (busy.current) return;
    busy.current = true;
    const out = await go();
    // Both fleets may be sent at the same moment.
    if (!out.ok && retry) await go();
    busy.current = false;
  };

  const tell = (s: Shot) => {
    const where = sea.name(s.at);
    const who = name(s.by);
    if (s.sank !== null) return `${who} sank the ${FLEET[s.sank].name} at ${where}.`;
    return s.hit ? `${who} hit a ship at ${where}.` : `${who} missed at ${where}.`;
  };

  let hint: string;
  if (result) hint = result.forfeit === undefined && last ? tell(last) : 'The battle is over.';
  else if (placing)
    hint = me === null ? 'Both fleets are being placed…' : `Waiting for ${name(1 - me)}…`;
  else if (myTurn) hint = last ? `${tell(last)} Your shot.` : 'Your shot. Pick a target.';
  else hint = last ? tell(last) : `${name(turn)} is aiming…`;

  const scores = placing
    ? undefined
    : all.map((w, i) => (
        <span key={i} title="Ships afloat">
          {afloat(w)}
          <small className="n-afloat"> left</small>
        </span>
      ));
  const status = (
    <p className="n-hint" role="status">
      {hint}
    </p>
  );

  if (me !== null && placing && !result) {
    return (
      <Board className="naval">
        <Seats />
        {all[me].ready ? (
          <>
            <Sea w={all[me]} seat={me} label="Your fleet" size={40} />
            {status}
          </>
        ) : (
          <Harbor
            start={all[me].ships as Fleet}
            seat={me}
            onReady={(f) => send(() => move('deploy', f), true)}
          />
        )}
      </Board>
    );
  }

  if (me === null || result) {
    const order = me === 1 ? [1, 0] : [0, 1];
    return (
      <Board className="naval">
        <Seats scores={scores} />
        <div className="n-pair">
          {order.map((s) => (
            <section key={s}>
              <h3>{whose(s)} fleet</h3>
              <Sea w={all[s]} seat={s} label={`${whose(s)} fleet`} size={26} />
            </section>
          ))}
        </div>
        {status}
      </Board>
    );
  }

  const them = 1 - me;
  return (
    <Board className="naval n-battle">
      <Seats scores={scores} />
      <Sea
        w={all[them]}
        seat={them}
        label="Enemy waters"
        size={36}
        onFire={(c) => myTurn && send(() => move('fire', c))}
      />
      {status}
      <div className="n-deck">
        <section>
          <h3>Your fleet</h3>
          <Sea w={all[me]} seat={me} label="Your fleet" size={18} />
        </section>
        <section>
          <h3>Enemy ships</h3>
          <Roster w={all[them]} label="Enemy ships" />
        </section>
      </div>
    </Board>
  );
}
