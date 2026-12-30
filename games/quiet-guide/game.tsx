import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  type Clue,
  Controls,
  Council,
  countVotes,
  defineGame,
  discussionSetting,
  Grid,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  type Stance,
  seatColor,
  Talk,
  useCover,
  useDraft,
  useKeys,
  usePace,
  useRecord,
  useSend,
  useStanceWords,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  BEACONS,
  COLD,
  end,
  FOUND,
  field,
  foundIn,
  hintOf,
  inLine,
  isRow,
  LINES,
  type Reading,
  type Role,
  type Search,
  SIZE,
  type Statement,
  search,
  searcher,
  setup,
  speak,
  type Turn,
  turn,
  view,
  vote,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Quiet Guide',
  description:
    'Find four hidden beacons together, then work out which of you knew where they were all along.',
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

const ROLE: Record<Role, string> = { guide: 'Guide', seeker: 'Seeker' };
const WORD = ['Beacon', 'Hot', 'Warm', 'Cold'];
const MEANS = [
  'found a beacon',
  'a beacon is 1 square away',
  'a beacon is 2 squares away',
  'no beacon within 2 squares',
];

const letter = (c: number) => String.fromCharCode(65 + c);
const square = (i: number) => `${letter(field.col(i))}${field.row(i) + 1}`;
const edge = (line: number) => (isRow(line) ? String(line + 1) : letter(line - SIZE));
const lineName = (line: number) => `${isRow(line) ? 'row' : 'column'} ${edge(line)}`;
const LineName = (line: number) => `${isRow(line) ? 'Row' : 'Column'} ${edge(line)}`;

function Beacon({ ghost }: { ghost?: boolean }) {
  return (
    <svg className="qg-art" data-ghost={ghost || undefined} viewBox="0 0 48 48" aria-hidden="true">
      <path className="qg-ray" d="M24 4v5M9 10l3.5 3.5M39 10l-3.5 3.5" />
      <path className="qg-body" d="M17 42l3-18h8l3 18z" />
      <circle className="qg-lamp" cx="24" cy="19" r="7" />
      <path className="qg-ray" d="M12 42h24" />
    </svg>
  );
}

/** A beacon, or how far away the nearest one was. */
function Signal({ r }: { r: Reading }) {
  if (r === FOUND) return <Beacon />;
  return (
    <span className="qg-far" aria-hidden="true">
      {r === COLD ? '3+' : r}
    </span>
  );
}

function RoleArt({ role }: { role: Role }) {
  return role === 'guide' ? (
    <svg className="qg-art" viewBox="0 0 48 48" aria-hidden="true">
      <circle className="qg-body" cx="24" cy="24" r="19" />
      <path className="qg-core" d="M33 15l-5 13-8-8z" />
      <path d="M20 20l8 8-13 5z" />
    </svg>
  ) : (
    <svg className="qg-art" viewBox="0 0 48 48" aria-hidden="true">
      <path className="qg-handle" d="M30 30l11 11" />
      <circle className="qg-body" cx="20" cy="20" r="13" />
      <path className="qg-ray" d="M13 18a7.5 7.5 0 0 1 5-5" />
    </svg>
  );
}

/** Marks the squares where the beacon behind an earlier search could have been. */
function reach(x: Search | undefined, i: number) {
  if (!x || x.reading === FOUND) return '';
  const far = field.distance(x.cell, i);
  if (x.reading === COLD) return far < COLD ? 'qg-out' : '';
  return far === x.reading ? 'qg-in' : '';
}

interface Draft {
  cell: number | null;
  look: number | null;
  hint: number | null;
  picking: boolean;
  who: number | null;
  stance: Stance | null;
}
const BLANK: Draft = {
  cell: null,
  look: null,
  hint: null,
  picking: false,
  who: null,
  stance: null,
};

function HintPicker({
  value,
  known,
  onPick,
}: {
  value: number | null;
  known: (line: number) => boolean;
  onPick: (line: number | null) => void;
}) {
  const group = (label: string, lines: number[]) => (
    <fieldset className="qg-lines" aria-label={label}>
      <legend>{label}</legend>
      <div>
        {lines.map((l) => (
          <button
            key={l}
            type="button"
            aria-label={LineName(l)}
            aria-pressed={value === l}
            data-known={known(l) || undefined}
            onClick={() => onPick(value === l ? null : l)}
          >
            {edge(l)}
          </button>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="qg-picker">
      {group('Row', LINES.slice(0, SIZE))}
      {group('Column', LINES.slice(SIZE))}
    </div>
  );
}

export default function View({
  state: v,
  me,
  result,
  move,
  myTurn,
  turn: now,
}: ViewProps<typeof game>) {
  const table = useTable();
  const cover = useCover();
  const record = useRecord();
  const words = useStanceWords();
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pace = usePace(v.searches, 0, 520);
  const [d, setD] = useDraft(BLANK, `${v.phase}:${v.searches.length}:${v.speaker}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  useKeys((key) => {
    if (key === 'Escape') set({ cell: null, look: null, picking: false, who: null });
  });

  const searches = v.searches.slice(0, pace.shown);
  const hints = pace.busy ? v.hints.filter((h) => h.at < pace.shown) : v.hints;
  const found = foundIn(searches);
  const over = !!result && !pace.busy;
  const phase = pace.busy ? 'search' : v.phase;
  const searching = phase === 'search' && !over;
  const judging = phase === 'talk' || phase === 'vote';
  const active = myTurn && !result && !pace.busy && me !== null;
  const role = me === null ? null : v.roles[me];
  const open = cover.open && !(result && pace.busy);
  const full = record && !(result && pace.busy);
  const clue = me !== null && open ? v.clues[me] : null;
  const canHint = active && me !== null && !hintOf(v.hints, me) && phase !== 'vote';
  const left = v.budget - searches.length;
  const current = searching ? (pace.next ?? searcher({ ...v, searches })) : null;

  const at = new Map<number, { x: Search; n: number }>();
  searches.forEach((x, n) => {
    at.set(x.cell, { x, n });
  });
  const last = searches[searches.length - 1];
  const looked = d.look === null ? null : at.get(d.look);
  const focus = !full ? null : (d.who ?? (phase === 'talk' ? (d.stance?.target ?? null) : null));

  const go = (cell: number) =>
    send(() => move('search', d.hint === null ? { cell } : { cell, hint: d.hint }));

  const press = (i: number) => {
    if (at.has(i)) set({ look: d.look === i ? null : i, cell: null });
    else if (active && searching) {
      if (d.cell === i) go(i);
      else set({ cell: i, look: null, picking: false });
    }
  };

  const hinted = (line: number) => hints.filter((h) => h.line === line);
  const solved = (line: number) => found.some((f) => inLine(line, f));
  const live = hints.filter((h) => !solved(h.line));

  const cell = (i: number): Cell => {
    const hit = at.get(i);
    const secret = open && !hit && v.beacons.includes(i);
    const drafted = d.hint !== null && inLine(d.hint, i);
    if (hit) {
      const { x, n } = hit;
      return {
        content: <Signal r={x.reading} />,
        piece: `s${n}`,
        seat: full ? x.seat : undefined,
        note: full && !searching ? String(n + 1) : undefined,
        label: full
          ? `${square(i)}, ${WORD[x.reading]}, searched by ${table.name(x.seat)} on turn ${n + 1}`
          : `${square(i)}, ${WORD[x.reading]}`,
        className: `qg-cell qg-hit qg-r${x.reading}${x === last && searching ? ' qg-last' : ''}${d.look === i || focus === x.seat ? ' qg-look' : focus !== null ? ' qg-fade' : ''}`,
        won: over && x.reading === FOUND && !!result?.winners.length,
      };
    }
    const mine = clue !== null && searching && inLine(clue, i);
    const shared = searching && live.find((h) => inLine(h.line, i));
    const near = reach(looked?.x, i);
    const cls = ['qg-cell', near, drafted ? 'qg-draft' : mine || (secret && !over) ? 'qg-mine' : '']
      .filter(Boolean)
      .join(' ');
    const notes = [square(i)];
    if (secret) notes.push('hidden beacon');
    if (mine) notes.push('in your clue');
    return {
      content: secret ? <Beacon ghost={!over} /> : undefined,
      piece: secret ? 'b' : false,
      label: notes.join(', '),
      className: cls,
      selected: active && searching ? d.cell === i : undefined,
      seat: shared && !near && !drafted && !mine ? shared.seat : undefined,
      disabled: !(active && searching),
    };
  };

  const marker = (line: number): Clue => {
    const hs = hinted(line);
    const mine = clue === line && !over;
    const who = hs.map((h) => table.name(h.seat)).join(' and ');
    return {
      content: (
        <span
          className="qg-edge"
          data-hint={hs.length ? true : undefined}
          data-mine={mine || undefined}
          data-done={(searching && hs.length > 0 && solved(line)) || undefined}
          data-draft={d.hint === line || undefined}
          style={hs.length && d.hint !== line ? { background: seatColor(hs[0].seat) } : undefined}
        >
          {edge(line)}
          {hs.length > 1 && <i style={{ background: seatColor(hs[1].seat) }} />}
        </span>
      ),
      label: `${LineName(line)}${who ? `, hint from ${who}` : ''}${mine ? ', your clue' : ''}`,
    };
  };

  const seat = (i: number): RosterSeat => {
    const h = hintOf(hints, i);
    const mineSearches = searches.filter((x) => x.seat === i);
    if (over) {
      const known = v.roles[i];
      const n = v.votes.length ? countVotes(v.votes, i) : 0;
      const knew = v.clues[i];
      const lied = !!h && !v.beacons.some((b) => inLine(h.line, b));
      const note = [
        knew !== null ? `Knew ${lineName(knew)}` : '',
        h && h.line !== knew ? `said ${lineName(h.line)}` : '',
      ]
        .filter(Boolean)
        .join(', ');
      return {
        role: known ? ROLE[known] : undefined,
        id: known ?? undefined,
        art: known ? <RoleArt role={known} /> : undefined,
        tone: known === 'guide' ? 'hold' : undefined,
        note: note && `${note[0].toUpperCase()}${note.slice(1)}${lied ? ' (false)' : ''}`,
        mark: n ? (n === 1 ? '1 vote' : `${n} votes`) : undefined,
        won: !!v.ending && !!result?.winners.includes(i),
      };
    }
    const said = h ? `Hint: ${lineName(h.line)}` : '';
    if (searching) return { note: said, now: current === i };
    const st = v.stances[i];
    const late = h && h.at >= searches.length ? `“I knew ${lineName(h.line)}”` : '';
    const got = mineSearches.filter((x) => x.reading === FOUND).length;
    const luck = got ? `Found ${got} ${got === 1 ? 'beacon' : 'beacons'}` : 'Found none';
    const spoke = [late, st ? words(st) : ''].filter(Boolean).join(' · ');
    return {
      role: spoke,
      note: full ? [luck, late ? '' : said].filter(Boolean).join(' · ') : luck,
      now: phase === 'talk' && v.speaker === i,
      done: phase === 'vote' && v.done[i] && 'voted',
    };
  };

  const name = (i: number) => (i === me ? 'you' : table.name(i));
  const guideSeat = v.roles.indexOf('guide');
  let title = `${found.length} of ${BEACONS} beacons found · ${left} ${left === 1 ? 'search' : 'searches'} left`;
  let news = last
    ? last.reading === FOUND
      ? `${table.say(last.seat, 'found', 'found')} a beacon at ${square(last.cell)}.`
      : `${table.say(last.seat, 'searched', 'searched')} ${square(last.cell)}: ${MEANS[last.reading]}.`
    : `${BEACONS} beacons are hidden. One of you knows where.`;
  if (last && searching) {
    const h = hints.find((x) => x.at === searches.length - 1 && x.seat === last.seat);
    if (h) news += ` ${table.say(h.seat, 'point', 'points')} to ${lineName(h.line)}.`;
  }
  if (judging && !over) {
    title = phase === 'talk' ? 'Discussion' : 'Vote';
    news =
      phase === 'talk'
        ? `All ${BEACONS} beacons found in ${searches.length} searches.`
        : 'Votes are secret. A tie lets the guide go.';
  }
  if (over) {
    const was =
      guideSeat < 0
        ? ''
        : guideSeat === me
          ? 'You were the guide.'
          : `${table.name(guideSeat)} was the guide.`;
    if (!v.ending) {
      title = 'Game over';
      news = 'The search stopped early.';
    } else {
      title =
        me === null
          ? 'All revealed'
          : result!.winners.includes(me)
            ? 'You win'
            : v.ending === 'lost'
              ? 'Out of searches'
              : 'You lose';
      if (v.ending === 'lost') news = `${found.length} of ${BEACONS} beacons found. ${was}`;
      else if (v.ending === 'caught')
        news = `${was} The table caught ${guideSeat === me ? 'you' : 'them'}.`;
      else if (v.accused === null) news = `${was} The vote was tied.`;
      else news = `${was} The table blamed ${name(v.accused)}.`;
    }
  }

  const ballot = phase === 'vote' && !over ? v.ballots[0]?.vote : undefined;
  const secret =
    ballot !== undefined
      ? `You voted for ${name(ballot)}.`
      : role === 'guide'
        ? searching
          ? 'You can see every beacon.'
          : 'You knew where every beacon was.'
        : clue !== null
          ? `A beacon ${searching ? 'is' : 'was'} in ${lineName(clue)}.`
          : undefined;
  const goal =
    role === 'guide'
      ? searching
        ? 'Help them find all four, then stay unnoticed.'
        : 'Keep the table from voting for you.'
      : searching
        ? 'Find all four, then spot the guide.'
        : 'Work out who knew where the beacons were.';

  if (looked) {
    const { x, n } = looked;
    const meant = x.reading === FOUND ? 'a beacon was found here' : MEANS[x.reading];
    news = full ? `Search ${n + 1}, by ${name(x.seat)}: ${meant}.` : `${square(x.cell)}: ${meant}.`;
  }

  let status = '';
  if (searching) {
    if (!active) status = `${table.name(current!)} is searching…`;
    else if (d.picking) status = 'Which line holds a beacon?';
    else if (d.cell !== null)
      status =
        d.hint !== null
          ? `Search ${square(d.cell)} and point to ${lineName(d.hint)}.`
          : `Tap ${square(d.cell)} again to search it.`;
    else
      status =
        d.hint !== null
          ? `You'll point to ${lineName(d.hint)}. Now choose a square.`
          : 'Choose a square to search.';
  } else if (phase === 'talk') {
    if (!active) status = `${table.name(v.speaker!)} is speaking…`;
    else if (d.picking) status = 'Which line did you know?';
    else
      status =
        d.who === null
          ? d.stance || d.hint !== null
            ? 'Add more, or say it.'
            : 'Pick a player to speak about, or stay quiet.'
          : `What do you make of ${table.name(d.who)}?`;
  } else if (active)
    status =
      d.who === null ? 'Who was the guide?' : `Do you think ${table.name(d.who)} is the guide?`;
  else status = now.length === 1 ? 'Waiting for 1 player…' : `Waiting for ${now.length} players…`;

  const knows = (l: number) =>
    open && (role === 'guide' ? v.beacons.some((b) => inLine(l, b)) : clue === l);
  const picker = canHint && d.picking && (
    <HintPicker value={d.hint} known={knows} onPick={(hint) => set({ hint, picking: false })} />
  );
  const hintButton = canHint && (
    <Button
      aria-pressed={d.picking || d.hint !== null}
      onClick={() => set({ picking: !d.picking, look: null })}
    >
      {d.hint === null ? 'Give a hint' : `Hint: ${lineName(d.hint)}`}
    </Button>
  );

  const said = [
    d.hint !== null ? `I knew ${lineName(d.hint)}.` : '',
    d.stance ? `I ${d.stance.kind} ${table.name(d.stance.target)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const map = (
    <div className="qg-map">
      <Grid
        columns={SIZE}
        look="framed"
        maxCell={searching ? 52 : 58}
        gap={4}
        motion="place"
        label="Map"
        className="qg-grid"
        cell={cell}
        onCell={press}
        clues={{ top: LINES.slice(SIZE).map(marker), left: LINES.slice(0, SIZE).map(marker) }}
      />
    </div>
  );

  const roster = (
    <Roster
      seat={seat}
      picked={d.who}
      onPick={
        searching || (!active && !full)
          ? undefined
          : (i) => set({ who: d.who === i ? null : i, look: null, picking: false })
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
      active={active}
      news={news}
      secret={secret}
      goal={goal}
      role={role ? ROLE[role] : null}
      art={role ? <RoleArt role={role} /> : undefined}
      tone={role === 'guide' ? 'hold' : 'accent'}
      cover={cover}
    />
  );

  if (searching)
    return (
      <Board accent="sea" width={1000} className="qg">
        <Council head={header} side={roster}>
          {map}
          <Controls className="qg-act">
            {active && (
              <>
                {picker}
                {d.cell !== null && (
                  <Button primary onClick={() => go(d.cell!)}>
                    Search {square(d.cell)}
                  </Button>
                )}
                {hintButton}
              </>
            )}
          </Controls>
        </Council>
      </Board>
    );

  return (
    <Board accent="sea" width={full ? 1000 : 680} className="qg">
      <Council head={header} side={full && map}>
        {roster}
        <Controls className="qg-act">
          {active && phase === 'talk' ? (
            <Talk
              about={d.who}
              stance={d.stance}
              onStance={(stance) => set({ stance, who: null })}
              said={said}
              onSay={(some) =>
                send(() => move('speak', some ? { stance: d.stance, hint: d.hint } : {}))
              }
              onClear={() => setD(BLANK)}
            >
              {d.who === null && (
                <>
                  {picker}
                  {hintButton}
                </>
              )}
            </Talk>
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
