import { type CSSProperties, useMemo } from 'react';
import {
  type Beat,
  Board,
  type Cell,
  Dice,
  defineGame,
  Grid,
  type Race,
  raceStart,
  raceTurns,
  refuse,
  rollDice,
  Seats,
  Status,
  seatColor,
  Token,
  type Trail,
  useBeat,
  useDraft,
  usePassed,
  useRoll,
  useRoom,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Ground, Stop, sceneOf } from './art';
import { choose } from './bot';
import type { Fork } from './forks';
import {
  advance,
  arrived,
  type Choice,
  choices,
  holder,
  INN,
  LIMIT,
  MUD,
  makeValley,
  opening,
  readValley,
  remaining,
  type Sides,
  START,
  TRAVELERS,
  type Valley,
  winnerOf,
} from './valley';
import './style.css';

interface Last {
  seat: number;
  from: number;
  to: number;
  /** The seat sent back to the start, or -1. */
  hit: number;
}

export interface State extends Race {
  forks: Fork[];
  sides: Sides;
  last: Last | null;
  moves: number;
}

const open = (s: State) => choices(readValley(s.forks), s.sides, s.turn, s.dice[0] ?? 0);
const TURNS = [2, 3, 4].map((seats) =>
  raceTurns<State>({
    seats,
    roll: (random) => rollDice(random, 1),
    canMove: (s) => open(s).length > 0,
    auto: true,
  }),
);
const turnsOf = (s: State) => TURNS[s.sides.length - 2];
const over = (s: State) => winnerOf(readValley(s.forks), s.sides) >= 0 || s.moves >= LIMIT;

export const game = defineGame({
  name: 'Forkfoot',
  description:
    'Race two travelers up a valley, choosing the long road past inns or the muddy shortcut.',
  seats: [2, 4],
  setup: ({ random, seats }): State => {
    const s: State = {
      ...raceStart(),
      forks: makeValley(random),
      sides: opening(seats),
      last: null,
      moves: 0,
    };
    turnsOf(s).start(s, random);
    return s;
  },
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      turnsOf(s).roll(s, random);
    },
    move(s, m: { from: number; to: number }, { seat, random }) {
      const turns = turnsOf(s);
      turns.ready(s);
      if (!m || typeof m !== 'object' || !Number.isInteger(m.from) || !Number.isInteger(m.to))
        refuse('Pick a traveler and where it goes');
      const v = readValley(s.forks);
      const c = open(s).find((o) => o.from === m.from && o.to === m.to);
      if (!c) {
        const reach = s.sides[seat].includes(m.from)
          ? v.walks[m.from][s.dice[0]].find((w) => w.to === m.to)
          : undefined;
        if (reach && v.kind[m.to] === MUD) refuse('That way ends in mud');
        if (reach) refuse('Your other traveler is there');
        refuse(`That traveler can't reach that stop with a ${s.dice[0]}`);
      }
      const hit = advance(v, s.sides, seat, c);
      s.last = { seat, from: c.from, to: c.to, hit };
      s.moves++;
      if (over(s)) {
        s.dice = [];
        s.passed = [];
      } else turns.done(s, random, v.kind[c.to] === INN);
    },
  },
  end: (s) => {
    const v = readValley(s.forks);
    const w = winnerOf(v, s.sides);
    if (w >= 0) return { winners: [w] };
    if (s.moves < LIMIT) return null;
    const left = s.sides.map((side) => remaining(v, side));
    const least = Math.min(...left);
    const winners = left.flatMap((l, seat) => (l === least ? [seat] : []));
    return { winners: winners.length === left.length ? [] : winners };
  },
  bot: (s, { seat, strength, random }) => {
    if (!s.dice.length) return ['roll'];
    const { from, to } = choose(readValley(s.forks), s.sides, seat, s.dice[0], strength, random);
    return ['move', { from, to }];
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

const KEYS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
const stops = (n: number) => (n === 1 ? '1 stop' : `${n} stops`);
const pathOf = (v: Valley, l: Last) =>
  v.walks[l.from].flat().find((w) => w.to === l.to)?.path ?? [l.to];

function nameOf(v: Valley, at: number) {
  if (at === START) return 'Start';
  if (at === v.end) return 'Top';
  if (!v.way[at]) return `Fork ${v.fork[at] + 1}`;
  const kind = v.kind[at] === INN ? ', inn' : v.kind[at] === MUD ? ', mud' : '';
  return `${v.way[at] === 1 ? 'Long way' : 'Shortcut'} ${v.fork[at] + 1}, stop ${v.index[at] + 1}${kind}`;
}

export default function View({ state, move, result, me }: ViewProps<typeof game>) {
  const { sides, last, forks } = state;
  const v = readValley(forks);
  const scene = useMemo(() => sceneOf(v, sides.length), [v, sides.length]);
  const ground = useMemo(
    () => <Ground scene={scene} seats={sides.length} />,
    [scene, sides.length],
  );
  const table = useTable();
  const room = useRoom();
  const send = useSend();
  const thrower = useRoll(state, () => send(() => move('roll')));
  const { turn, dice } = thrower.race;
  const passed = usePassed(thrower.race.passed);
  const by = dice[0] ?? 0;
  const [aim, setAim] = useDraft(-1);
  /** A stop both travelers can reach, while the player picks one. */
  const [asked, setAsked] = useDraft(-1);

  const news = (l: Last | null) =>
    !l
      ? ''
      : l.hit >= 0
        ? `${table.say(l.seat, 'sent', 'sent')} ${table.their(l.hit)} traveler back.`
        : l.to === v.end
          ? `${table.say(l.seat, 'reached', 'reached')} the top.`
          : '';

  const beat = useBeat(state, (was, now): Beat | null => {
    const l = now.last;
    const text = news(l);
    if (!l || !text || now.moves === was.moves) return null;
    return {
      by: l.seat,
      at: l.hit >= 0 ? l.hit : null,
      text,
      tone: table.shared ? undefined : l.seat === me ? 'good' : 'bad',
      sound: l.hit >= 0 ? 'fall' : 'chime',
      hold: false,
    };
  });
  useSound(state.moves, (was, now) =>
    now > was && last && v.kind[last.to] === INN ? 'bonus' : null,
  );
  useSound(state.throws, (was, now) => (now > was && state.passed.length ? 'plop' : null));

  const cellOf = (seat: number, at: number) => (at === START ? scene.camp(seat) : at);
  const all = table.active && by ? choices(v, sides, turn, by) : [];
  const dest = new Map<number, Choice[]>();
  for (const c of all) dest.set(c.to, [...(dest.get(c.to) ?? []), c]);
  const asking = asked >= 0 ? (dest.get(asked) ?? []) : [];
  const shown = asking.length ? asking : all;
  const sources = new Set(shown.map((c) => cellOf(turn, c.from)));

  // Mud the roll would land in, shown so players see why that way is closed.
  const stuck = new Map<number, number[]>();
  if (by && table.active && !asking.length)
    for (const from of sides[turn])
      for (const w of v.walks[from][by] ?? [])
        if (v.kind[w.to] === MUD) stuck.set(w.to, scene.trace(from, w.path));

  const play = (c: Choice) => send(() => move('move', { from: c.from, to: c.to }));
  const press = (i: number) => {
    if (asking.length) {
      const c = asking.find((a) => cellOf(turn, a.from) === i);
      if (c) play(c);
      else setAsked(-1);
      return;
    }
    const ways = dest.get(i);
    if (!ways) {
      // A traveler with one way to go moves when pressed.
      const mine = all.filter((c) => cellOf(turn, c.from) === i);
      if (mine.length === 1) play(mine[0]);
      return;
    }
    // At the top, the traveler farther behind arrives.
    if (i === v.end) play(ways.reduce((a, b) => (v.cost[b.from] > v.cost[a.from] ? b : a)));
    else if (ways.length === 1) play(ways[0]);
    else setAsked(i);
  };

  const aimed = shown.filter((c) => c.to === aim || cellOf(turn, c.from) === aim);
  const trail: Trail[] = [...scene.roads];
  const route = (from: number, path: readonly number[], seat: number, width: number) => {
    const cells = scene.trace(from, path);
    trail.push(
      { cells, color: 'var(--z-ink)', width: width + 0.08 },
      { cells, color: seatColor(seat), width },
    );
  };
  if (last && !all.length) route(last.from, pathOf(v, last), last.seat, 0.14);
  for (const cells of stuck.values())
    trail.push({ cells, color: 'var(--ff-mud)', width: 0.1, dashed: true });
  for (const c of shown)
    if (!aimed.includes(c)) route(c.from, c.path, turn, aimed.length ? 0.08 : 0.16);
  for (const c of aimed) route(c.from, c.path, turn, 0.24);

  const paths: number[][] = [];
  if (last) {
    const way = pathOf(v, last);
    paths.push(last.from === START ? [scene.camp(last.seat), START, ...way] : [last.from, ...way]);
    if (last.hit >= 0) paths.push([last.to, scene.camp(last.hit)]);
  }

  const pressable = (i: number) => {
    if (asking.length) return sources.has(i) || i === asked;
    if (dest.has(i)) return true;
    return sources.has(i) && all.filter((c) => cellOf(turn, c.from) === i).length === 1;
  };

  const cell = (i: number): Cell => {
    const source = sources.has(i);
    const target = dest.has(i) && (!asking.length || i === asked);
    const disabled = !pressable(i);
    if (i > v.end) {
      const seat = i - v.end - 1;
      const n = sides[seat].filter((at) => at === START).length;
      return {
        className: 'ff-wait',
        count: n,
        piece: `p${seat}`,
        label: `${table.whose(seat)} travelers at the start: ${n}${source ? `, can move ${by}` : ''}`,
        content: n ? (
          Array.from({ length: n }, (_, k) => <Token key={k} seat={seat} marked />)
        ) : (
          <span className="ff-none" style={{ borderColor: seatColor(seat) }} />
        ),
        tone: source ? 'hold' : undefined,
        disabled,
      };
    }
    if (i === v.end) {
      const there = last?.to === v.end ? last.seat : -1;
      return {
        className: 'ff-goal',
        label: `Top${target ? ', finish here' : ''}`,
        piece: there >= 0 ? `p${there}` : false,
        mark: target ? (there >= 0 ? 'ring' : 'dot') : undefined,
        won: !!result && there >= 0 && there === winnerOf(v, sides),
        disabled,
        content: (
          <>
            <Stop v={v} at={i} />
            {there >= 0 && <Token seat={there} marked />}
          </>
        ),
      };
    }
    const who = holder(v, sides, i);
    const words = [nameOf(v, i)];
    if (who >= 0) words.push(`${table.whose(who)} traveler`);
    if (source) words.push(asking.length ? 'move this one' : `can move ${by}`);
    else if (target) words.push(who >= 0 ? 'send back' : 'move here');
    else if (stuck.has(i)) words.push('blocked');
    return {
      label: words.join(', '),
      className: v.kind[i] === INN ? 'ff-inn' : v.kind[i] === MUD ? 'ff-bog' : undefined,
      seat: target && who < 0 ? turn : undefined,
      piece: who >= 0 ? `p${who}` : false,
      tone: source ? 'hold' : undefined,
      selected: (asking.length > 0 && i === asked) || undefined,
      mark: target ? (who >= 0 ? 'ring' : 'dot') : stuck.has(i) ? 'cross' : undefined,
      disabled,
      content: (
        <>
          <Stop v={v} at={i} />
          {who >= 0 && <Token seat={who} marked />}
        </>
      ),
    };
  };

  // Arrow keys hop between the stops that can be pressed.
  const hop = (key: string, i: number) => {
    if (key === 'Escape' && asking.length) {
      setAsked(-1);
      return true;
    }
    const step = KEYS[key];
    if (!step || !all.length) return false;
    const list = asking.length ? [...sources] : [...dest.keys()].sort((a, b) => a - b);
    const at = list.indexOf(i);
    const next = at < 0 ? 0 : (at + step + list.length) % list.length;
    document.querySelector<HTMLElement>(`.ff-board [data-cell="${list[next]}"]`)?.focus();
    return true;
  };

  const again = !!last && last.seat === turn && v.kind[last.to] === INN && !passed;
  const told = news(last);
  const lead = passed || (again ? (told ? `${told} Extra roll.` : 'An inn! Extra roll.') : told);
  const look = aimed.length === 1 ? aimed[0] : undefined;
  let hint: string;
  if (result) {
    const w = winnerOf(v, sides);
    hint =
      w >= 0
        ? `${table.say(w, 'have', 'has')} both travelers at the top.`
        : state.moves >= LIMIT
          ? `${LIMIT} moves played.`
          : 'The game is over.';
  } else if (!table.active) hint = passed || table.waiting;
  else if (asking.length) hint = 'Which traveler goes there?';
  else if (!by) hint = `${lead || table.turnOf(turn)} Roll the die.`;
  else if (look && holder(v, sides, look.to) >= 0) hint = 'Send that traveler back to the start.';
  else if (look && v.kind[look.to] === INN) hint = 'Stop at the inn for another roll.';
  else if (look && look.to === v.end) hint = 'Bring this traveler to the top.';
  else if (lead) hint = `${lead} Move ${by}.`;
  else if (stuck.size) hint = `Mud blocks one way. Move ${stops(by)}.`;
  else if (state.moves < sides.length * 2 && all.some((c) => v.kind[c.to] === INN))
    hint = `Move ${by}. Inns give another roll.`;
  else if (all.some((c) => c.way) && all.length > 1)
    hint = `${table.turnOf(turn)} Move ${by} and pick a way.`;
  else hint = `${table.turnOf(turn)} Move ${stops(by)}.`;

  return (
    <Board
      accent="leaf"
      width={820}
      fill={false}
      className="forkfoot"
      style={{ '--ff-room': `${room.height}px`, '--ff-tall': scene.map.height } as CSSProperties}
    >
      <Seats
        compact
        beat={beat}
        scores={sides.map((side, seat) => (
          <span key={seat} className="ff-score">
            <Token seat={seat} marked size={20} label="At the top" />
            {arrived(v, side)}/{TRAVELERS}
          </span>
        ))}
      />
      <Grid
        className="ff-board"
        label="Valley"
        places={scene.places}
        ground={ground}
        maxCell={66}
        cell={cell}
        trail={trail}
        paths={paths}
        onAim={(i) => setAim(i ?? -1)}
        onKey={hop}
        onCell={press}
      />
      <Dice {...thrower.dice} count={1} />
      <Status beat={beat} done={!!result} turn={table.active && !result && turn}>
        {hint}
      </Status>
    </Board>
  );
}
