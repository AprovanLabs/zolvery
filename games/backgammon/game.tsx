import { useMemo } from 'react';
import {
  AutoSwitch,
  Board,
  Button,
  type Cell,
  Controls,
  Dice,
  defineGame,
  Grid,
  Seats,
  Token,
  useDraft,
  useKeys,
  useMove,
  usePassed,
  useRoll,
  useSend,
  useTable,
  type ViewProps,
  withDoubles,
  without,
} from 'zolvery';
import { apply, BAR, CHECKERS, type Hop, OFF, pips, routes, see, store } from './board';
import { choose, odds, shouldDouble, shouldTake } from './bot';
import {
  answer,
  create,
  mayDouble,
  offer,
  over,
  playTurn,
  roll,
  type State,
  type Won,
} from './match';
import './style.css';

const KINDS = ['', '', 'Gammon', 'Backgammon'];

export const game = defineGame({
  name: 'Backgammon',
  description: 'Race fifteen checkers home and bear them off first.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Match',
      description: 'Matches to 3 or 5 points last several games and add the doubling cube.',
      default: '1',
      options: [
        { value: '1', label: 'One game' },
        { value: '3', label: 'To 3 points' },
        { value: '5', label: 'To 5 points' },
      ],
    },
  },
  setup: ({ settings, random }) => create(Number(settings.length), random),
  turn: (s) => (s.cube.offered ? 1 - s.turn : s.turn),
  moves: {
    roll(s, _, { random }) {
      roll(s, random);
    },
    play(s, hops: [from: number, die: number][], { random }) {
      playTurn(s, hops, random);
    },
    double(s) {
      offer(s);
    },
    take(s, _, { random }) {
      answer(s, true, random);
    },
    drop(s, _, { random }) {
      answer(s, false, random);
    },
  },
  end: (s) => (over(s) && s.won ? { winners: [s.won.seat] } : null),
  bot: (s, { seat, strength, random }) => {
    const pos = see(s.sides, seat);
    const theirOff = s.sides[1 - seat][OFF];
    const need = s.length - s.score[seat];
    const theirNeed = s.length - s.score[1 - seat];
    if (s.cube.offered)
      return [
        shouldTake(odds(pos, theirOff) - 0.05, s.cube.value, need, theirNeed) ? 'take' : 'drop',
      ];
    if (!s.dice.length)
      return [
        mayDouble(s) && shouldDouble(odds(pos, theirOff), s.cube.value, need, theirNeed)
          ? 'double'
          : 'roll',
      ];
    return [
      'play',
      choose(pos, theirOff, s.dice, strength, random).steps.map(([f, , d]): [number, number] => [
        f,
        d,
      ]),
    ];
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

const COLS = 14;
const NONE: Hop[][] = [];

/** The cell of point `p` in the numbering of the seat at the bottom. */
function cellOf(p: number): number {
  if (p === BAR) return 6;
  if (p === OFF) return COLS + 13;
  if (p <= 6) return COLS + 13 - p;
  if (p <= 12) return COLS + 12 - p;
  if (p <= 18) return p - 13;
  return p - 12;
}

/** Point on the board at a cell, in the bottom seat's numbering, or -1. */
const POINTS = Array.from({ length: COLS * 2 }, (_, i) => {
  for (let p = 1; p <= 24; p++) if (cellOf(p) === i) return p;
  return -1;
});

function Stack({ seat, n }: { seat: number; n: number }) {
  const shown = Math.min(n, 5);
  return (
    <span className="b-stack">
      {Array.from({ length: shown }, (_, i) => (
        <Token
          key={i}
          seat={seat}
          crowned={seat === 1 && !(n > 5 && i === shown - 1)}
          count={n > 5 && i === shown - 1 ? n : undefined}
        />
      ))}
    </span>
  );
}

/** Joins hops of one checker into a single path. */
function pathsOf(hops: Hop[], at: (p: number) => number) {
  const paths: number[][] = [];
  for (const [f, t] of hops) {
    const on = paths.find((p) => p[p.length - 1] === f && f !== OFF);
    if (on) on.push(t);
    else paths.push([f, t]);
  }
  return paths.map((p) => p.map(at));
}

const checkers = (n: number) => `${n} checker${n === 1 ? '' : 's'}`;

function result(won: Won, name: string) {
  const pts = `${won.points} point${won.points === 1 ? '' : 's'}`;
  return `${name} won ${KINDS[won.kind] ? `a ${KINDS[won.kind].toLowerCase()} for ` : ''}${pts}.`;
}

export default function View({ state, move, result: ended }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const thrower = useRoll(state as State, () => send(() => move('roll')), {
    manual: mayDouble(state),
    instant: !!state.first,
  });
  const s = thrower.race;
  const passed = usePassed(s.passed);
  const [draft, setDraft] = useDraft(NONE, undefined, 'turn');
  const mover = s.turn;
  const bottom = table.bottom;
  const playing = table.active && s.dice.length > 0;

  const { pos, rest, open } = useMemo(() => {
    const pos = see(s.sides, mover);
    let rest = s.dice.length ? withDoubles(s.dice) : [];
    for (const hops of draft)
      for (const [f, t, d] of hops) {
        apply(pos, f, t);
        rest = without(rest, d);
      }
    return { pos, rest, open: playing && rest.length ? routes(pos, rest) : [] };
  }, [s, mover, draft, playing]);
  const sides = draft.length ? store(pos, mover, s.sides) : s.sides;

  // Board coordinates: the bottom seat's numbering, with 26 and -1 for the top seat's bar and tray.
  const place = (seat: number, p: number) =>
    seat === bottom ? p : p === BAR ? 26 : p === OFF ? -1 : 25 - p;
  const pointAt = (i: number) =>
    i === 6 ? BAR : i === COLS + 6 ? 26 : i === COLS + 13 ? OFF : i === 13 ? -1 : POINTS[i];

  const moves = open.map((r) => ({ from: place(mover, r.from), to: place(mover, r.to), r }));
  const sel = useMove(moves, (m) => setDraft(draft.concat([m.r.hops])));
  const done = playing && !open.length;
  const commit = () =>
    done &&
    send(() =>
      move(
        'play',
        draft.flat().map(([f, , d]): [number, number] => [f, d]),
      ),
    );
  const undo = () => {
    sel.clear();
    setDraft(draft.slice(0, -1));
  };
  useKeys((key, e) => {
    if (e.repeat) return false;
    const k = key.length === 1 ? key.toLowerCase() : key;
    if (k === 'u' && draft.length) undo();
    else if (k === 'r' && thrower.roll) thrower.roll();
    else if (k === 'Escape') sel.clear();
    else return false;
    return true;
  });

  const touched = new Set<number>();
  if (s.last && !draft.length)
    for (const [f, t] of s.last.hops) {
      touched.add(place(s.last.seat, f));
      touched.add(place(s.last.seat, t));
    }

  const spot = (seat: number, p: number) => {
    const q = place(seat, p);
    return q === 26 ? COLS + 6 : q === -1 ? 13 : cellOf(q);
  };
  const paths = draft.length
    ? pathsOf(draft[draft.length - 1], (p) => spot(mover, p))
    : s.last
      ? pathsOf(s.last.hops, (p) => spot(s.last!.seat, p))
      : [];

  const cell = (i: number): Cell => {
    const p = pointAt(i);
    const pick = sel.cell(p);
    const half = i < COLS ? 'b-top' : 'b-bottom';
    if (p === BAR || p === 26 || p === OFF || p === -1) {
      const seat = p === BAR || p === OFF ? bottom : 1 - bottom;
      const bar = p === BAR || p === 26;
      const n = sides[seat][bar ? BAR : OFF];
      return {
        ...pick,
        piece: seat,
        count: n,
        won: !bar && n === CHECKERS && !!ended?.winners.includes(seat),
        className: `${half} ${bar ? 'b-bar' : 'b-tray'}${bar && !pick.disabled ? ' b-can' : ''}`,
        label: bar
          ? `Bar, ${table.whose(seat)} ${checkers(n)}`
          : `${table.whose(seat)} tray, ${n} borne off${pick.mark ? ', bear off here' : ''}`,
        content: bar ? (
          n > 0 && <Stack seat={seat} n={n} />
        ) : (
          <span className="b-off">
            {Array.from({ length: n }, (_, k) => (
              <i key={k} data-seat={seat} data-piece={seat} />
            ))}
          </span>
        ),
      };
    }
    const holder = sides[bottom][p] > 0 ? bottom : sides[1 - bottom][25 - p] > 0 ? 1 - bottom : -1;
    const n = holder < 0 ? 0 : sides[holder][holder === bottom ? p : 25 - p];
    const hit = pick.mark && holder >= 0 && holder !== mover;
    const num = table.shared && mover !== bottom ? 25 - p : p;
    return {
      ...pick,
      piece: holder,
      count: n,
      mark: hit ? 'ring' : pick.mark,
      className: `${half} b-point${touched.has(p) ? ' b-was' : ''}${!pick.disabled && !pick.mark ? ' b-can' : ''}`,
      label: `Point ${num}, ${n ? `${table.whose(holder)} ${checkers(n)}` : 'empty'}${hit ? ', hit here' : pick.mark ? ', move here' : ''}`,
      content: (
        <>
          <svg
            className="b-spike"
            data-alt={p % 2}
            viewBox="0 0 10 40"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0.6 0H9.4L5 40z" />
          </svg>
          {n > 0 && <Stack seat={holder} n={n} />}
        </>
      ),
    };
  };

  // Which dice the draft has used.
  const shown = s.dice.length ? withDoubles(s.dice) : [];
  const used = rest.slice();
  const spent = shown.map((d) => {
    const k = used.indexOf(d);
    if (k < 0) return true;
    used.splice(k, 1);
    return false;
  });

  const cube = s.cube;
  const canDouble = table.active && mayDouble(s);
  const answering = table.active && cube.offered;

  let hint = '';
  if (!table.waiting) {
    if (s.won && over(s))
      hint = s.length > 1 ? result(s.won, table.name(s.won.seat)) : KINDS[s.won.kind];
  } else if (cube.offered)
    hint = answering
      ? `${table.say(mover, 'double', 'doubles')} to ${cube.value * 2}. Take it?`
      : `${table.say(mover, 'offer', 'offers')} a double to ${cube.value * 2}…`;
  else if (!table.active)
    hint = s.won ? result(s.won, table.name(s.won.seat)) : passed || table.waiting;
  else if (!s.dice.length) {
    const hit = s.last?.hit && s.last.seat !== mover && `${table.name(s.last.seat)} hit a checker.`;
    const lead = passed || (hit ? `${hit} ${table.turnOf(mover)}` : table.turnOf(mover));
    hint = thrower.roll ? `${lead} Roll${canDouble ? ' or double' : ' the dice'}.` : lead;
  } else if (done) hint = 'Ready to end your turn?';
  else if (sel.from !== null) hint = 'Pick where it goes.';
  else if (draft.length) hint = 'Move another checker.';
  else if (pos[BAR] > 0) hint = `${passed ? `${passed} ` : ''}Bring your checker in from the bar.`;
  else if (s.won)
    hint = `${result(s.won, table.name(s.won.seat))} ${table.say(mover, 'start', 'starts')} the next game.`;
  else if (s.first) hint = `${table.say(mover, 'win', 'wins')} the opening roll. Pick a checker.`;
  else if (passed) hint = `${passed} Pick a checker.`;
  else if (s.last?.hit && s.last.seat !== mover)
    hint = `${table.name(s.last.seat)} hit a checker. ${table.turnOf(mover)}`;
  else hint = `${table.turnOf(mover)} Pick a checker.`;

  const scores = [0, 1].map((seat) =>
    s.length > 1 ? (
      s.score[seat]
    ) : (
      <span title="Pips to go" aria-label={`${pips(sides[seat])} pips to go`} role="img">
        {pips(sides[seat])}
      </span>
    ),
  );

  return (
    <Board fill className="backgammon">
      <Seats scores={scores} />
      {s.length > 1 && (
        <div className="b-match">
          <span>First to {s.length}</span>
          <span>
            Pips {pips(sides[0])} – {pips(sides[1])}
          </span>
          <span className="b-cube">
            {s.crawford === 1 ? (
              'No doubling this game'
            ) : (
              <>
                <b>{cube.value}</b>
                {cube.owner === null ? 'Cube' : `${table.whose(cube.owner)} cube`}
              </>
            )}
          </span>
        </div>
      )}
      <Grid
        className="b-board"
        label="Backgammon board"
        columns={COLS}
        rows={2}
        aspect={0.2}
        maxCell={40}
        cell={cell}
        paths={paths}
        onCell={(i) => sel.pick(pointAt(i))}
      />
      <div className="b-foot">
        <Dice race={s} values={shown} spent={spent} />
        <Controls status={hint}>
          {answering ? (
            <>
              <Button onClick={() => send(() => move('drop'))}>Drop</Button>
              <Button primary onClick={() => send(() => move('take'))}>
                Take at {cube.value * 2}
              </Button>
            </>
          ) : thrower.roll ? (
            <>
              {canDouble && (
                <Button onClick={() => send(() => move('double'))}>
                  Double to {cube.value * 2}
                </Button>
              )}
              <Button primary onClick={thrower.roll}>
                Roll
              </Button>
            </>
          ) : (
            <>
              <Button disabled={!draft.length} onClick={undo} aria-keyshortcuts="U">
                Undo
              </Button>
              <Button primary disabled={!done} onClick={commit}>
                {pos[OFF] === CHECKERS ? 'Win the game' : 'End turn'}
              </Button>
            </>
          )}
        </Controls>
        <AutoSwitch auto />
      </div>
    </Board>
  );
}
