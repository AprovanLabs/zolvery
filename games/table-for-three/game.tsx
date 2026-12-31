import { type KeyboardEvent, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  DIFFICULTY,
  dayNumber,
  defineGame,
  Meter,
  refuse,
  type Strength,
  ToolButton,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { misplaced, parse, type Table } from './seating';
import './style.css';

// `pnpm puzzles table-for-three` generates these into data/<level>/<n>.json.
export const PER_FILE = 50;
const DAILY = 400;
const todays = (day: string) => dayNumber(day) % DAILY;
export const TRIES = 4;

interface Seen {
  hosts: string[];
  /** Guests each table seats. */
  size: number;
  guests: string[];
  /** The latest seating tried. */
  seats: string[][];
  /** Guests confirmed at their tables. */
  sure: string[];
  tries: number;
  /** Guests misplaced in the latest try. */
  off: number;
  level: Strength | null;
  /** The phrases at each table, shown once the game is over. */
  phrases: string[][] | null;
}
interface State extends Omit<Seen, 'phrases'> {
  tables: Table[];
  won: boolean;
}

const over = (s: State) => s.won || s.tries >= TRIES;
const keyOf = (seats: string[][]) => seats.map((l) => l.slice().sort().join(' ')).join(';');
const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'}`;

export const game = defineGame({
  name: 'Table for Three',
  description: 'Seat each word with the host it pairs with, like SUN and FLOWER.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: DAILY,
  },
  data: ({ daily, day, settings, keys, random }) =>
    daily
      ? `medium/${Math.floor(todays(day) / PER_FILE)}`
      : random.pick(keys.filter((k) => k.startsWith(`${settings.level}/`))),
  setup: ({ content, settings, random, daily, day }): State => {
    // Uploaded content is one plan. A data file holds several.
    const given = !Array.isArray(content);
    const level = given || daily ? null : (settings.level as Strength);
    const plan = given
      ? content
      : daily
        ? content[todays(day) % PER_FILE]
        : random.pick<string>(content);
    const tables = parse(plan);
    return {
      hosts: tables.map((t) => t.host),
      size: tables[0].guests.length,
      guests: random.shuffle(tables.flatMap((t) => t.guests)),
      seats: tables.map(() => []),
      sure: [],
      tries: 0,
      off: 0,
      level,
      tables,
      won: false,
    };
  },
  moves: {
    seat(s, seats: string[][]) {
      if (
        !Array.isArray(seats) ||
        seats.length !== s.hosts.length ||
        seats.some((l) => !Array.isArray(l) || l.length !== s.size)
      ) {
        refuse(`Seat ${s.size} guests at each table`);
      }
      const all = seats.flat();
      if (new Set(all).size !== all.length || all.some((g) => !s.guests.includes(g))) {
        refuse('Seat every guest once');
      }
      if (s.sure.some((g) => !seats[s.tables.findIndex((t) => t.guests.includes(g))].includes(g))) {
        refuse('Leave confirmed guests where they are');
      }
      if (s.tries && keyOf(seats) === keyOf(s.seats)) refuse('Move some guests first');
      s.seats = seats.map((l) => l.slice());
      s.tries++;
      s.off = misplaced(s.tables, seats);
      s.won = s.off === 0;
      // Later misses confirm the guests already in the right place.
      if (!s.won && s.tries >= (s.level === 'easy' ? 1 : 2)) {
        s.sure = seats.flatMap((l, t) => l.filter((g) => s.tables[t].guests.includes(g)));
      }
    },
  },
  view: (s): Seen => {
    const { tables, won: _, ...seen } = s;
    return { ...seen, phrases: over(s) ? tables.map((t) => t.phrases) : null };
  },
  end: (s) => {
    if (s.won) return { winners: [0], label: `Seated in ${tries(s.tries)}` };
    return over(s) ? { winners: [], label: 'Out of tries' } : null;
  },
  bot: (v, { content }) => {
    const text = Array.isArray(content)
      ? content.find(
          (l: string) =>
            l.startsWith(`${v.hosts[0]}:`) &&
            parse(l).every(
              (t, i) => t.host === v.hosts[i] && t.guests.every((g) => v.guests.includes(g)),
            ),
        )
      : content;
    return text ? ['seat', parse(text).map((t) => t.guests)] : null;
  },
  boards: {
    today: {
      title: 'Fewest tries',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.daily && f.won,
      score: (s) => s.tries,
      tiebreak: 'time',
    },
  },
});

const NAMES: Record<Strength, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const up = (w: string) => w.toUpperCase();

/** A phrase with its host picked out. */
function Phrase({ host, phrase }: { host: string; phrase: string }) {
  const parts = phrase.split(' ');
  const first = parts.length === 2 ? parts[0] === host : phrase.startsWith(host);
  const gap = parts.length === 2 ? ' ' : '';
  const rest = first
    ? phrase.slice(host.length + gap.length)
    : phrase.slice(0, -host.length - gap.length);
  return first ? (
    <span>
      <b>{up(host)}</b>
      {gap}
      {up(rest)}
    </span>
  ) : (
    <span>
      {up(rest)}
      {gap}
      <b>{up(host)}</b>
    </span>
  );
}

/** Marks long words so they are set smaller. */
const long = (w: string) => (w.length > 8 ? 'more' : w.length > 6 ? 'some' : undefined);

export default function View(props: ViewProps<typeof game>) {
  return <Room key={props.state.guests.join()} {...props} />;
}

function Room({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const send = useSend();
  useKeepFocus(live && s.tries);
  const [draft, setPlan] = useState<{ seats: string[][]; past: string[][][]; tries: number }>({
    seats: s.seats,
    past: [],
    tries: s.tries,
  });
  // Each check starts over from the seating it judged.
  const plan = draft.tries === s.tries ? draft : { seats: s.seats, past: [], tries: s.tries };
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Several keys can arrive before the next render.
  const now = useRef({ plan, active, typed });
  now.current = { plan, active, typed };

  const sure = new Set(s.sure);
  const seats = plan.seats;
  const waiting = s.guests.filter((g) => !seats.some((l) => l.includes(g)));
  const full = (l: string[]) => l.length >= s.size;
  const openFrom = (list: string[][], t: number) => {
    for (let k = 0; k < list.length; k++) {
      const i = (t + k) % list.length;
      if (!full(list[i])) return i;
    }
    return t;
  };
  const table = openFrom(seats, active);

  const aim = (t: number) => {
    now.current.active = t;
    setActive(t);
  };
  const spell = (t: string) => {
    now.current.typed = t;
    setTyped(t);
  };
  const change = (next: string[][]) => {
    const p = {
      seats: next,
      past: [...now.current.plan.past.slice(-50), now.current.plan.seats],
      tries: s.tries,
    };
    now.current.plan = p;
    setPlan(p);
    setError(null);
    spell('');
  };
  const seat = (g: string) => {
    const list = now.current.plan.seats;
    const t = openFrom(list, now.current.active);
    if (full(list[t])) return;
    const next = list.map((l, i) => (i === t ? [...l, g] : l));
    change(next);
    aim(openFrom(next, t));
  };
  const unseat = (g: string, t: number) => {
    if (sure.has(g)) return;
    change(now.current.plan.seats.map((l, i) => (i === t ? l.filter((x) => x !== g) : l)));
    aim(t);
  };
  const undo = () => {
    const { past } = now.current.plan;
    const back = past[past.length - 1];
    if (!back) return;
    const p = { seats: back, past: past.slice(0, -1), tries: s.tries };
    now.current.plan = p;
    setPlan(p);
    setError(null);
  };
  const canUndo = plan.past.length > 0;
  const same = s.tries > 0 && keyOf(seats) === keyOf(s.seats);
  const ready = live && !waiting.length && !same;
  const submit = () => {
    const list = now.current.plan.seats;
    if (!list.every(full)) return setError('Seat every guest first.');
    if (s.tries && keyOf(list) === keyOf(s.seats)) return setError('Move some guests first.');
    send(() => move('seat', list));
  };
  const matches = (t: string) =>
    s.guests.filter((g) => g.startsWith(t) && !now.current.plan.seats.some((l) => l.includes(g)));

  useKeys(
    live
      ? (k) => {
          const { plan: p, typed: t } = now.current;
          const at = openFrom(p.seats, now.current.active);
          if (/^[1-3]$/.test(k)) aim(Number(k) - 1);
          else if (k === 'ArrowRight' || k === 'ArrowDown') aim(openFrom(p.seats, (at + 1) % 3));
          else if (k === 'ArrowLeft' || k === 'ArrowUp') {
            const i = [2, 1].map((d) => (at + d) % 3).find((j) => !full(p.seats[j]));
            if (i !== undefined) aim(i);
          } else if (k === 'Enter') {
            if (t) seat(matches(t)[0]);
            else submit();
          } else if (k === 'Escape') spell('');
          else if (k === 'Backspace') {
            if (t) spell(t.slice(0, -1));
            else undo();
          } else if (/^[a-zA-Z]$/.test(k)) {
            // Typing takes over from the last button pressed, so Enter checks the seats.
            (document.activeElement as HTMLElement | null)?.blur();
            let next = t + k.toLowerCase();
            let m = matches(next);
            if (!m.length) {
              next = k.toLowerCase();
              m = matches(next);
            }
            if (!m.length) {
              spell('');
              setError(`No waiting guest starts with ${up(next)}.`);
            } else if (m.length === 1) seat(m[0]);
            else {
              setError(null);
              spell(next);
            }
          } else return false;
          return true;
        }
      : undefined,
  );

  const left = TRIES - s.tries;
  // Enter checks a full seating even when a seated guest has focus.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !live || !now.current.plan.seats.every(full)) return;
    e.preventDefault();
    if (!e.repeat) submit();
  };

  let status = `Tap words that pair with ${up(s.hosts[table])}, like SUN and FLOWER.`;
  if (seats.some((l) => l.length)) status = `Tap words that pair with ${up(s.hosts[table])}.`;
  if (s.tries) status = `${s.off} guests were at the wrong table.`;
  if (typed) status = `${up(typed)}… Keep typing.`;
  else if (same) {
    status = `${s.off} guests are at the wrong table. ${left === 1 ? 'One try left.' : `${left} tries left.`}`;
  } else if (!waiting.length) status = 'Everyone has a seat.';

  return (
    <Board accent="clay" width={720} className="seating">
      <div className="s-head">
        <span>{s.level ? NAMES[s.level] : 'Today'}</span>
        <Meter label="Tries left" value={left} max={TRIES} />
      </div>
      <div className="s-room z-grow">
        <div className="s-tables">
          {s.hosts.map((h, t) => {
            const on = live && t === table && waiting.length > 0;
            return (
              <section
                key={h}
                className="s-table"
                data-miss={(same && live && s.tries) || undefined}
                aria-label={`${up(h)} table`}
                data-on={on || undefined}
                data-done={s.phrases ? (result?.winners.length ? 'won' : 'lost') : undefined}
              >
                <button
                  type="button"
                  className="s-host"
                  data-long={long(h)}
                  aria-pressed={live ? on : undefined}
                  aria-label={`Seat guests with ${up(h)}`}
                  disabled={!live || full(seats[t])}
                  onClick={() => aim(t)}
                >
                  {up(h)}
                </button>
                <div className="s-seats">
                  {s.phrases
                    ? s.phrases[t].map((p) => (
                        <div key={p} className="s-seat s-phrase z-appear" data-long={long(p)}>
                          <Phrase host={h} phrase={p} />
                        </div>
                      ))
                    : Array.from({ length: s.size }, (_, i) => {
                        const g = seats[t][i];
                        if (!g) {
                          return (
                            <button
                              key={i}
                              type="button"
                              className="s-seat"
                              data-empty
                              tabIndex={-1}
                              aria-label={`Empty seat with ${up(h)}`}
                              disabled={!live}
                              onClick={() => aim(t)}
                            />
                          );
                        }
                        return (
                          <button
                            key={g}
                            type="button"
                            className="s-seat z-appear"
                            data-long={long(g)}
                            data-sure={sure.has(g) || undefined}
                            aria-label={`${up(g)}, ${sure.has(g) ? 'confirmed' : 'seated'}`}
                            disabled={!live || sure.has(g)}
                            onClick={() => unseat(g, t)}
                            onKeyDown={onKeyDown}
                          >
                            {up(g)}
                          </button>
                        );
                      })}
                </div>
              </section>
            );
          })}
        </div>
        {live && (
          <section className="s-waiting" aria-label="Waiting guests">
            {s.guests.map((g) => {
              const here = waiting.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  className="s-guest"
                  data-gone={!here || undefined}
                  data-match={(here && typed && g.startsWith(typed)) || undefined}
                  aria-hidden={!here || undefined}
                  disabled={!here}
                  onClick={() => seat(g)}
                >
                  {up(g)}
                </button>
              );
            })}
          </section>
        )}
      </div>
      <Controls
        status={
          live
            ? status
            : s.phrases && !result?.winners.length
              ? 'Here is where everyone belonged.'
              : null
        }
        tone={live && same && !typed ? 'bad' : undefined}
        error={live ? error : null}
      >
        {live && (
          <>
            <ToolButton tool="undo" onClick={undo} disabled={!canUndo} />
            <ToolButton
              tool="clear"
              disabled={!seats.some((l) => l.some((g) => !sure.has(g)))}
              onClick={() => {
                change(seats.map((l) => l.filter((g) => sure.has(g))));
                aim(0);
              }}
            />
            <Button primary disabled={!ready} onClick={submit}>
              Check seats
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
