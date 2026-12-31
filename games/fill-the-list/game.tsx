import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  entryName,
  Heading,
  Meter,
  refuse,
  Stat,
  Stats,
  ToolButton,
  TypedAnswer,
  typedKey,
  typedText,
  useDraft,
  useSend,
  type ViewProps,
} from 'zolvery';
import { judge, type List, MISSES, readList } from './list';
import './style.css';

// `pnpm puzzles fill-the-list` writes one list per file to data/<n>.json.
const LISTS = 157;

interface State {
  list: List;
  found: number[];
  misses: string[];
  last: { kind: 'hit' | 'close' | 'miss'; text: string } | null;
  done: boolean;
}

interface Seen {
  title: string;
  topic: string;
  note: string;
  ranked: boolean;
  rows: { name: string; fact: string; found: boolean }[];
  found: number;
  misses: number;
  last: State['last'];
  done: boolean;
}

export const game = defineGame({
  name: 'Fill the List',
  description: 'Name as many items on the list as you can before you miss three times.',
  daily: { optional: true, attempts: 1, distinct: LISTS },
  data: ({ daily, day, keys, random }) =>
    daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
  setup: ({ content }): State => ({
    list: readList(content),
    found: [],
    misses: [],
    last: null,
    done: false,
  }),
  moves: {
    guess(s, said: string) {
      const text = typedText(said);
      if (!text) refuse('Type an answer');
      const j = judge(s.list, text, s.found);
      if (j.kind === 'hit') {
        const name = entryName(s.list.items[j.i]);
        if (s.found.includes(j.i)) refuse(`${name} is already on the list`);
        s.found.push(j.i);
        s.last = { kind: 'hit', text: name };
        if (s.found.length === s.list.items.length) s.done = true;
      } else if (j.kind === 'close') {
        s.last = { kind: 'close', text: entryName(s.list.close![j.i]) };
      } else {
        if (s.misses.some((m) => typedKey(m) === typedKey(text)))
          refuse(`You already tried "${text}"`);
        s.misses.push(text);
        s.last = { kind: 'miss', text };
        if (s.misses.length >= MISSES) s.done = true;
      }
    },
    finish(s) {
      s.done = true;
      s.last = null;
    },
  },
  view(s): Seen {
    const l = s.list;
    return {
      title: l.title,
      topic: l.topic,
      note: l.note ?? '',
      ranked: !!l.ranked,
      rows: l.items.map((e, i) => {
        const found = s.found.includes(i);
        const open = found || s.done;
        return {
          name: open ? entryName(e) : '',
          fact: open || l.clues ? (l.facts?.[i] ?? '') : '',
          found,
        };
      }),
      found: s.found.length,
      misses: s.misses.length,
      last: s.last,
      done: s.done,
    };
  },
  end: (s) => {
    if (!s.done) return null;
    const n = s.found.length;
    const all = s.list.items.length;
    return { winners: n === all ? [0] : [], label: `Named ${n} of ${all}` };
  },
  bot(v, { content }) {
    const i = v.rows.findIndex((r) => !r.found);
    return i < 0 ? ['finish'] : ['guess', entryName(readList(content).items[i])];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => s.found.length,
    },
  },
});

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const send = useSend();
  const [asking, setAsking] = useDraft(false);
  const all = s.rows.length;

  let status = 'Name anything on the list, in any order.';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (s.done) {
    status =
      s.found === all
        ? 'You filled the whole list!'
        : `${s.misses >= MISSES ? 'Three misses. ' : ''}You named ${s.found} of ${all}.`;
    if (s.found === all) tone = 'good';
  } else if (asking) {
    status = 'Stop and see the rest of the list?';
    tone = 'hold';
  } else if (s.last?.kind === 'hit') {
    status = `${s.last.text} is on the list!`;
    tone = 'good';
  } else if (s.last?.kind === 'close') {
    status = `Close! ${s.last.text} just misses the list. No penalty.`;
    tone = 'hold';
  } else if (s.last) {
    status = `"${s.last.text}" isn't on the list.`;
    tone = 'bad';
  }

  return (
    <Board accent="leaf" width={520} className="filllist">
      <Stats>
        <Stat label="Named" value={`${s.found}/${all}`} />
        <Stat
          label="Misses left"
          value={<Meter label="Misses left" hideLabel value={MISSES - s.misses} max={MISSES} />}
        />
      </Stats>
      <div className="fl-top">
        <Heading kicker={s.topic}>{s.title}</Heading>
        {s.note && <p className="fl-note">{s.note}</p>}
      </div>
      {live && (
        <TypedAnswer
          label="Your answer"
          placeholder="Type an answer"
          onAnswer={(t) => {
            setAsking(false);
            return move('guess', t);
          }}
        />
      )}
      <Controls status={status} tone={tone} className="fl-status" />
      <ol className="fl-list z-grow" aria-label="The list" data-two={all > 8 || undefined}>
        {s.rows.map((r, i) => (
          <li
            key={i}
            data-state={r.found ? 'found' : s.done ? 'missed' : 'open'}
            className={r.found && s.last?.text === r.name && !s.done ? 'z-bump' : undefined}
          >
            <i aria-hidden={!s.ranked}>{s.ranked ? i + 1 : r.found ? '✓' : ''}</i>
            <span>
              {r.name ? <b>{r.name}</b> : <span className="fl-blank">Not found yet</span>}
              {r.fact && <small>{r.fact}</small>}
            </span>
          </li>
        ))}
      </ol>
      {live && (
        <Controls>
          {asking ? (
            <>
              <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>
              <Button primary onClick={() => send(() => move('finish'))}>
                Show answers
              </Button>
            </>
          ) : (
            <ToolButton onClick={() => setAsking(true)}>Give up</ToolButton>
          )}
        </Controls>
      )}
    </Board>
  );
}
