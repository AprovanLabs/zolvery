import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  Controls,
  Council,
  countVotes,
  defineGame,
  discussionSetting,
  Grid,
  Private,
  Reference,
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
  useKeys,
  useMatch,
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
  BEACONS,
  BONUS,
  CHECK,
  canFake,
  caught,
  end,
  FAR,
  FOUND,
  field,
  foundIn,
  MISSES,
  type Reading,
  type Role,
  type Search,
  SIZE,
  type Statement,
  search,
  searcher,
  sense,
  setup,
  speak,
  type Turn,
  truths,
  turn,
  view,
  vote,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Crossed Beacons',
  description:
    'Race to find four hidden beacons while one of you secretly fakes readings to stop the search.',
  seats: [4, 6],
  serverHosted: true,
  settings: {
    talk: discussionSetting(),
    record: recordSetting('Show who searched where during play'),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    search: (s, t: Turn, { seat }) => search(s, seat, t),
    speak: (s, said: Statement, { seat }) => speak(s, seat, said),
    vote: (s, target: number, { seat }) => vote(s, seat, target),
  },
  view,
  end,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLE: Record<Role, string> = { jammer: 'Jammer', seeker: 'Seeker' };
const GOAL: Record<Role, string> = {
  seeker: 'Win by finding all four beacons before the searches run out.',
  jammer: 'Win by keeping at least one beacon hidden until the searches run out.',
};
const MEANS = [
  'a beacon',
  'a beacon 1 square away',
  'a beacon 2 squares away',
  'no beacon within 2 squares',
];

const letter = (c: number) => String.fromCharCode(65 + c);
const square = (i: number) => `${letter(field.col(i))}${field.row(i) + 1}`;
const EDGES = Array.from({ length: SIZE }, (_, i) => i);
const mark = (r: Reading) => (r === FAR ? '3+' : String(r));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const brief = (x: Search) =>
  `${square(x.cell)} ${x.reading === FOUND ? 'beacon' : `→ ${mark(x.reading)}`}`;

function Beacon({ ghost }: { ghost?: boolean }) {
  return (
    <svg className="cb-art" data-ghost={ghost || undefined} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 4v5M9 10l3.5 3.5M39 10l-3.5 3.5" />
      <path className="cb-body" d="M17 42l3-18h8l3 18z" />
      <circle className="cb-lamp" cx="24" cy="19" r="7" />
      <path d="M12 42h24" />
    </svg>
  );
}

function RoleArt({ role }: { role: Role }) {
  return role === 'jammer' ? (
    <svg className="cb-art" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 20L15 43M24 20l9 23M18.5 34h11M12 9a14 14 0 0 0 0 16M36 9a14 14 0 0 1 0 16" />
      <circle className="cb-core" cx="24" cy="17" r="5" />
      <path className="cb-gap" d="M7 41L41 7" />
      <path d="M7 41L41 7" />
    </svg>
  ) : (
    <svg className="cb-art" viewBox="0 0 48 48" aria-hidden="true">
      <path className="cb-handle" d="M30 30l11 11" />
      <circle className="cb-body" cx="20" cy="20" r="13" />
      <path d="M13 18a7.5 7.5 0 0 1 5-5" />
    </svg>
  );
}

/** Marks the squares where the beacon behind an earlier search could have been. */
function reach(x: Search | undefined, i: number) {
  if (!x || x.reading === FOUND) return '';
  const far = field.distance(x.cell, i);
  if (x.reading === FAR) return far < FAR ? 'cb-out' : '';
  return far === x.reading ? 'cb-in' : '';
}

interface Draft {
  cell: number | null;
  fake: Reading | null;
  look: number | null;
  who: number | null;
  stance: Stance | null;
}
const BLANK: Draft = { cell: null, fake: null, look: null, who: null, stance: null };

export default function View({
  state: v,
  me,
  result,
  move,
  myTurn,
  turn: now,
}: ViewProps<typeof game>) {
  const table = useTable();
  const { seats } = useMatch();
  const cover = useCover();
  const record = useRecord();
  const words = useStanceWords();
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(v.searches, 0, 520, true);
  const stanceBeat = useStanceBeat();
  const beat = useBeat(v, (a, b) => {
    if (b.searches.length > a.searches.length) {
      const n = b.searches.length;
      const x = b.searches[n - 1];
      const got = x.reading === FOUND;
      const soon = CHECK - n;
      const after =
        b.ending === 'found'
          ? 'Every beacon is found.'
          : b.ending === 'lost'
            ? 'Too few searches left to find the rest.'
            : soon === 0
              ? 'Time to decide who the jammer is.'
              : soon > 0 && soon <= 2
                ? `Vote in ${plural(soon, 'search', 'searches')}.`
                : '';
      const what = got
        ? `${foundIn(b.searches).length} of ${BEACONS} found.`
        : x.reading === FAR
          ? 'No beacon within 2 squares.'
          : `A beacon is ${plural(x.reading, 'square')} away.`;
      return {
        by: x.seat,
        text: got
          ? `${table.say(x.seat, 'find', 'finds')} a beacon at ${square(x.cell)}!`
          : `${table.say(x.seat, 'search', 'searches')} ${square(x.cell)} and ${table.name(x.seat) === 'You' ? 'report' : 'reports'} ${mark(x.reading)}.`,
        detail: `${what} ${after}`.trim(),
        mark: got ? 'Beacon' : mark(x.reading),
        tone: got ? 'good' : b.ending ? 'bad' : undefined,
        long: b.phase !== 'search',
      };
    }
    if (a.phase === 'talk' && a.speaker !== null && a.speaker !== me && b.speaker !== a.speaker)
      return stanceBeat(a.speaker, b.stances[a.speaker]);
    if (!a.votes.length && b.votes.length) {
      const hit = caught(b);
      const who = b.accused === null ? '' : table.name(b.accused);
      const is = who === 'You' ? 'You are' : `${who} is`;
      return {
        at: b.accused,
        text:
          b.accused === null
            ? 'The vote was tied.'
            : hit !== null
              ? `${is} the jammer!`
              : `${is} a seeker.`,
        detail:
          b.accused === null
            ? 'Nobody was checked.'
            : hit !== null
              ? `The table gains ${BONUS} searches and the faking stops.`
              : 'The jammer is still hidden.',
        hit: hit !== null ? 'Caught' : 'Cleared',
        tone: hit !== null ? 'good' : 'bad',
        long: true,
      };
    }
    return null;
  });
  const [d, setD] = useDraft(BLANK, `${v.phase}:${v.searches.length}:${v.speaker}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  useKeys((key) => {
    if (key === 'Escape') set({ cell: null, fake: null, look: null, who: null });
  });

  // The outcome of the vote waits until the searches before it have landed.
  const voted = v.votes.length > 0 && !(pace.busy && pace.shown <= CHECK);
  const searches = v.searches
    .slice(0, pace.shown)
    .map((x) => (!voted && x.was ? { seat: x.seat, cell: x.cell, reading: x.was } : x));
  const found = foundIn(searches);
  const busy = pace.busy || beat.busy;
  const over = !!result && !busy;
  // The last search before a vote or the end stays on the map while it is told.
  const telling = beat.busy && beat.by !== null && v.phase !== 'search';
  const phase = pace.busy || telling ? 'search' : v.phase;
  const searching = phase === 'search' && !over;
  const judging = (phase === 'talk' || phase === 'vote') && !over;
  const active = myTurn && !result && !busy && me !== null;
  const role = me === null ? null : v.roles[me];
  const open = cover.open && !(result && busy);
  const full = record && !(result && busy);
  const exposed = voted ? caught(v) : null;
  const accused = voted ? v.accused : null;
  const budget = voted || caught(v) === null ? v.budget : v.budget - BONUS;
  const left = budget - searches.length;
  const current = searching ? (pace.next ?? searcher({ ...v, searches })) : null;
  const knows = open && v.beacons.length === BEACONS && (over || role === 'jammer');
  const real = knows ? truths(searches, v.beacons) : null;

  const initial = (i: number) => {
    const n = seats[i]?.name ?? '';
    return /\d+$/.exec(n)?.[0].slice(-2) ?? [...n][0]?.toUpperCase() ?? '';
  };
  const name = (i: number) => (i === me ? 'you' : table.name(i));

  const at = new Map<number, { x: Search; n: number }>();
  searches.forEach((x, n) => {
    at.set(x.cell, { x, n });
  });
  const last = searches[searches.length - 1];
  const looked = d.look === null ? null : at.get(d.look);
  const told = !looked && beat.busy && last && beat.by === last.seat ? last : undefined;
  const focus = !full ? null : (d.who ?? (phase === 'talk' ? (d.stance?.target ?? null) : null));
  const recent = (n: number) => n >= searches.length - v.roles.length;

  const faking = active && searching && open && me !== null && canFake(v, me);
  const truth =
    faking && d.cell !== null
      ? sense(
          d.cell,
          v.beacons.filter((b) => !found.includes(b)),
        )
      : null;
  const report = truth !== null && truth !== FOUND ? (d.fake ?? truth) : null;
  const lying = report !== null && report !== truth;

  const go = (cell: number) =>
    send(() => move('search', lying && cell === d.cell ? { cell, fake: report } : { cell }));

  const press = (i: number) => {
    if (at.has(i)) set({ look: d.look === i ? null : i, cell: null, fake: null });
    else if (active && searching) {
      if (d.cell === i) go(i);
      else set({ cell: i, fake: null, look: null });
    }
  };

  /** The false reading told at search `n`, when this viewer may know it. */
  const lieAt = (x: Search, n: number): Reading | null =>
    x.was ?? (real && real[n] !== x.reading ? x.reading : null);

  const cell = (i: number): Cell => {
    const hit = at.get(i);
    if (hit) {
      const { x, n } = hit;
      const lie = lieAt(x, n);
      const shown = over && real ? real[n] : x.reading;
      const told = full || recent(n);
      const hush = lie !== null && !x.was && !over;
      const label = [square(i), shown === FOUND ? 'beacon' : `reads ${mark(shown)}`];
      if (lie !== null)
        label.push(hush ? `faked, truly ${mark(real![n])}` : `was faked as ${mark(lie)}`);
      if (told) label.push(`searched by ${table.name(x.seat)}${full ? ` on turn ${n + 1}` : ''}`);
      return {
        content: (
          <>
            {shown === FOUND ? (
              <Beacon />
            ) : (
              <span className="cb-far" aria-hidden="true">
                {mark(shown)}
                {lie !== null &&
                  (hush ? (
                    <small className="cb-lie">{mark(real![n])}</small>
                  ) : (
                    <s className="cb-lie">{mark(lie)}</s>
                  ))}
              </span>
            )}
            {told && (
              <i className="cb-who" style={{ background: seatColor(x.seat) }} aria-hidden="true">
                {initial(x.seat)}
              </i>
            )}
          </>
        ),
        piece: `s${n}`,
        note: full && !searching ? String(n + 1) : undefined,
        label: label.join(', '),
        className: [
          `cb-cell cb-hit cb-r${shown}`,
          lie !== null && (hush ? 'cb-mine' : 'cb-fixed'),
          x === last && searching && 'cb-last',
          d.look === i || focus === x.seat ? 'cb-look' : focus !== null && 'cb-fade',
        ]
          .filter(Boolean)
          .join(' '),
        won: over && shown === FOUND && v.ending === 'found',
      };
    }
    const secret = knows && v.beacons.includes(i);
    return {
      content: secret ? (
        <Beacon ghost={!over} />
      ) : report !== null && d.cell === i ? (
        <span className="cb-far" aria-hidden="true">
          {mark(report)}
        </span>
      ) : undefined,
      piece: secret ? 'b' : false,
      label: secret ? `${square(i)}, hidden beacon` : square(i),
      className: ['cb-cell', reach(looked?.x ?? told, i), secret && !over && 'cb-mine']
        .filter(Boolean)
        .join(' '),
      selected: active && searching ? d.cell === i : undefined,
      disabled: !(active && searching),
    };
  };

  const seat = (i: number): RosterSeat => {
    const mine = searches.filter((x) => x.seat === i);
    if (over) {
      const known = v.roles[i];
      const n = v.votes.length ? countVotes(v.votes, i) : 0;
      let note = '';
      if (known === 'jammer') {
        const lies = searches.filter((x, k) => x.seat === i && lieAt(x, k) !== null).length;
        note = lies ? `Faked ${plural(lies, 'reading')}` : 'Faked no readings';
      } else {
        const got = foundIn(mine).length;
        note = got ? `Found ${plural(got, 'beacon')}` : 'Found none';
      }
      return {
        role: known ? ROLE[known] : undefined,
        id: known ?? undefined,
        note,
        mark: n ? plural(n, 'vote') : undefined,
        won: !!v.ending && !!result?.winners.includes(i),
      };
    }
    if (searching)
      return {
        now: current === i,
        id: accused === i ? (v.roles[i] ?? undefined) : undefined,
        note: accused === i ? (exposed === i ? 'Jammer, caught' : 'Cleared seeker') : undefined,
      };
    const st = v.stances[i];
    return {
      role: st ? words(st) : undefined,
      note: mine.map(brief).join(' · '),
      now: phase === 'talk' && v.speaker === i,
      done: phase === 'vote' && v.done[i] && 'voted',
    };
  };

  const outcome = () => {
    if (v.accused === null) return 'The vote was tied, so nobody was checked.';
    const who = v.accused === me ? 'You are' : `${table.name(v.accused)} is`;
    if (exposed === null) return `${who} a seeker. The jammer is still hidden.`;
    const fixed = v.searches.some((x) => x.was) ? ' and false readings are fixed' : '';
    return `${who} the jammer! The table gains ${BONUS} searches${fixed}.`;
  };

  let title = `${found.length} of ${BEACONS} beacons found · ${plural(left, 'search', 'searches')} left`;
  const until = CHECK - searches.length;
  let news = last
    ? last.reading === FOUND
      ? `${table.say(last.seat, 'found', 'found')} a beacon at ${square(last.cell)}.`
      : `${table.say(last.seat, 'searched', 'searched')} ${square(last.cell)}: ${MEANS[last.reading]}.`
    : 'One of you is the jammer and can fake readings.';
  if (searching && voted && searches.length < CHECK + 2) news = outcome();
  else if (searching && !voted && until > 0 && until <= 2)
    news += ` Vote in ${plural(until, 'search', 'searches')}.`;

  if (judging) {
    title = phase === 'talk' ? 'Discussion' : 'Vote';
    news =
      phase === 'talk'
        ? `Catch the jammer to earn ${BONUS} extra searches and stop the fakes.`
        : `Votes are secret. Catching the jammer earns ${BONUS} extra searches.`;
  }
  if (over) {
    const j = v.roles.indexOf('jammer');
    const was = j < 0 ? '' : j === me ? 'You were the jammer.' : `${table.name(j)} was the jammer.`;
    if (!v.ending) {
      title = 'Game over';
      news = 'The search stopped early.';
    } else {
      title = me === null ? 'All revealed' : result!.winners.includes(me) ? 'You win' : 'You lose';
      news =
        v.ending === 'found'
          ? `All ${BEACONS} beacons found. ${was}`
          : `Only ${found.length} of ${BEACONS} beacons found. ${was}`;
    }
  }

  if (looked) {
    const { x, n } = looked;
    const lie = lieAt(x, n);
    const where = full ? `Search ${n + 1}, by ${name(x.seat)}` : square(x.cell);
    let what = x.reading === FOUND ? 'a beacon was found here' : MEANS[x.reading];
    if (lie !== null && real)
      what =
        over || x.was
          ? `faked as ${mark(lie)}, truly ${mark(real[n])}`
          : `you faked ${mark(lie)}; the truth is ${mark(real[n])}`;
    else if (x.was) what = `faked as ${mark(x.was)}, truly ${mark(x.reading)}`;
    news = `${where}: ${what}.`;
  }

  const ballot = phase === 'vote' && !over ? v.ballots[0]?.vote : undefined;
  const secret =
    ballot !== undefined
      ? `You voted for ${name(ballot)}.`
      : role === 'jammer'
        ? exposed !== null
          ? 'You were caught. Your readings are now true.'
          : 'You see every beacon and can fake your readings.'
        : undefined;

  let status = '';
  if (searching) {
    if (!active) status = `${table.name(current!)} is searching…`;
    else if (d.cell === null) status = 'Choose a square to search.';
    else if (report !== null)
      status = lying
        ? `Report a false ${mark(report)} at ${square(d.cell)}?`
        : `Report the true ${mark(report)} at ${square(d.cell)}, or fake it?`;
    else status = `Search ${square(d.cell)}?`;
  } else if (phase === 'talk') {
    if (!active) status = `${table.name(v.speaker!)} is speaking…`;
    else
      status =
        d.who === null
          ? d.stance
            ? 'Ready to say it?'
            : 'Pick a player to speak about, or stay quiet.'
          : `What do you make of ${table.name(d.who)}?`;
  } else if (active)
    status =
      d.who === null ? 'Who is the jammer?' : `Do you think ${table.name(d.who)} is the jammer?`;
  else status = `Waiting for ${plural(now.length, 'player')}…`;

  const map = (
    <div className="cb-map">
      <Grid
        columns={SIZE}
        look="framed"
        maxCell={56}
        gap={4}
        motion="place"
        label="Map"
        className="cb-grid"
        cell={cell}
        onCell={press}
        clues={{ top: EDGES.map(letter), left: EDGES.map((r) => String(r + 1)) }}
      />
    </div>
  );

  const roster = (
    <Roster
      seatColors
      seat={seat}
      beat={beat}
      picked={d.who}
      onPick={
        searching || (!active && !full)
          ? undefined
          : (i) => set({ who: d.who === i ? null : i, look: null })
      }
      canPick={(i) => !(active && i === me)}
    />
  );

  const header = (
    <RoleHeader
      title={title}
      prompt={status}
      error={error || null}
      held={pace.busy}
      beat={looked && !beat.busy ? undefined : beat}
      active={active}
      news={news}
      secret={secret}
      goal={role ? GOAL[role] : undefined}
      role={role ? ROLE[role] : null}
      art={role ? <RoleArt role={role} /> : undefined}
      cover={cover}
    />
  );

  const confirm = d.cell !== null && (
    <Button primary onClick={() => go(d.cell!)}>
      {lying ? `Fake ${mark(report!)} at ${square(d.cell)}` : `Search ${square(d.cell)}`}
    </Button>
  );

  if (searching)
    return (
      <Board accent="sand" width={1000} className="cb">
        <Council
          head={header}
          side={
            <>
              {roster}
              <Reference
                title={voted ? 'How it works' : `How it works · vote after ${CHECK} searches`}
              >
                <ul className="cb-help">
                  <li>
                    A number is the distance to the nearest hidden beacon, diagonals included.
                  </li>
                  <li>Beacons never touch. Found beacons stop signaling.</li>
                  <li>
                    After {CHECK} searches, everyone votes. Catching the jammer earns {BONUS} extra
                    searches, fixes their false readings, and stops them faking.
                  </li>
                </ul>
              </Reference>
            </>
          }
        >
          {map}
          <Controls className="cb-act" height={me !== null ? 60 : undefined}>
            {active &&
              d.cell !== null &&
              (report !== null ? (
                <Private label="Reading to report" className="cb-fake">
                  <div className="cb-fake-row">
                    <Choice
                      label="Reading to report"
                      options={MISSES.map((r) => ({
                        value: r,
                        label: (
                          <>
                            {mark(r)} <small>{r === truth ? 'true' : 'fake'}</small>
                          </>
                        ),
                      }))}
                      value={report}
                      onChange={(fake) => set({ fake })}
                    />
                    {confirm}
                  </div>
                </Private>
              ) : (
                confirm
              ))}
          </Controls>
        </Council>
      </Board>
    );

  return (
    <Board accent="sand" width={1000} className="cb">
      <Council head={header} side={map}>
        {roster}
        <Controls className="cb-act" height={me !== null ? 60 : undefined}>
          {active && phase === 'talk' ? (
            <Talk
              about={d.who}
              stance={d.stance}
              onStance={(stance) => set({ stance, who: null })}
              said={d.stance ? `I ${d.stance.kind} ${table.name(d.stance.target)}.` : ''}
              onSay={(some) => send(() => move('speak', some ? { stance: d.stance } : {}))}
              onClear={() => setD(BLANK)}
            />
          ) : (
            active &&
            phase === 'vote' && (
              <Button
                primary
                disabled={d.who === null}
                onClick={() => send(() => move('vote', d.who!))}
              >
                {d.who === null ? 'Pick a player' : `Vote for ${table.name(d.who)}`}
              </Button>
            )
          )}
        </Controls>
      </Council>
    </Board>
  );
}
