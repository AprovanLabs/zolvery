import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  LetterRack,
  Meter,
  Panel,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useDraft,
  useSend,
  useSpelling,
  type ViewProps,
} from 'zolvery';
import { CENTER, type Hunt, parse, points, problem, rackFor, SHORTEST, SIZE, total } from './hunt';
import './style.css';

// data/<n>.json holds one puzzle each.
export const PUZZLES = 240;

interface State {
  hunt: Hunt;
  rack: string;
  found: string[];
  /** The latest try that wasn't in the word list. */
  nope: string;
  done: boolean;
}

interface Seen {
  nope: string;
  rack: string;
  goal: number;
  found: string[];
  count: number;
  /** Everyday words left unfound, shown at the end. */
  missed: string[] | null;
}

const count = (h: Hunt) => h.common.length + h.rare.length;
const accepts = (h: Hunt, w: string) => h.common.includes(w) || h.rare.includes(w);
const unknown = (w: string) => `${w.toUpperCase()} isn't in the word list`;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'All Nine Letters',
  description: 'Find as many words as you can in nine letters, always using the center one.',
  daily: { optional: true, attempts: 1, distinct: PUZZLES },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content, random }): State => {
    const hunt = parse(content);
    return { hunt, rack: rackFor(hunt, random), found: [], nope: '', done: false };
  },
  moves: {
    play(s, word: string) {
      const why = problem(s.rack, s.found, word);
      if (why) refuse(why);
      // Kept in state so the view can explain it beside the letters.
      if (!accepts(s.hunt, word)) {
        if (s.nope === word) refuse(unknown(word));
        s.nope = word;
        return;
      }
      s.nope = '';
      s.found.push(word);
      if (s.found.length === count(s.hunt)) s.done = true;
    },
    finish(s) {
      if (!s.found.length) refuse('Find a word first');
      s.done = true;
    },
  },
  view: (s): Seen => ({
    nope: s.nope,
    rack: s.rack,
    goal: s.hunt.goal,
    found: s.found,
    count: count(s.hunt),
    missed: s.done ? s.hunt.common.filter((w) => !s.found.includes(w)) : null,
  }),
  end: (s) => {
    if (!s.done) return null;
    const score = total(s.found);
    return { winners: score >= s.hunt.goal ? [0] : [], label: `Scored ${pts(score)}` };
  },
  bot: (v, { content }) => {
    const hunt = parse(content);
    const next = hunt.common.find((w) => !v.found.includes(w));
    return next && total(v.found) < v.goal ? ['play', next] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.found),
    },
  },
});

const up = (w: string) => w.toUpperCase();

/** Keeps the center letter in the middle however the rest are shuffled. */
function pinned(order: number[]) {
  const o = order.filter((i) => i !== CENTER);
  o.splice(CENTER, 0, CENTER);
  return o;
}

const isOrder = (o: unknown): o is number[] =>
  Array.isArray(o) &&
  o.length === SIZE &&
  Array.from({ length: SIZE }, (_, i) => i).every((i) => o.includes(i));

/** Another order of the letters around the center. */
function mixed(rack: string, order: number[]) {
  const spelt = (o: number[]) => o.map((i) => rack[i]).join('');
  let o = order;
  for (let tries = 0; tries < 8 && spelt(o) === spelt(order); tries++) {
    o = order.slice();
    for (let i = o.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [o[i], o[j]] = [o[j], o[i]];
    }
    o = pinned(o);
  }
  return o;
}

function Words({ words, label, last }: { words: string[]; label: string; last?: string }) {
  return (
    <ul className="n-words" aria-label={label}>
      {words.map((w) => (
        <li key={w} className={w === last ? 'z-appear' : undefined}>
          <Badge tone={w.length === SIZE ? 'accent' : w === last ? 'soft' : undefined}>
            {up(w)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const send = useSend();
  const [local, setError] = useState('');
  const [shakes, setShakes] = useState(0);
  const [asking, setAsking] = useDraft(false);
  const score = total(s.found);
  const met = score >= s.goal;
  const center = up(s.rack[CENTER]);

  const fail = (why: string) => {
    setError(why);
    setShakes((n) => n + 1);
  };
  const submit = (word: string) => {
    const why = problem(s.rack, s.found, word) ?? (word === s.nope ? unknown(word) : null);
    if (why) return fail(why);
    send(() => move('play', word));
  };
  const spelling = useSpelling(s.rack, {
    listen: live,
    onEnter: submit,
    onEdit: () => {
      setError('');
      setAsking(false);
    },
    onMiss: (l) => fail(`No ${l} left to use`),
  });
  // The order is shared with mini mode and voice.
  const [kept, keep] = useDraft<number[] | null>(null, 'rack', 'order');
  const order = pinned(isOrder(kept) ? kept : spelling.order);
  const shuffle = () => {
    setError('');
    setAsking(false);
    keep(mixed(s.rack, order));
  };
  // A found word clears the letters. An unknown one stays for fixing.
  const seen = useRef(s.found.length);
  const latest = useRef(spelling);
  latest.current = spelling;
  useEffect(() => {
    if (s.found.length !== seen.current) latest.current.clear();
    else if (s.nope && latest.current.word === s.nope) setShakes((n) => n + 1);
    seen.current = s.found.length;
  }, [seq, s.found.length, s.nope]);
  const error = local || (s.nope && spelling.word === s.nope ? unknown(s.nope) : '');
  const { word } = spelling;
  const last = s.found[s.found.length - 1];

  const finish = () => {
    setError('');
    spelling.clear();
    if (!met && !asking) return setAsking(true);
    send(() => move('finish'));
  };

  let status = `Make words of four letters or more, each with ${center}.`;
  let tone: 'good' | 'hold' | undefined;
  if (s.missed) {
    status = !s.missed.length
      ? 'You found every everyday word!'
      : met
        ? 'You reached the goal. Well played!'
        : `${pts(s.goal - score)} short of the goal.`;
  } else if (asking) {
    status = `Finish now with ${pts(score)}?`;
    tone = 'hold';
  } else if (word) {
    status =
      word.length < SHORTEST
        ? 'Words need four letters or more.'
        : !word.includes(s.rack[CENTER])
          ? `Add the center letter, ${center}.`
          : `Worth ${pts(points(word))}.`;
  } else if (last) {
    tone = 'good';
    status =
      last.length === SIZE
        ? `All nine letters! ${up(last)} scores ${points(last)}.`
        : `${up(last)} scores ${points(last)}.`;
  }

  const newest = s.found.slice().reverse();
  return (
    <Board accent="sky" width={480} className="nine">
      <Stats>
        <Stat label="Score" value={score} tone={met ? 'good' : undefined} />
        <Stat label="Words" value={`${s.found.length}/${s.count}`} />
      </Stats>
      <Meter
        bar
        label={met ? 'Goal reached' : 'Goal'}
        value={Math.min(score, s.goal)}
        max={s.goal}
        tone={met ? 'good' : undefined}
      />
      {live ? (
        <LetterRack
          className="n-rack"
          spelling={{ ...spelling, order, shuffle }}
          tone={error ? 'bad' : undefined}
          shake={shakes}
        />
      ) : (
        !s.missed && <LetterRack className="n-rack" letters={s.rack} />
      )}
      <Controls status={status} tone={tone} error={live && error ? error : null}>
        {live &&
          (asking ? (
            <>
              <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>
              <Button primary onClick={finish}>
                Finish with {score}
              </Button>
            </>
          ) : (
            <>
              <ToolButton onClick={shuffle}>Shuffle</ToolButton>
              <ToolButton disabled={!s.found.length} onClick={finish}>
                Finish
              </ToolButton>
              <Button primary disabled={!word} onClick={spelling.enter}>
                Enter
              </Button>
            </>
          ))}
      </Controls>
      {s.missed ? (
        <>
          <Panel title="You found">
            <Words
              words={s.found.slice().sort((a, b) => b.length - a.length)}
              label="Found words"
            />
          </Panel>
          {s.missed.length > 0 && (
            <Panel title="Words you missed" className="n-missed">
              <Words words={s.missed} label="Missed words" />
            </Panel>
          )}
        </>
      ) : (
        newest.length > 0 && (
          <div className="n-found">
            <Words words={newest} label="Found words" last={last} />
          </div>
        )
      )}
    </Board>
  );
}
