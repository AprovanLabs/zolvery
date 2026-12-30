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
  type RosterTag,
  SIDE_WINS,
  type Stance,
  seatColor,
  suspectCount,
  Talk,
  useCover,
  useDraft,
  useKeys,
  usePace,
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
  HOT,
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
  WARM,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Quiet Guide',
  description:
    'Find four hidden beacons together, then work out which of you knew where they were all along.',
  seats: [4, 6],
  serverHosted: true,
  settings: { talk: discussionSetting() },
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

function Signal({ r }: { r: Reading }) {
  if (r === FOUND) return <Beacon />;
  return (
    <svg className="qg-art qg-signal" data-r={r} viewBox="0 0 48 48" aria-hidden="true">
      {r === HOT && (
        <>
          <circle className="qg-core" cx="24" cy="24" r="7" />
          <path d="M13 13a15.5 15.5 0 0 0 0 22M35 13a15.5 15.5 0 0 1 0 22M6.5 7a24 24 0 0 0 0 34M41.5 7a24 24 0 0 1 0 34" />
        </>
      )}
      {r === WARM && (
        <>
          <circle className="qg-core" cx="24" cy="24" r="5" />
          <path d="M14 15a13 13 0 0 0 0 18M34 15a13 13 0 0 1 0 18" />
        </>
      )}
      {r === COLD && <circle className="qg-hollow" cx="24" cy="24" r="6" />}
    </svg>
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
  const open = cover.open;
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
  const focus = d.who ?? (phase === 'talk' ? (d.stance?.target ?? null) : null);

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
        seat: x.seat,
        note: searching ? undefined : String(n + 1),
        label: `${square(i)}, ${WORD[x.reading]}, searched by ${table.name(x.seat)} on turn ${n + 1}`,
        className: `qg-cell qg-hit${x === last && searching ? ' qg-last' : ''}${d.look === i || focus === x.seat ? ' qg-look' : focus !== null ? ' qg-fade' : ''}`,
        won: over && x.reading === FOUND && !!result?.winners.length,
      };
    }
    const mine = clue !== null && searching && inLine(clue, i);
    const shared = searching && live.find((h) => inLine(h.line, i));
    const near = reach(looked?.x, i);
    const cls = ['qg-cell', near, drafted ? 'qg-draft' : mine ? 'qg-mine' : '']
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
    const known = open ? v.roles[i] : null;
    const h = hintOf(hints, i);
    const mineSearches = searches.filter((x) => x.seat === i);
    const tags: RosterTag[] = [];
    if (h)
      tags.push({
        text: LineName(h.line),
        tone: over && !v.beacons.some((b) => inLine(h.line, b)) ? 'bad' : undefined,
      });
    if (over && v.clues[i] !== null && v.clues[i] !== h?.line)
      tags.push({ text: `Knew ${lineName(v.clues[i]!)}` });
    if (over && v.votes.length) {
      const n = countVotes(v.votes, i);
      if (n)
        tags.push({
          text: n === 1 ? '1 vote' : `${n} votes`,
          tone: v.accused === i ? 'hold' : undefined,
        });
    }
    if (phase === 'vote' && v.ballots[0]?.vote === i)
      tags.push({ text: 'Your vote', tone: 'hold' });
    if (active && d.stance?.target === i)
      tags.push({ text: d.stance.kind === 'suspect' ? 'You suspect' : 'You trust', tone: 'draft' });
    const st = v.stances[i];
    const note: RosterSeat['note'] = mineSearches.length ? (
      <span className="qg-trail">
        {mineSearches.map((x) => (
          <Signal key={x.cell} r={x.reading} />
        ))}
        <span className="z-hidden">{mineSearches.map((x) => WORD[x.reading]).join(', ')}</span>
      </span>
    ) : searching ? (
      'Yet to search'
    ) : (
      'No searches'
    );
    if (judging && !over) {
      if (st) tags.unshift({ text: words(st), tone: st.kind === 'suspect' ? 'bad' : 'good' });
      else if (phase === 'talk' && v.done[i]) tags.unshift({ text: 'Kept quiet' });
    }
    return {
      role: known ? ROLE[known] : undefined,
      id: known ?? undefined,
      art: known ? <RoleArt role={known} /> : undefined,
      tone: over && known === 'guide' ? 'hold' : undefined,
      note,
      now: current === i || (phase === 'talk' && !over && v.speaker === i),
      done: phase === 'vote' && !over && v.done[i] && 'voted',
      heat: judging && !over ? suspectCount(v.stances, i) : 0,
      won: over && !!v.ending && !!result?.winners.includes(i),
      tags,
    };
  };

  const name = (i: number) => (i === me ? 'you' : table.name(i));
  const guideSeat = v.roles.indexOf('guide');
  let title = 'Find the beacons';
  let step: string | undefined;
  let news = last
    ? last.reading === FOUND
      ? `${table.say(last.seat, 'found', 'found')} a beacon at ${square(last.cell)}.`
      : `${WORD[last.reading]} at ${square(last.cell)}: ${MEANS[last.reading]}.`
    : `${BEACONS} beacons are hidden. One of you knows where.`;
  if (last && searching) {
    const h = hints.find((x) => x.at === searches.length - 1 && x.seat === last.seat);
    if (h) news += ` ${table.say(h.seat, 'point', 'points')} to ${lineName(h.line)}.`;
  }
  if (judging && !over) {
    title = 'Who was the guide?';
    step = phase === 'talk' ? 'Talk' : 'Vote';
    news = `All ${BEACONS} beacons found in ${searches.length} searches.`;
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

  const secret =
    role === 'guide'
      ? 'You can see every beacon.'
      : clue !== null
        ? `A beacon is in ${lineName(clue)}.`
        : undefined;
  const goal =
    role === 'guide'
      ? searching
        ? 'Help them find all four, then stay unnoticed.'
        : 'Keep the table from voting for you.'
      : searching
        ? 'Find all four, then spot the guide.'
        : 'Work out who knew where the beacons were.';

  let status = '';
  if (looked)
    status = `Search ${looked.n + 1}, by ${name(looked.x.seat)}: ${looked.x.reading === FOUND ? 'found a beacon' : `${WORD[looked.x.reading].toLowerCase()}, ${MEANS[looked.x.reading]}`}.`;
  else if (over) status = v.ending ? 'Tap a search to look back at it.' : '';
  else if (searching) {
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
          : 'Your turn. Choose a square to search.';
  } else if (phase === 'talk') {
    if (!active) status = `${table.name(v.speaker!)} is speaking…`;
    else if (d.picking) status = 'Which line did you know?';
    else
      status =
        d.who === null
          ? 'Your turn to speak. Choose a player.'
          : `What do you make of ${table.name(d.who)}?`;
  } else if (active)
    status =
      d.who === null
        ? 'Vote in secret for the player you think is the guide.'
        : `Do you think ${table.name(d.who)} is the guide?`;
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

  const controls = { status, error: error || null, className: 'qg-act' };

  const map = (
    <div className="qg-map" data-side={!searching || undefined}>
      <div className="qg-bar">
        <span
          className="qg-count"
          role="img"
          aria-label={`Beacons found: ${found.length} of ${BEACONS}`}
        >
          {Array.from({ length: BEACONS }, (_, k) => (
            <span key={k} data-on={k < found.length || undefined}>
              <Beacon />
            </span>
          ))}
        </span>
        {searching && (
          <span
            className="qg-left"
            data-low={(searching && left - (BEACONS - found.length) <= 1) || undefined}
          >
            <b>{left}</b> {left === 1 ? 'search left' : 'searches left'}
          </span>
        )}
      </div>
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
      <ul className="qg-key" aria-label="What searches mean">
        {([HOT, WARM, COLD] as Reading[]).map((r) => (
          <li key={r}>
            <Signal r={r} />
            <span>
              <b>{WORD[r]}</b> {r === HOT ? '1 away' : r === WARM ? '2 away' : '3+ away'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

  const roster = (
    <Roster
      seat={seat}
      picked={d.who}
      onPick={
        searching
          ? undefined
          : (i) => set({ who: d.who === i ? null : i, look: null, picking: false })
      }
      canPick={(i) => !(active && i === me)}
    />
  );

  const header = (
    <RoleHeader
      title={title}
      step={step}
      news={news}
      secret={over ? undefined : secret}
      goal={goal}
      role={role ? ROLE[role] : null}
      art={role ? <RoleArt role={role} /> : undefined}
      tone={role === 'guide' ? 'hold' : 'accent'}
      cover={cover}
    />
  );

  if (searching)
    return (
      <Board accent="lilac" width={1000} className="qg">
        <Council side={roster}>
          {header}
          {map}
          <Controls {...controls}>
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
    <Board accent="lilac" width={1000} className="qg">
      <Council side={map}>
        {header}
        {roster}
        <Controls {...controls}>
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
            phase === 'vote' &&
            d.who !== null && (
              <Button primary onClick={() => send(() => move('vote', d.who!))}>
                Vote for {table.name(d.who)}
              </Button>
            )
          )}
        </Controls>
      </Council>
    </Board>
  );
}
