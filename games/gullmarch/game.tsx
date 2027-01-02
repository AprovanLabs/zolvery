import { useMemo, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Controls,
  choiceSetting,
  defineGame,
  Grid,
  Seats,
  Text,
  Token,
  type Trail,
  territoryGraph,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  canTake,
  chase,
  cost,
  crossing,
  type Leg,
  legOf,
  type Order,
  order,
  outcome,
  PASS,
  REGION,
  ROUNDS,
  scores,
  start,
  targets,
  verdict,
  waysOf,
  wins,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Gullmarch',
  description: 'Raise troops and march across a new map of mountains, rivers, and narrow passes.',
  seats: [2, 6],
  settings: {
    land: choiceSetting(
      'Map',
      [
        { value: 'any', label: 'Any' },
        { value: 'mainland', label: 'Mainland' },
        { value: 'isthmus', label: 'Isthmus' },
        { value: 'islands', label: 'Islands' },
        { value: 'ring', label: 'Inner sea' },
      ],
      'any',
      'The shape of the land. Every match still gets a new map.',
    ),
    symmetric: {
      type: 'toggle',
      label: 'Symmetric map',
      description: 'With two players, both start on matching halves of the map.',
      default: true,
    },
    both: {
      type: 'toggle',
      label: 'Win from both sides',
      description:
        'Two players play the same map twice with sides swapped, and a 1–1 split goes to the faster win, then land margin, then troops.',
      default: false,
    },
  },
  setup: ({ seats, random, settings }) =>
    start(seats, random, settings.land, {
      symmetric: settings.symmetric !== false,
      both: settings.both === true,
    }),
  turn: (s) => s.turn,
  moves: {
    order(s, o: Order) {
      order(s, o);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['order', choose(s, strength, random)],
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

const troops = (n: number) => `${n} ${n === 1 ? 'troop' : 'troops'}`;
const left = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'} left.`;

const TIEBREAK = 'Game 1 of 2. A 1–1 split goes to the faster win, then land, then troops.';
const SWAP = 'Swap sides and play';

type Table = ReturnType<typeof useTable>;

/** How one game of a pair went. */
function told(table: Table, l: Leg) {
  if (l.winner < 0) return 'tied';
  const who = table.say(l.winner, 'won', 'won');
  return l.early ? `${who} in round ${l.round}` : `${who} after ${ROUNDS} rounds`;
}

/** What the second game of a pair has to bring. */
function stakes(table: Table, first: Leg, round: number) {
  const race = chase(first);
  if (!race) return 'Game 2 of 2: win it, or take a wider margin if it ties again.';
  const who = table.say(race.seat, 'need', 'needs');
  const r = race.before;
  if (round > r) return `Game 2 of 2: too late to beat the win in round ${r}.`;
  const more = `by ${race.by + 1}+ land`;
  const when =
    r > ROUNDS
      ? `an early win or a win ${more}`
      : r === ROUNDS
        ? `a win before round ${r} or an early one ${more}`
        : r === 1
          ? `a win ${more} in round 1`
          : `a win before round ${r} or ${more} in round ${r}`;
  return `Game 2 of 2: ${who} ${when}.`;
}

export default function View({ state: live, me, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const first = live.pair?.first;
  const recap = useRecap(first ? 1 : 0, { label: SWAP });
  const past = !result && recap.at !== null ? live.pair?.ended : undefined;
  const s = past ? { ...live, ...past } : live;
  const ts = s.map.territories;
  const g = territoryGraph(s.map);
  const active = table.active && !s.over && !past;
  const seat = s.turn;

  const last = s.last;
  const lastTo = last?.path.length ? last.path[last.path.length - 1] : -1;
  const followed = active && last?.seat === seat && !s.fresh ? lastTo : -1;
  const [picked, setPicked] = useDraft(followed, undefined, 'picked');
  const [regroup, setRegroup] = useDraft(false);
  const [aim, setAim] = useState<number | null>(null);
  const [look, setLook] = useDraft(-1);
  const completed =
    !!last && last.took > -2 && g.holder(ts[lastTo].region, (i) => s.owner[i]) === last.seat;
  useKeepFocus(active && seq + 1);
  // The status line sounds for the player's own.
  useSound(s.owner.join(), () => (completed && followed < 0 ? 'good' : null));

  const from = active ? picked : -1;
  const placing = active && s.fresh > 0;
  const now = useMemo(() => {
    if (!placing || from < 0) return s;
    const t = s.troops.slice();
    t[from] += s.fresh;
    return { ...s, troops: t };
  }, [s, placing, from]);

  const reach = from >= 0 ? targets(now, from) : [];
  const foes = reach.filter((i) => s.owner[i] !== seat);
  const friends = reach.filter((i) => s.owner[i] === seat);
  const goals = regroup ? friends : foes;

  const play = (o: Order) => {
    setAim(null);
    send(() => move('order', placing ? { ...o, place: from } : o));
  };
  const pick = (i: number) => {
    setPicked(i);
    setRegroup(false);
    setLook(-1);
  };
  const press = (i: number) => {
    if (!active) return;
    if (goals.includes(i)) play({ from, to: i });
    else if (s.owner[i] === seat) pick(i === from ? -1 : i);
    else setLook(i === look ? -1 : i);
  };
  useKeys((k) => {
    if (past && k === 'Enter') {
      recap.next();
      return true;
    }
    if (k === 'Escape' && (from >= 0 || look >= 0)) {
      if (look >= 0) setLook(-1);
      else if (regroup) setRegroup(false);
      else pick(-1);
      return true;
    }
  });

  const kindOf = (i: number) =>
    ts[i].terrain === 'mountain'
      ? 'mountains'
      : ts[i].pass
        ? 'pass'
        : ts[i].harbor
          ? 'harbor'
          : ts[i].coast
            ? 'coast'
            : 'plains';
  const sails = (i: number) => from >= 0 && !g.border(from, i);

  const marked = lastTo >= 0 ? lastTo : (last?.placed ?? -1);
  const seen = active ? look : -1;
  const blocked = (i: number) =>
    from >= 0 && waysOf(s.map).neighbors(from).includes(i) && !canTake(now, from, i);
  const cell = (i: number): Cell => {
    const o = s.owner[i];
    const n = now.troops[i];
    const target = goals.includes(i);
    const words = [
      ts[i].name,
      kindOf(i),
      o < 0 ? 'free' : table.whose(o),
      troops(n),
      `in ${s.map.regions[ts[i].region].name}`,
    ];
    if (target) words.push(regroup ? 'move here' : `take for ${cost(now, from, i)}`);
    return {
      seat: o < 0 ? undefined : o,
      label: words.join(', '),
      content: (
        <Token
          seat={o < 0 ? undefined : o}
          shape={o < 0 ? 'glyph' : undefined}
          count={n}
          className={o < 0 ? 'gm-free' : n >= 10 ? 'gm-many' : undefined}
        />
      ),
      piece: o,
      count: s.troops[i],
      selected: active ? i === from : undefined,
      mark: target ? (regroup ? 'dot' : 'ring') : undefined,
      note: target && !regroup ? `-${cost(now, from, i)}` : undefined,
      last: !result && i === marked && i !== from,
      won: !!result && !result.forfeit && o >= 0 && result.winners.includes(o) && n > 1,
    };
  };

  const trail: Trail[] = [];
  if (s.last?.path.length && !result)
    trail.push({
      cells: s.last.path,
      arrow: true,
      width: 0.07,
      inset: 0.24,
      color: 'var(--z-ink)',
    });
  if (from >= 0 && ts[from].harbor && !regroup)
    for (const j of foes)
      if (sails(j))
        trail.push({ cells: [from, j], dashed: true, width: 0.04, inset: 0.25, color: '#4f6f96' });
  if (aim !== null && goals.includes(aim))
    trail.push({
      cells: [from, aim],
      arrow: true,
      width: 0.08,
      inset: 0.24,
      color: 'var(--z-deep)',
    });

  /** What makes taking `i` dearer. */
  const hardship = (i: number) => {
    const way = crossing(s.map, from, i);
    const high = ts[i].terrain === 'mountain';
    if (high && way === 'river') return 'River and mountains';
    if (high && way === 'sea') return 'Sea and mountains';
    if (high) return 'Mountains';
    if (way === 'river') return 'River crossing';
    if (way === 'sea') return 'Sea crossing';
    return '';
  };
  const about = (i: number) => {
    const t = ts[i];
    if (blocked(i)) {
      const need = `${cost(now, from, i) + 2} troops`;
      const why = hardship(i);
      return why ? `${why} ahead. You need ${need}.` : `You need ${need} to take that.`;
    }
    if (t.terrain === 'mountain') return 'Mountains cost 1 extra troop to take.';
    if (t.pass) return `This pass gives ${PASS} extra troop each turn.`;
    if (t.harbor) return 'Sail from this harbor to any other.';
    return `Hold a whole region for ${REGION} extra troops a turn.`;
  };
  const final = s.round === ROUNDS - 1;
  const round = final ? 'Final round.' : `Round ${s.round + 1} of ${ROUNDS}.`;
  let hint = '';
  let news = false;
  if (result) hint = first && live.over ? `${verdict(first, legOf(live)).why}.` : '';
  else if (past && first) {
    hint =
      first.winner < 0
        ? 'Game 1 was tied.'
        : `${table.say(first.winner, 'won', 'won')} game 1 ${first.early ? `in round ${first.round}` : `after ${ROUNDS} rounds`}.`;
    news = !table.shared && first.winner === table.bottom && me !== null;
  } else if (!active)
    hint = me !== null && !s.owner.includes(me) ? 'You are out of land.' : table.waiting;
  else if (seen >= 0) hint = about(seen);
  else if (placing && from < 0) hint = `${round} Place ${troops(s.fresh)} on your land.`;
  else if (from < 0) hint = `Choose troops to move. ${left(s.left)}`;
  else if (regroup) hint = 'Choose where to move them.';
  else if (completed && followed >= 0 && from === followed) {
    hint = `Region complete! ${REGION} extra troops a turn.`;
    news = true;
  } else if (!foes.length)
    hint =
      now.troops[from] < 2
        ? `One troop must stay behind. ${left(s.left)}`
        : `Nothing in reach here. ${left(s.left)}`;
  else if (foes.some(sails)) hint = `Attack or sail to a harbor. ${left(s.left)}`;
  else hint = `Take a marked territory. ${left(s.left)}`;

  const all = scores(s);
  const ready = active && !(placing && from < 0);
  const tally = live.pair ? wins(live) : null;
  const rule = !live.pair
    ? ''
    : !first
      ? TIEBREAK
      : live.over
        ? `Game 1: ${told(table, first)}. Game 2: ${told(table, legOf(live))}.`
        : stakes(table, first, live.round + 1);
  return (
    <Board accent="stone" width={640} material="wood" className="gullmarch">
      <Seats
        compact={s.seats > 2}
        label={`First to ${s.goal} territories wins`}
        scores={all.map((n) => n || 'Out')}
        goal={s.goal}
        notes={tally?.map((n) => `${n} ${n === 1 ? 'win' : 'wins'}`)}
        turn={past && first ? (first.winner < 0 ? [] : [first.winner]) : undefined}
      />
      {rule && (
        <Text look="quiet" lines={2} className="gm-rule">
          {rule}
        </Text>
      )}
      <Grid
        map={s.map}
        label="Map"
        cell={cell}
        onCell={press}
        onAim={setAim}
        trail={trail}
        paths={s.last?.path.length ? [s.last.path] : []}
      />
      <Controls status={hint} tone={news ? 'good' : undefined} height={96}>
        {past && (
          <Button primary onClick={recap.next}>
            {SWAP}
          </Button>
        )}
        {ready && (
          <Button
            disabled={!friends.length}
            onClick={() => {
              setLook(-1);
              setRegroup(!regroup);
            }}
          >
            {regroup ? 'Cancel' : 'Move troops'}
          </Button>
        )}
        {ready && (
          <Button primary={!foes.length} onClick={() => play({ end: true })}>
            End turn
          </Button>
        )}
      </Controls>
    </Board>
  );
}
