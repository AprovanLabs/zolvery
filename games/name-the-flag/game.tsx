import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  HintButton,
  Meter,
  Row,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useData,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  CONTINENTS,
  DAYS,
  type Flag,
  HINT_COST,
  named,
  PER_FILE,
  plain,
  ROUNDS,
  readFlags,
  suggest,
  TRIES,
  worth,
} from './flags';
import './style.css';

interface Done {
  points: number;
  misses: string[];
  won: boolean;
}

interface State {
  flags: Flag[];
  at: number;
  misses: string[];
  hinted: boolean;
  done: Done[];
}

interface Seen {
  at: number;
  art: string;
  next: string | null;
  misses: string[];
  hint: string | null;
  done: (Done & { name: string; region: string; art: string })[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);

function finish(s: State, won: boolean) {
  s.done.push({ points: won ? worth(s.misses.length, s.hinted) : 0, misses: s.misses, won });
}

export const game = defineGame({
  name: 'Name the Flag',
  description: 'Name the country behind each of five flags, with a hint about its region.',
  settings: {
    continent: {
      type: 'choice',
      label: 'Part of the world',
      options: [
        { value: 'mixed', label: 'Everywhere' },
        ...Object.keys(CONTINENTS).map((value) => ({ value, label: CONTINENTS[value] })),
      ],
      default: 'mixed',
    },
  },
  daily: { optional: true, attempts: 1, distinct: DAYS },
  data: ({ daily, day, settings, keys, random }) => {
    if (daily) return `days/${Math.floor((dayNumber(day) % DAYS) / PER_FILE)}`;
    const only = `continents/${settings.continent}`;
    return keys.includes(only) ? only : random.pick(keys.filter((k) => k.startsWith('days/')));
  },
  setup: ({ content, random, daily, day }): State => ({
    flags: readFlags(content, random, daily, dayNumber(day) % DAYS),
    at: 0,
    misses: [],
    hinted: false,
    done: [],
  }),
  moves: {
    guess(s, typed: string) {
      if (s.done.length > s.at) refuse('This flag is done');
      if (typeof typed !== 'string' || !typed.trim() || typed.length > 60) refuse('Type a country');
      const f = s.flags[s.at];
      const meant = named(typed);
      if (plain(typed) === plain(f.name) || meant.some((c) => c.code === f.code)) {
        finish(s, true);
        return;
      }
      if (!meant.length) refuse("That country isn't on the list");
      const name = meant[0].name;
      if (s.misses.includes(name)) refuse(`You already tried ${name}`);
      s.misses.push(name);
      if (s.misses.length >= TRIES) finish(s, false);
    },
    hint(s) {
      if (s.done.length > s.at) refuse('This flag is done');
      if (s.hinted) refuse('You already have the hint');
      s.hinted = true;
    },
    pass(s) {
      if (s.done.length > s.at) refuse('This flag is done');
      finish(s, false);
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Finish this flag first');
      if (s.at >= ROUNDS - 1) refuse('That was the last flag');
      s.at++;
      s.misses = [];
      s.hinted = false;
    },
  },
  view(s): Seen {
    const f = s.flags[s.at];
    return {
      at: s.at,
      art: f.art,
      next: s.flags[s.at + 1]?.art ?? null,
      misses: s.misses,
      hint: s.hinted ? f.region : null,
      done: s.done.map((d, k) => {
        const { name, region, art } = s.flags[k];
        return { ...d, name, region, art };
      }),
    };
  },
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content }) {
    if (v.done.length > v.at) return ['next'];
    const f = [content].flat(2).find((x: Flag) => x?.art === v.art);
    return f ? ['guess', f.name] : ['pass'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.done),
    },
  },
});

function Picture({ art, label, small }: { art: string; label: string; small?: boolean }) {
  const src = useData<string>(`art/${art}`);
  return (
    <span className={small ? 'f-flag f-small' : 'f-flag z-grow'} aria-busy={!src || undefined}>
      {src && <img key={art} className="z-appear" src={src} alt={label} draggable={false} />}
    </span>
  );
}

function Ask({
  misses,
  focus,
  onGuess,
}: {
  misses: string[];
  focus: boolean;
  onGuess: (name: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const [pick, setPick] = useState(0);
  const [error, setError] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const options = suggest(typed, 8)
    .filter((c) => !misses.includes(c.name))
    .slice(0, 4);
  useEffect(() => {
    // Phones keep their keyboard down until asked.
    if (focus && matchMedia('(pointer: fine)').matches)
      input.current?.focus({ preventScroll: true });
  }, [focus]);
  const go = (name: string) => {
    onGuess(name);
    setTyped('');
    setPick(0);
    setError(false);
    input.current?.focus({ preventScroll: true });
  };
  const submit = () => {
    if (!typed.trim()) return;
    const exact = named(typed);
    if (pick === 0 && exact.length > 1) go(typed);
    else if (options[pick]) go(options[pick].name);
    else if (exact.length) go(typed);
    else setError(true);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = options.length;
      if (n) setPick((pick + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Escape') setTyped('');
  };
  return (
    <form
      className="f-ask"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="f-entry">
        <input
          ref={input}
          className={error ? 'z-shake' : undefined}
          role="combobox"
          aria-label="Country"
          aria-expanded={options.length > 0}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={options[pick] ? `${id}-${pick}` : undefined}
          aria-invalid={error || undefined}
          placeholder="Type a country"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={50}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setPick(0);
            setError(false);
          }}
          onKeyDown={key}
        />
        <Button primary type="submit" disabled={!typed.trim()}>
          Guess
        </Button>
      </div>
      <div className="f-options" id={id} role="listbox" aria-label="Matching countries">
        {options.map((c, i) => (
          <div
            key={c.code}
            id={`${id}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === pick}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => go(c.name)}
            onKeyDown={(e) => e.key === 'Enter' && go(c.name)}
          >
            {c.name}
          </div>
        ))}
        {error && <span className="z-muted">No country by that name.</span>}
      </div>
    </form>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const done = s.done[s.at];
  const asking = live && !done;
  useData(done && !result && s.next ? `art/${s.next}` : null);
  const next = () => send(() => move('next'));
  useKeepFocus(live && !!done && seq);
  useKeys(
    live && done
      ? (k) => {
          if (k !== 'Enter') return;
          next();
          return true;
        }
      : undefined,
  );

  if (result)
    return (
      <Board accent="stone" width={480} className="flags">
        <ol className="f-recap">
          {s.done.map((d) => (
            <li key={d.art} data-won={d.won || undefined}>
              <Picture art={d.art} label={`Flag of ${d.name}`} small />
              <span>
                <b>{d.name}</b>
                <small>{d.region}</small>
              </span>
              <Badge tone={d.won ? 'good' : 'bad'}>{d.won ? `+${d.points}` : 'Missed'}</Badge>
            </li>
          ))}
        </ol>
      </Board>
    );

  const left = TRIES - s.misses.length;
  return (
    <Board accent="stone" width={480} className="flags">
      <Stats>
        <Stat label="Flag" value={`${s.at + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <Picture art={s.art} label={done ? `Flag of ${done.name}` : `Mystery flag ${s.at + 1}`} />
      <div className="f-below">
        {done ? (
          <>
            <div key={s.at} className="z-rise">
              <Heading kicker={done.region}>{done.name}</Heading>
            </div>
            <Controls
              status={done.won ? `Correct! +${done.points}` : 'Not this time. +0'}
              tone={done.won ? 'good' : 'bad'}
            >
              {live && (
                <Button primary onClick={next}>
                  Next flag
                </Button>
              )}
            </Controls>
          </>
        ) : (
          <>
            <Row className="f-clues">
              <Meter label="Tries left" value={left} max={TRIES} />
              {s.hint && <Badge tone="hold">{s.hint}</Badge>}
              {s.misses.map((m) => (
                <Badge key={m} struck>
                  {m}
                </Badge>
              ))}
            </Row>
            {asking && (
              <Ask
                key={s.at}
                misses={s.misses}
                focus={s.at > 0}
                onGuess={(n) => send(() => move('guess', n))}
              />
            )}
            <Controls>
              {asking && <ToolButton tool="skip" onClick={() => send(() => move('pass'))} />}
              {asking && !s.hint && (
                <HintButton onClick={() => send(() => move('hint'))}>
                  {`Show region for ${HINT_COST}`}
                </HintButton>
              )}
            </Controls>
          </>
        )}
      </div>
    </Board>
  );
}
