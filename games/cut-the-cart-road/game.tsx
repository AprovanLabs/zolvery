import { useState } from 'react';
import {
  Board,
  type Cell,
  ChessPiece,
  Choice,
  choiceSetting,
  defineGame,
  Figure,
  Grid,
  type LandShape,
  type Lesson,
  routes,
  Seats,
  Status,
  seatColor,
  Token,
  type Trail,
  useCoach,
  useConfirm,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { makeLand } from './land';
import { act, builds, cuts, groundOf, income, left, outcome, over, rides, start } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Cut the Cart Road',
  description: 'Build road to villages, or send your rider to cut your rival’s road.',
  seats: 2,
  settings: {
    land: choiceSetting(
      'Map',
      [
        { value: 'any', label: 'Any' },
        { value: 'mainland', label: 'Mainland' },
        { value: 'isthmus', label: 'Isthmus' },
        { value: 'ring', label: 'Inner sea' },
      ],
      'any',
      'The shape of the land. Both players get matching halves.',
    ),
  },
  setup: ({ random, settings }) =>
    start(makeLand(random, settings.land === 'any' ? undefined : (settings.land as LandShape))),
  turn: (s) => s.turn,
  moves: {
    build(s, at: number, { seat }) {
      act(s, seat, 'build', at);
    },
    ride(s, at: number, { seat }) {
      act(s, seat, 'ride', at);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => choose(s, strength, random),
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

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lands = (n: number) => count(n, 'territory', 'territories');

const MODES = [
  { value: 'build', label: 'Build road' },
  { value: 'ride', label: 'Ride' },
] as const;

interface Moment {
  live: boolean;
  riding: boolean;
  made: number;
  canCut: boolean;
  rode: boolean;
}

const LESSONS: Lesson<Moment>[] = [
  {
    id: 'build',
    when: (m) => m.live && !m.riding && m.made < 2,
    done: (m) => m.made >= 2,
    text: 'Build to houses. Each pays 1 a turn.',
  },
  {
    id: 'rider',
    when: (m) => m.live && !m.riding && (m.canCut || m.made >= 6),
    done: (m) => m.rode || m.made >= 16,
    text: (m) =>
      m.canCut ? 'Choose Ride to go cut their road.' : 'Or choose Ride to send your rider out.',
  },
  {
    id: 'ride',
    when: (m) => m.live && m.riding,
    done: (m) => m.rode,
    text: 'Ride up to 3 steps. Hit road to cut it.',
  },
];

export default function View({ state: s, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const g = groundOf(s);
  const ts = s.map.territories;
  const done = over(s);
  const live = table.active && !done;
  const seat = s.turn;
  const foe = 1 - seat;
  const last = s.last;

  const [picked, setPicked] = useDraft<boolean | null>(null);
  const [aim, setAim] = useState<number | null>(null);
  const way = live ? rides(g, s, seat) : null;
  const sites = live ? builds(g, s, seat) : [];
  const riding = live && (picked ?? !sites.length);
  const goals = riding && way ? way.reached : sites;
  const mine = s.riders[seat];

  const go = (at: number) => {
    setAim(null);
    send(() => move(riding ? 'ride' : 'build', at));
  };
  const { held, press, clear } = useConfirm<number>(go);
  useKeepFocus(live && seq + 1);
  useSound(s.made, (was, now) => {
    if (now <= was || !last) return null;
    if (last.kind === 'build') return g.village[last.at] ? 'coin' : 'place';
    return last.cut.length > 1 ? 'clatter' : last.cut.length ? 'crack' : null;
  });
  const pick = (on: boolean) => {
    clear();
    setAim(null);
    setPicked(on);
  };
  useKeys((k) => {
    if (!live) return;
    if ((k === 'Escape' && riding && held === null) || k === 'b') pick(false);
    else if (k === 'r') pick(true);
    else return;
    return true;
  });

  const aimed = held ?? aim;
  const target = aimed !== null && goals.includes(aimed) ? aimed : -1;
  const doomed = riding && target >= 0 ? cuts(g, s.road, foe, target) : [];
  const coach = useCoach(LESSONS, {
    live,
    riding,
    made: s.made,
    canCut: !!way && way.reached.some((i) => s.road[i] === foe),
    rode: last?.seat === table.bottom && last.kind === 'ride',
  });

  // The rider's own territory may take road, and then a tap builds there.
  const handle = live && !goals.includes(mine);
  const tap = (i: number) => {
    if (!live) return;
    if (i === mine && handle) pick(!riding);
    else if (goals.includes(i)) {
      // A ride over open ground is harmless, so only cuts and building wait for a second tap.
      if (riding && s.road[i] !== foe) go(i);
      else press(i);
    } else if (riding) pick(false);
  };

  const cell = (i: number): Cell => {
    const o = s.road[i];
    const home = s.homes.indexOf(i);
    const town = g.village[i];
    const rider = s.riders.indexOf(i);
    const can = goals.includes(i);
    const words = [ts[i].name];
    if (g.high[i]) words.push('mountains');
    if (home >= 0) words.push(`${table.whose(home)} home`);
    else if (town) words.push(o < 0 ? 'village' : `village on ${table.whose(o)} road`);
    else if (o >= 0) words.push(`${table.whose(o)} road`);
    if (rider >= 0) words.push(`${table.whose(rider)} rider`);
    if (can) {
      if (!riding) words.push('build here');
      else if (o === foe) words.push(`cut ${lands(cuts(g, s.road, foe, i).length)}`);
      else words.push('ride here');
      if (held === i) words.push('tap again');
    } else if (handle && i === mine) words.push(riding ? 'put down' : 'pick up');
    const fresh = !done && last?.at === i;
    if (fresh) words.push('last move');
    const lost = doomed.includes(i);
    if (lost && !can) words.push('would be cut off');

    const house =
      home >= 0 ? (
        <Figure name="tower" seat={home} still className="cr-house" />
      ) : town ? (
        <Figure
          name="house"
          seat={o >= 0 && !lost ? o : undefined}
          color={o >= 0 && !lost ? undefined : 'var(--z-paper)'}
          still
          className="cr-house"
        />
      ) : null;
    const horse =
      rider >= 0 ? (
        <Token seat={rider} shape={rider ? 'square' : 'disc'} className="cr-rider">
          <ChessPiece kind="knight" />
        </Token>
      ) : null;
    const strike = can && riding && o === foe;
    const spot =
      can && !strike ? <span className="cr-spot" data-ride={riding || undefined} /> : null;
    return {
      label: words.join(', '),
      seat: o >= 0 && !lost ? o : undefined,
      color: lost ? 'var(--cr-lost)' : undefined,
      selected: riding && i === mine ? true : undefined,
      mark: lost && !house ? 'cross' : strike ? 'ring' : undefined,
      disabled: !(can || (handle && i === mine) || riding),
      last: fresh && target < 0 && !riding && last?.kind === 'build',
      piece: rider >= 0 ? `rider${rider}` : false,
      className: house && horse ? 'cr-both' : g.high[i] && !house ? 'cr-high' : undefined,
      content:
        house || horse || spot ? (
          <>
            {spot}
            {house}
            {horse}
          </>
        ) : null,
    };
  };

  const trail: Trail[] = [];
  const links: [number, number, number][] = [];
  for (const p of [0, 1]) {
    const r = routes(g, s.homes[p], { open: (i) => s.road[i] === p });
    for (const i of r.reached) links.push([r.toward(i), i, p]);
  }
  for (const [a, b, p] of links) {
    const lost = doomed.includes(a) || doomed.includes(b);
    if (lost) trail.push({ cells: [a, b], color: 'var(--z-red)', width: 0.07, dashed: true });
    else trail.push({ cells: [a, b], color: 'var(--z-ink)', width: 0.13 });
    if (!lost) trail.push({ cells: [a, b], color: seatColor(p), width: 0.07 });
  }
  if (target >= 0 && riding && way)
    trail.push({
      cells: way.path(target)!.reverse(),
      arrow: true,
      width: 0.07,
      inset: 0.2,
      color: 'var(--z-ink)',
    });
  else if (target >= 0) {
    const from = g.near[target].find((j) => s.road[j] === seat)!;
    trail.push({ cells: [from, target], dashed: true, width: 0.1, color: 'var(--z-ink)' });
  } else if (last?.path.length && !done && !riding)
    trail.push({
      cells: last.path,
      arrow: true,
      width: 0.05,
      inset: 0.22,
      dashed: true,
      color: 'var(--z-muted)',
    });

  const news = last?.cut.length
    ? `${table.say(last.seat, 'cut', 'cut')} ${lands(last.cut.length)}. `
    : '';
  const [a, b] = s.scores;
  let hint: string;
  if (done)
    hint =
      a === b
        ? `Tied ${a} to ${b}. The second player wins ties.`
        : `${Math.max(a, b)} to ${Math.min(a, b)}.`;
  else if (result) hint = 'The game is over.';
  else if (!live) hint = `${news}${table.waiting}`;
  else if (target >= 0 && (held !== null || doomed.length)) {
    const towns = doomed.filter((i) => g.village[i]).length;
    const what = doomed.length
      ? `Cut ${towns ? `${doomed.length}, with ${count(towns, 'village')}` : lands(doomed.length)}.`
      : g.village[target]
        ? 'This village will pay 1 a turn.'
        : 'Build road here.';
    hint = held !== null ? `${what} Tap again.` : what;
  } else if (riding)
    hint = !way?.reached.length
      ? 'Your rider is boxed in.'
      : picked === null
        ? `${news}Nowhere to build, so ride.`
        : 'Choose where to ride.';
  else if (last && last.passed >= 0)
    hint = `${table.say(last.passed, 'have', 'has')} no move. ${table.say(seat, 'go', 'goes')} again.`;
  else if (!sites.length) hint = 'Nowhere to build. Choose Ride.';
  else if (left(s, seat) === 1) hint = `${news}${table.whose(seat)} last turn.`;
  else hint = news.trim() || `${table.turnOf(seat)} Build or ride.`;

  return (
    <Board accent="stone" width={640} material="wood" className="cart">
      <Seats
        scores={s.scores}
        notes={[0, 1].map((p) =>
          done
            ? count(income(g, s.road, p), 'village')
            : `+${income(g, s.road, p)} a turn, ${count(left(s, p), 'turn')} left`,
        )}
      />
      <Grid
        map={s.map}
        label="Map"
        flip={table.bottom === 1}
        motion="glide"
        paths={last?.path.length ? [last.path] : []}
        cell={cell}
        onCell={tap}
        onAim={setAim}
        trail={trail}
      />
      <Status
        turn={live && seat}
        done={!!result}
        tone={held !== null && live ? 'hold' : undefined}
        coach={
          held === null && !doomed.length && (riding ? picked : !news) && (sites.length || riding)
            ? coach
            : undefined
        }
      >
        {hint}
      </Status>
      {!done && !result && (
        <Choice<'build' | 'ride'>
          label="Move"
          options={MODES}
          value={riding ? 'ride' : 'build'}
          disabled={!live}
          onChange={(m) => pick(m === 'ride')}
        />
      )}
    </Board>
  );
}
