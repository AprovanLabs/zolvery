import { useMemo, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Controls,
  choiceSetting,
  defineGame,
  Figure,
  type FigureLayers,
  type FigureName,
  Grid,
  Meter,
  Reference,
  Row,
  Seats,
  Text,
  Token,
  type Trail,
  territoryGraph,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  BASE,
  canTake,
  cost,
  crossing,
  income,
  LANDS,
  MARCHES,
  type Order,
  order,
  outcome,
  PASS,
  REGION,
  ROUNDS,
  scores,
  start,
  targets,
  waysOf,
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
  },
  setup: ({ seats, random, settings }) => start(seats, random, settings.land),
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

const PASS_ART: FigureLayers = ['bM8 42V20Q24 0 40 20v22h-9V23q-7-8-14 0v19z'];
const RIVER_ART: FigureLayers = ['bM18 4c-8 10 14 14 6 24s-8 10-6 16h10c-2-6-2-8 6-16s-6-16 0-24z'];
const REGION_ART: FigureLayers = [
  'bM6 14l14-8 20 6 3 20-18 10L8 34z',
  'fM20 6l4 18-16 10M24 24l19 8',
];

const KEY: {
  name?: FigureName;
  art?: FigureLayers;
  color?: string;
  title: string;
  text: string;
}[] = [
  { name: 'mountain', title: 'Mountains', text: 'Cost 1 more troop to take.' },
  { art: RIVER_ART, color: '#8fb0d6', title: 'Rivers', text: 'Crossing costs 1 more troop.' },
  { name: 'wave', title: 'Sea crossings', text: 'Dotted routes cost 1 more troop.' },
  { name: 'boat', color: '#fff', title: 'Harbors', text: 'Sail from one to any other.' },
  { art: PASS_ART, color: '#c9cfdc', title: 'Passes', text: `Raise ${PASS} more troop a turn.` },
  {
    art: REGION_ART,
    color: '#fbf8f1',
    title: 'Regions',
    text: `Hold a whole one for ${REGION} more a turn.`,
  },
];

export default function View({ state: s, me, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const ts = s.map.territories;
  const g = territoryGraph(s.map);
  const active = table.active && !s.over;
  const seat = s.turn;

  const followed =
    active && s.last && s.last.seat === seat && s.last.path.length && !s.fresh
      ? s.last.path[s.last.path.length - 1]
      : -1;
  const [picked, setPicked] = useDraft(followed);
  const [regroup, setRegroup] = useDraft(false);
  const [aim, setAim] = useState<number | null>(null);
  const [look, setLook] = useDraft(-1);
  useKeepFocus(active && seq + 1);
  useSound(s.owner.join(), (was, now) => {
    const before = was.split(',').map(Number);
    const after = now.split(',').map(Number);
    return s.map.regions.some(
      (r) =>
        r.territories.every((i) => after[i] === after[r.territories[0]] && after[i] >= 0) &&
        r.territories.some((i) => before[i] !== after[i]),
    )
      ? 'good'
      : null;
  });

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
    if (k === 'Escape' && from >= 0) {
      if (regroup) setRegroup(false);
      else pick(-1);
      return true;
    }
  });

  const kindOf = (i: number) =>
    ts[i].terrain === 'mountain'
      ? 'Mountains'
      : ts[i].pass
        ? 'Pass'
        : ts[i].harbor
          ? 'Harbor'
          : ts[i].coast
            ? 'Coast'
            : 'Plains';
  const regionOf = (i: number) => {
    const r = s.map.regions[ts[i].region];
    const who = me ?? seat;
    const mine = r.territories.filter((j) => s.owner[j] === who).length;
    return `${r.name} ${mine}/${r.territories.length}`;
  };
  const why = (a: number, b: number) => {
    const extra: string[] = [];
    if (ts[b].terrain === 'mountain') extra.push('mountains');
    const way = crossing(s.map, a, b);
    if (way === 'river') extra.push('river');
    if (way === 'sea') extra.push('sea');
    return extra.length ? ` (${extra.join(', ')})` : '';
  };
  const near = (i: number) => from >= 0 && waysOf(s.map).neighbors(from).includes(i);

  const lastTo = s.last?.path.length ? s.last.path[s.last.path.length - 1] : (s.last?.placed ?? -1);
  const cell = (i: number): Cell => {
    const o = s.owner[i];
    const n = now.troops[i];
    const target = goals.includes(i);
    const words = [
      ts[i].name,
      kindOf(i).toLowerCase(),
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
      last: !result && i === lastTo && i !== from,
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
      if (!g.border(from, j))
        trail.push({ cells: [from, j], dashed: true, width: 0.04, inset: 0.25, color: '#4f6f96' });
  if (aim !== null && goals.includes(aim))
    trail.push({
      cells: [from, aim],
      arrow: true,
      width: 0.08,
      inset: 0.24,
      color: 'var(--z-deep)',
    });

  const seen = aim ?? (look >= 0 ? look : from);
  let about = result ? 'The match is over.' : `Hold ${s.goal} territories to win.`;
  if (seen >= 0 && ts[seen]) {
    if (seen !== from && near(seen) && s.owner[seen] !== seat) {
      const c = cost(now, from, seen);
      about = canTake(now, from, seen)
        ? `${ts[seen].name} costs ${c}${why(from, seen)} · ${regionOf(seen)}`
        : `${ts[seen].name} needs ${c + 2} troops${why(from, seen)}.`;
    } else about = `${ts[seen].name} · ${kindOf(seen)} · ${regionOf(seen)}`;
  }

  let hint: string;
  if (result) hint = '';
  else if (!active)
    hint = me !== null && !s.owner.includes(me) ? 'You are out of land.' : table.waiting;
  else if (placing && from < 0) hint = `Pick where your ${troops(s.fresh)} arrive.`;
  else if (from < 0) hint = 'Pick troops to march, or end your turn.';
  else if (regroup) hint = 'Pick where these troops move.';
  else if (foes.length) hint = 'Pick a territory to take.';
  else hint = 'Nothing in reach from here.';

  const all = scores(s);
  return (
    <Board accent="stone" width={640} material="wood" className="gullmarch">
      <Seats
        compact
        scores={all}
        notes={all.map((n, i) => (n === 0 ? 'Out' : result ? undefined : `+${income(s, i)}`))}
      />
      <Grid
        map={s.map}
        label="Map"
        cell={cell}
        onCell={press}
        onAim={setAim}
        trail={trail}
        paths={s.last?.path.length ? [s.last.path] : []}
      />
      <Row spread className="gm-bar">
        <Text look="label">
          Round {s.round + 1}/{ROUNDS}
        </Text>
        <Text look="label">Win at {s.goal}</Text>
        <Meter label="Marches" value={result ? 0 : s.left} max={MARCHES} />
      </Row>
      <Text look="quiet" lines={1}>
        {about}
      </Text>
      <Controls status={hint} height={92}>
        {active && from >= 0 && friends.length > 0 && (
          <Button onClick={() => setRegroup(!regroup)}>{regroup ? 'Back' : 'Regroup'}</Button>
        )}
        {active && (!placing || from >= 0) && (
          <Button primary={!foes.length} onClick={() => play({ end: true })}>
            End turn
          </Button>
        )}
      </Controls>
      <Reference title="Terrain guide">
        <ul className="gm-key">
          {KEY.map((k) => (
            <li key={k.title}>
              <Figure name={k.name} layers={k.art} color={k.color} size={28} />
              <span>
                <b>{k.title}</b> {k.text}
              </span>
            </li>
          ))}
        </ul>
        <Text look="quiet">
          You raise {BASE} troops a turn, plus 1 for every {LANDS} territories.
        </Text>
      </Reference>
    </Board>
  );
}
