import {
  Board,
  Button,
  type Cell,
  Controls,
  Council,
  defineGame,
  discussionSetting,
  Figure,
  Grid,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  type Stance,
  seatColor,
  Talk,
  useBeat,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRecord,
  useSend,
  useStanceBeat,
  useStanceWords,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  canLay,
  cast,
  claim,
  ends,
  gap,
  HILL,
  joinsOf,
  lay,
  lift,
  netOf,
  type Played,
  type Role,
  reach,
  reached,
  STOP,
  type Statement,
  setup,
  speak,
  TRACK,
  trackAfter,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Branch Line',
  description: 'Build one railway together while a hidden rival bends it toward a false station.',
  seats: [3, 6],
  settings: {
    talk: discussionSetting(),
    record: recordSetting('Show who laid all track during play'),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    claim: (s, station: number, { seat }) => claim(s, seat, station),
    speak: (s, said: Statement, { seat }) => speak(s, seat, said),
    lay: (s, cell: number, { seat }) => lay(s, seat, cell),
    lift: (s, cell: number, { seat }) => lift(s, seat, cell),
  },
  view,
  end: (s) =>
    s.winner
      ? cast.win(s.roles, s.winner, s.winner === 'builders' ? 'The builders win' : 'The rival wins')
      : null,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLE_NAMES: Record<Role, string> = { builder: 'Builder', rival: 'Rival' };
const letter = (seat: number) => 'ABCDEF'[seat];

function RoleArt({ role }: { role: Role }) {
  return (
    <svg viewBox="0 0 32 32" className="bl-art" aria-hidden="true">
      {role === 'builder' ? (
        <path d="M5 29L12 3M27 29L20 3M11 8h10M9.5 14h13M8 20h16M6.5 26h19" />
      ) : (
        <>
          <path d="M11 29V3M11 22c0-8 12-8 13-17" />
          <path d="M19 8l5-4 3 6" />
          <path d="M7 9h8M7 15h8" />
        </>
      )}
    </svg>
  );
}

/** Arms of track from the middle of a cell toward each cell joined to it. */
function arms(links: Map<number, number[]>, size: number, c: number) {
  return (links.get(c) ?? []).map((j): [number, number] =>
    j === c - size ? [0, -1] : j === c + size ? [0, 1] : j < c ? [-1, 0] : [1, 0],
  );
}

function Rails({ to }: { to: [number, number][] }) {
  if (!to.length) return null;
  const line = to.map(([x, y]) => `M50 50L${50 + x * 51} ${50 + y * 51}`).join('');
  let ties = '';
  for (const [x, y] of to)
    for (const d of [30, 43]) {
      const cx = 50 + x * d;
      const cy = 50 + y * d;
      ties += `M${cx - y * 17} ${cy - x * 17}L${cx + y * 17} ${cy + x * 17}`;
    }
  return (
    <>
      <path className="bl-ties" d={ties} />
      <path className="bl-rail" d={line} />
      <path className="bl-bed" d={line} />
    </>
  );
}

/** One hill of a ridge, joined to the hills beside it. */
function Hill({ to }: { to: [number, number][] }) {
  return (
    <>
      <svg viewBox="0 0 100 100" className="bl-cell bl-ridge" aria-hidden="true">
        <path
          d={`M50 50h0${to.map(([x, y]) => `M50 50L${50 + x * 50} ${50 + y * 50}`).join('')}`}
        />
      </svg>
      <Figure name="mountain" className="bl-hill" />
    </>
  );
}

function Known({ yes, hush }: { yes: boolean; hush: boolean }) {
  return (
    <g
      className="bl-known"
      data-yes={yes || undefined}
      data-hush={hush || undefined}
      transform="translate(82 20)"
    >
      <circle r="18" />
      <path d={yes ? 'M-7 0l5 5 9-10' : 'M-6-6l12 12M6-6l-12 12'} />
    </g>
  );
}

interface Draft {
  about: number | null;
  stance: Stance | null;
  lifting: boolean;
}
const BLANK: Draft = { about: null, stance: null, lifting: false };

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const words = useStanceWords();
  const cover = useCover();
  const record = useRecord();
  const [error, setError] = useDraft('', `${v.phase}${v.plays.length}`);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const [d, setD] = useDraft(BLANK, `${v.phase}${v.plays.length}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  useKeys((key) => {
    if (key === 'Escape') set({ about: null, lifting: false });
  });

  const pace = usePace(v.plays, 0, 520, true);
  const track = pace.shown < v.plays.length ? trackAfter(v.size, v.plays, pace.shown) : v.track;
  const plays = v.plays.slice(0, pace.shown);
  const left = v.supply - track.filter((t) => t >= 0).length;
  const land = { ...v, track };
  const n = netOf(land);
  const r = reach(n);
  const links = new Map<number, number[]>();
  for (const [a, b] of joinsOf(land, plays)) {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  }

  const ridge = new Map(
    v.hills.map((h) => [h, n.near[h].filter((j) => n.ground[j] === HILL)] as const),
  );

  const whose = (i: number, p: Played) =>
    i === p.seat ? (i === me ? 'your own' : 'their own') : i === me ? 'your' : table.whose(i);
  const stanceBeat = useStanceBeat();
  const beat = useBeat(v, (a, b, { by }) => {
    if (a.phase === 'claim' && b.phase !== 'claim')
      return {
        text: 'Every station is marked.',
        detail: 'One of them is false, and track is too short for all.',
        long: true,
      };
    if (a.phase === 'talk' && by !== null && by !== me && (b.phase !== 'talk' || b.turn !== a.turn))
      return stanceBeat(by, b.stances[by]);
    if (b.plays.length <= a.plays.length) return null;
    const p = b.plays[b.plays.length - 1];
    const end = b.winner
      ? b.winner === 'builders'
        ? 'Every needed station is on the line.'
        : 'The track ran out.'
      : '';
    if (p.from >= 0)
      return {
        by: p.seat,
        at: p.from,
        text: `${table.say(p.seat, 'lift', 'lifts')} ${whose(p.from, p)} track.`,
        detail: end || `${b.left} track left.`,
        mark: 'Lifts',
        hit: 'Lifted',
        tone: 'hold',
        long: !!end,
      };
    const before = netOf(a);
    const far = reach(before);
    const hit = b.stations.findIndex((c) => reached(n, c) && !reached(before, c));
    if (hit >= 0) {
      const who = b.claims.indexOf(hit);
      return {
        by: p.seat,
        at: who,
        text: `${table.say(p.seat, 'reach', 'reaches')} ${whose(who, p)} station.`,
        detail: end || `Station ${letter(who)} is on the line.`,
        mark: 'Builds',
        hit: 'Reached',
        tone: 'good',
        long: true,
      };
    }
    if (p.seat === me) return null;
    const closer = b.stations
      .map((c, k) => ({ who: b.claims.indexOf(k), was: gap(before, far, c), now: gap(n, r, c) }))
      .filter((x) => x.now < x.was && x.who >= 0)
      .sort((x, y) => x.now - y.now)[0];
    return {
      by: p.seat,
      at: closer?.who,
      text: closer
        ? `${table.say(p.seat, 'build', 'builds')} toward ${whose(closer.who, p)} station.`
        : `${table.say(p.seat, 'lay', 'lays')} track.`,
      detail:
        end ||
        (closer
          ? `Station ${letter(closer.who)} is ${closer.now} away.`
          : 'It brings no station closer.'),
      mark: 'Builds',
      hit: closer && `${closer.now} away`,
      long: !!end,
    };
  });
  const busy = pace.busy || beat.busy;

  const over = !!result && !busy;
  const winner = over ? v.winner : null;
  const role = me === null ? null : v.roles[me];
  // The reveal waits for the last pieces to land.
  const open = cover.open && !(result && busy);
  const claiming = v.phase === 'claim' && !result;
  const talking = v.phase === 'talk' && !result;
  const building = v.phase === 'build' && !result;
  const active = myTurn && !result && me !== null && !busy;
  useKeepFocus(active && `${v.phase}${v.plays.length}`);
  const covered = active && claiming && !open;
  const acting = active && !covered;
  const now = result || claiming ? (pace.next ?? -1) : (pace.next ?? v.turn);

  const owner = v.stations.map((_, k) => {
    if (claiming) return k === v.mine && me !== null && open ? me : -1;
    return v.claims.indexOf(k);
  });
  const known = (k: number) => (open ? v.needed[k] : null);
  const away = v.stations.map((c) => gap(n, r, c));
  const needed = v.roles.length - 1;

  const liftable = acting && building && !v.lifted[me!] ? ends(land, plays) : [];
  const canLiftNow = liftable.length > 0;
  const lifting = canLiftNow && d.lifting;
  const mark = () => send(() => move('claim', v.mine));
  const pick = (i: number) => set({ about: d.about === i ? null : i });

  const last: Played | undefined = plays[plays.length - 1];
  // During play only the latest lap shows who laid what.
  const recent = new Set(plays.slice(-v.roles.length).map((p) => p.cell));

  const cell = (c: number): Cell => {
    const g = n.ground[c];
    const isLast = last?.cell === c;
    if (g === HILL)
      return {
        content: <Hill to={arms(ridge, v.size, c)} />,
        label: 'Hill',
        disabled: true,
        piece: false,
      };
    if (c === v.depot)
      return {
        label: 'Depot',
        disabled: true,
        piece: false,
        content: (
          <svg viewBox="0 0 100 100" className="bl-cell" aria-hidden="true">
            <Rails to={arms(links, v.size, c)} />
            <circle className="bl-depot" cx="50" cy="50" r="41" />
            <g className="bl-engine">
              <rect x="34" y="28" width="32" height="36" rx="9" />
              <path d="M34 46h32M40 64l-7 10M60 64l7 10M44 35h12" />
              <circle cx="42" cy="55" r="1.5" />
              <circle cx="58" cy="55" r="1.5" />
            </g>
          </svg>
        ),
      };
    if (g === STOP) {
      const k = v.stations.indexOf(c);
      const who = owner[k];
      const yes = known(k);
      const on = reached(n, c);
      const can = acting && ((claiming && k === v.mine) || (talking && who !== me));
      const label = [
        who < 0 ? 'Station' : `${table.whose(who)} station, ${letter(who)}`,
        yes === null ? '' : yes ? 'needed' : 'not needed',
        claiming ? '' : on ? 'reached' : `${away[k]} away`,
      ]
        .filter(Boolean)
        .join(', ');
      return {
        label,
        disabled: !can,
        selected: talking && who >= 0 && d.about === who ? true : undefined,
        piece: false,
        won: winner === 'builders' && !!yes,
        className: can ? 'bl-pick' : undefined,
        content: (
          <svg viewBox="0 0 100 100" className="bl-cell" aria-hidden="true">
            <Rails to={arms(links, v.size, c)} />
            <g className="bl-stop" data-on={on || undefined} data-blank={who < 0 || undefined}>
              <path
                d="M13 40L50 10l37 30v42a7 7 0 0 1-7 7H20a7 7 0 0 1-7-7z"
                style={{ fill: who < 0 ? undefined : seatColor(who) }}
              />
              {who < 0 ? (
                <path className="bl-door" d="M41 89V66h18v23" />
              ) : (
                <text x="50" y="75">
                  {letter(who)}
                </text>
              )}
            </g>
            {yes !== null && (over || role !== 'rival' || !yes) && <Known yes={yes} hush={!over} />}
          </svg>
        ),
      };
    }
    if (g === TRACK) {
      const who = track[c];
      const can = lifting && liftable.includes(c);
      const told = over || (record && !result) || recent.has(c);
      return {
        label: told ? `${table.whose(who)} track` : 'Track',
        disabled: !can,
        last: isLast,
        mark: can ? 'ring' : undefined,
        piece: `t${who}`,
        className: lifting && !can ? 'bl-fixed' : undefined,
        content: (
          <svg
            viewBox="0 0 100 100"
            className="bl-cell"
            data-new={(isLast && !!beat.now) || undefined}
            aria-hidden="true"
          >
            <Rails to={arms(links, v.size, c)} />
            {told && (
              <g className="bl-peg">
                <circle cx="50" cy="50" r="22" style={{ fill: seatColor(who) }} />
                <text x="50" y="60">
                  {letter(who)}
                </text>
              </g>
            )}
          </svg>
        ),
      };
    }
    const can = acting && building && !lifting && canLay(n, c);
    return {
      label: can
        ? `Lay track at row ${Math.floor(c / v.size) + 1}, column ${(c % v.size) + 1}`
        : undefined,
      disabled: !can,
      last: isLast,
      mark: can ? 'dot' : undefined,
      className: can ? 'bl-spot' : 'bl-ground',
    };
  };

  const press = (c: number) => {
    if (claiming) mark();
    else if (talking) pick(owner[v.stations.indexOf(c)]);
    else send(() => move(lifting ? 'lift' : 'lay', c));
  };

  const seat = (i: number): RosterSeat => {
    const k = claiming ? null : v.claims[i];
    const yes = k === null ? null : known(k);
    const shown = winner ? v.roles[i] : null;
    const stance = v.stances[i];
    if (shown)
      return {
        art: letter(i),
        role: ROLE_NAMES[shown],
        note: k === null ? '' : away[k] === 0 ? 'Reached' : `${away[k]} short`,
        tone: yes ? 'good' : 'bad',
        id: shown,
        won: cast.side(shown) === winner,
      };
    let note = stance ? words(stance) : '';
    if (talking && !stance)
      note = i === now ? (i === me ? 'Your turn' : 'Speaking…') : v.done[i] ? 'Kept quiet' : '';
    if (!note && k !== null && away[k] === 0) note = 'Reached';
    const flagged = yes !== null && i !== me && role === 'builder';
    return {
      art: letter(i),
      secret: flagged ? (yes ? 'Needed' : 'False') : '',
      note,
      now: i === now,
      done: claiming && v.done[i] && 'ready',
    };
  };

  // What just happened.
  const rival = winner ? v.roles.indexOf('rival') : -1;
  let news: string;
  if (winner) {
    const who = rival === me ? 'You were the rival.' : `${table.name(rival)} was the rival.`;
    news = `${winner === 'builders' ? 'Every needed station is on the line.' : 'The track ran out.'} ${who}`;
  } else if (over) news = 'The game ended early.';
  else if (claiming) news = `One of you is secretly the rival. ${needed} stations are needed.`;
  else if (talking) news = 'One station is false, and track is too short for all.';
  else if (!last)
    news = v.talk ? 'Time to build.' : 'One marked station is false. Talk it over as you build.';
  else if (last.from >= 0)
    news = `${table.name(last.seat)} lifted ${whose(last.from, last)} track.`;
  else {
    const hit = v.stations.findIndex((c) => links.get(c)?.[0] === last.cell);
    news =
      hit >= 0
        ? `${table.name(last.seat)} reached ${whose(owner[hit], last)} station.`
        : `${table.name(last.seat)} laid track.`;
  }

  let secret = '';
  if (role === 'builder' && !winner) {
    const k = v.needed.findIndex((x, i) => x !== null && i !== v.mine);
    if (k < 0) secret = `Your station is ${letter(me!)}.`;
    else if (claiming)
      secret = `You checked another station: ${v.needed[k] ? 'needed' : 'not needed'}.`;
    else {
      const who = table.name(owner[k]);
      secret = v.needed[k] ? `${who}'s station is needed.` : `${who}'s station is false.`;
    }
  }
  if (role === 'rival' && !winner) secret = `Your station, ${letter(me!)}, is the false one.`;

  const waiting = v.done.filter((x) => !x).length;
  let hint: string;
  if (pace.busy && (pace.next !== null || result))
    hint = pace.next === null ? 'The last track is down.' : `${table.name(pace.next)} is building…`;
  else if (me === null) hint = 'You are watching.';
  else if (covered) hint = 'Show your role to mark your station.';
  else if (claiming)
    hint = acting
      ? 'Mark your station on the map.'
      : `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`;
  else if (talking) {
    if (!acting) hint = `${table.name(v.turn)} is speaking…`;
    else if (d.about !== null) hint = `What do you think of ${table.name(d.about)}?`;
    else
      hint = d.stance
        ? 'Say it, or pick someone else.'
        : 'Pick a player to speak about, or stay quiet.';
  } else if (!acting) hint = `${table.name(v.turn)} is building…`;
  else if (lifting) hint = 'Pick a dead end to lift.';
  else hint = 'Lay one piece of track.';

  const spoken = building && beat.busy && !v.plays.length;
  let title =
    (building && !spoken) || pace.busy || (result && busy)
      ? `${left} track left`
      : claiming
        ? 'Marking'
        : 'Discussion';
  if (over) {
    if (!winner) title = 'Game over';
    else if (!role) title = 'All revealed';
    else title = cast.side(role) === winner ? 'You win' : 'You lose';
  }

  const controls = (
    <>
      {covered && (
        <Button primary onClick={cover.show}>
          Show my role
        </Button>
      )}
      {acting && claiming && (
        <Button primary onClick={mark}>
          Mark station {letter(me!)}
        </Button>
      )}
      {acting && talking && (
        <Talk
          about={d.about}
          stance={d.stance}
          onStance={(stance) => set({ stance, about: null })}
          said={d.stance ? `I ${d.stance.kind} ${table.name(d.stance.target)}.` : ''}
          onSay={(some) => send(() => move('speak', some ? { stance: d.stance } : {}))}
          onClear={() => setD(BLANK)}
        />
      )}
      {canLiftNow && (
        <Button onClick={() => set({ lifting: !lifting })}>
          {lifting ? 'Lay track instead' : 'Lift track'}
        </Button>
      )}
    </>
  );

  return (
    <Board accent="stone" width={1000} className="branch-line">
      <Council
        head={
          <RoleHeader
            title={title}
            prompt={hint}
            error={error || null}
            held={busy}
            beat={beat}
            active={active}
            news={news}
            secret={secret}
            goal={
              role === 'rival'
                ? 'Run the builders out of track.'
                : `Reach all ${needed} needed stations.`
            }
            role={role && ROLE_NAMES[role]}
            art={role && <RoleArt role={role} />}
            tone={role === 'rival' ? 'bad' : undefined}
            cover={cover}
          />
        }
        side={
          <Roster
            seatColors
            seat={seat}
            beat={beat}
            onPick={acting && talking ? pick : undefined}
            canPick={(i) => i !== me}
            picked={d.about}
          />
        }
      >
        <Grid
          className="bl-map"
          label="Map"
          columns={v.size}
          maxCell={v.size > 8 ? 60 : 66}
          gap={0}
          motion="place"
          cell={cell}
          onCell={press}
        />
        {/* Discussion never comes back, so building lets go of its room. */}
        <Controls key={v.phase} height={me !== null ? 50 : undefined}>
          {controls}
        </Controls>
      </Council>
    </Board>
  );
}
