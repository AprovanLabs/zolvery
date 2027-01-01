import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  Heading,
  readText,
  refuse,
  Text,
  ToolButton,
  useDraft,
  useSend,
  type ViewProps,
} from 'zolvery';
import { entryOf, indexFor, promptOf, readRhymes, rhymeCount, rhymesAt, rhymesFor } from './rhymes';
import {
  advice,
  compose,
  type Draft,
  decompose,
  idea,
  LIMITS,
  LINES,
  type Line,
  LONGEST,
  lineProblem,
  lineText,
  MARKS,
  poemProblem,
  samePoem,
  settle,
  toggleMark,
  typedOf,
} from './verse';
import './style.css';

interface State {
  endings: string[];
  scheme: string;
  examples: string[][];
  poem: string[] | null;
  daily: boolean;
  /** Where this player's ideas start. */
  spark: number;
}

const SPARE = [
  'I never learned to write of',
  'and still I dream about',
  'so here I am composing',
  'and blaming it on',
];

export const game = defineGame({
  name: 'Stolen Rhymes',
  description: 'Everyone gets the same four line endings. Write the poem that leads up to them.',
  seats: 1,
  daily: {
    content: ({ day }) => rhymesFor(day),
    // Counted in days, and each set lasts a week.
    distinct: rhymeCount * 7,
  },
  setup: ({ content, daily, day, random, personal }): State => {
    const week = readRhymes(content);
    // Practice uses another week's endings, so it never rehearses this week's.
    const pick = daily
      ? week
      : rhymesAt((indexFor(day) + random.int(1, rhymeCount - 1)) % rhymeCount);
    return { ...pick, poem: null, daily, spark: personal.int(0, 99) };
  },
  moves: {
    submit(s, typed: string[]) {
      const why = poemProblem(typed, s.endings);
      if (why) refuse(why.at >= 0 ? `Line ${why.at + 1}: ${why.why}` : why.why);
      const poem = s.endings.map((e, i) => {
        const l = compose(typed[i], e);
        return lineText({ ...l, lead: readText(l.lead, LIMITS) });
      });
      if (s.examples.some((x) => samePoem(x, poem))) refuse("That's one of the example poems");
      s.poem = poem;
    },
  },
  // Examples stay hidden until the player has written, and only practice shows them here.
  view: (s) => ({
    endings: s.endings,
    scheme: s.scheme,
    poem: s.poem,
    spark: s.spark,
    examples: s.poem && !s.daily ? s.examples : [],
  }),
  end: (s) =>
    s.poem ? { winners: [0], label: s.daily ? 'Poem entered' : 'Practice poem finished' } : null,
  bot: (v, { content }) => {
    if (v.poem) return null;
    const taken = content ? readRhymes(content).examples : [];
    const poem = (lines: string[]) => lines.map((t, i) => lineText(compose(t, v.endings[i])));
    const lines = taken.some((x) => samePoem(x, poem(SPARE)))
      ? SPARE.map((t) => `Oh, ${t}`)
      : SPARE;
    return ['submit', lines];
  },
  boards: {
    week: {
      title: "This week's poems",
      period: 'week',
      when: (_, f) => f.daily,
      format: 'verse',
      prompt: ({ content }) => promptOf(readRhymes(content).endings),
      entry: (s) => s.poem && entryOf(s.poem, s.endings),
      examples: ({ content }) => {
        const { endings, examples } = readRhymes(content);
        return examples.map((x) => entryOf(x, endings));
      },
      votes: {
        style: 'pick',
        batch: 2,
        ask: 'Which poem do you like more?',
        perPlayer: 10,
        judging: { hours: 24 },
      },
    },
  },
});

const EMPTY: Draft[] = Array.from({ length: LINES }, () => ({ text: '', mark: '' }));
const MARK_NAMES: Record<string, string> = {
  ',': 'Comma',
  '.': 'Period',
  '?': 'Question mark',
  '!': 'Exclamation mark',
};

const Ending = ({ line }: { line: Line }) => (
  <span className="r-end">
    {line.open}
    <b>{line.ending}</b>
    {line.close}
  </span>
);

function Poem({ lines, endings, label }: { lines: string[]; endings: string[]; label: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div className="r-poem" role="group" aria-label={label}>
      {lines.map((text, i) => {
        const l = compose(decompose(text, endings[i]) ?? '', endings[i]);
        return (
          <span key={i} className="r-verse">
            {l.lead}
            {l.gap}
            <Ending line={l} />{' '}
          </span>
        );
      })}
    </div>
  );
}

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { endings, scheme, poem, examples } = state;
  const [shown, setShown] = useState(-1);
  if (poem)
    return (
      <Board width={600} accent="rose" className="rhymes">
        <div className="r-sheet r-done z-rise">
          <Poem lines={poem} endings={endings} label="Your poem" />
        </div>
        {!daily && examples.length > 0 && (
          <div className="r-examples">
            {shown >= 0 && (
              <div className="r-example" aria-live="polite">
                <Text look="label">
                  Example {shown + 1} of {examples.length}
                </Text>
                <Poem key={shown} lines={examples[shown]} endings={endings} label="Example poem" />
              </div>
            )}
            <ToolButton tool="reveal" onClick={() => setShown((shown + 1) % examples.length)}>
              {shown < 0 ? 'See an example' : 'Another example'}
            </ToolButton>
          </div>
        )}
      </Board>
    );
  return <Writer {...{ endings, scheme, move, myTurn }} daily={!!daily} spark={state.spark} />;
}

function Writer({
  endings,
  scheme,
  move,
  myTurn,
  daily,
  spark,
}: {
  endings: string[];
  scheme: string;
  move: ViewProps<typeof game>['move'];
  myTurn: boolean;
  daily: boolean;
  spark: number;
}) {
  const [draft, setDraft] = useDraft<Draft[]>(EMPTY, endings.join(' '), 'poem');
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      draft.findIndex((d) => !d.text.trim()),
    ),
  );
  const [reading, setReading] = useState(false);
  const [ideas, setIdeas] = useState(-1);
  const [sparking, setSparking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const boxes = useRef<(HTMLTextAreaElement | null)[]>([]);
  const actions = useRef<HTMLDivElement>(null);
  const latest = useRef(draft);
  latest.current = draft;
  const id = useId();
  const send = useSend((o) => {
    if (o.ok) return;
    setRefused(o.reason);
  });

  const typed = draft.map(typedOf);
  const problem = poemProblem(typed, endings);
  const filled = typed.filter(Boolean).length;

  const update = (i: number, d: Draft) => {
    const next = latest.current.map((x, j) => (j === i ? d : x));
    latest.current = next;
    setDraft(next);
    setRefused(null);
  };
  const focus = (i: number) => {
    const box = boxes.current[i];
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  };
  const leave = (i: number) => {
    const d = latest.current[i];
    const s = settle(d, endings[i]);
    if (s.text !== d.text || s.mark !== d.mark) update(i, s);
  };
  const read = () => {
    if (problem) return;
    const next = latest.current.map((d, i) => settle(d, endings[i]));
    latest.current = next;
    setDraft(next);
    setRefused(null);
    setReading(true);
  };
  const submit = () => send(() => move('submit', typed));

  const was = useRef(false);
  useEffect(() => {
    if (reading) actions.current?.querySelector<HTMLElement>('[data-primary]')?.focus();
    else if (was.current) boxes.current[at]?.focus({ preventScroll: true });
    was.current = reading;
  }, [reading, at]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>, i: number) => {
    if (e.nativeEvent.isComposing) return;
    const box = e.currentTarget;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;
      if (e.metaKey || e.ctrlKey) return read();
      const order = [...Array(LINES).keys()].map((k) => (i + k + 1) % LINES);
      const empty = order.find((k) => !latest.current[k].text.trim());
      if (empty !== undefined && empty !== i) focus(empty);
      else if (!problem) read();
      else if (i < LINES - 1) focus(i + 1);
      else if (problem.at >= 0) focus(problem.at);
    } else if (e.key === 'ArrowDown' && i < LINES - 1 && box.selectionEnd === box.value.length) {
      e.preventDefault();
      focus(i + 1);
    } else if (e.key === 'ArrowUp' && i > 0 && box.selectionStart === 0) {
      e.preventDefault();
      focus(i - 1);
    }
  };

  if (reading)
    return (
      <Board width={600} accent="rose" className="rhymes">
        <Heading kicker={daily ? "This week's poem" : 'Practice'}>
          {daily ? 'Ready to enter?' : 'How does it read?'}
        </Heading>
        <div className="r-sheet r-done z-rise">
          <Poem
            lines={typed.map((t, i) => lineText(compose(t, endings[i])))}
            endings={endings}
            label="Your poem"
          />
        </div>
        <div ref={actions} className="r-actions">
          <Controls
            error={refused}
            status={
              daily
                ? "Only your first poem of the week counts, and it can't be changed."
                : 'Practice poems stay with you.'
            }
          >
            <ToolButton
              tool="notes"
              onClick={() => {
                setRefused(null);
                setReading(false);
              }}
            >
              Keep writing
            </ToolButton>
            <Button primary disabled={!myTurn} onClick={submit}>
              {daily ? 'Enter poem' : 'Finish poem'}
            </Button>
          </Controls>
        </div>
      </Board>
    );

  // Speak up about the line in hand, or about any line once all are written.
  const here = typed[at] ? lineProblem(typed[at], endings[at]) : null;
  const shown =
    refused ??
    (here && here !== 'Write a little more' ? here : null) ??
    (problem && filled === LINES
      ? problem.at >= 0
        ? `Line ${problem.at + 1}: ${problem.why}`
        : problem.why
      : null);
  const status = sparking ? idea(spark + ideas) : advice(typed, endings, scheme, at);
  const markNow = typed[at] ? compose(typed[at], endings[at]).close.replace(/[")]/g, '') : '';

  return (
    <Board width={600} accent="rose" className="rhymes">
      <Heading kicker={daily ? "This week's endings" : 'Practice endings'}>
        Lead up to every ending
      </Heading>
      <div className="r-sheet r-write">
        <ol aria-label="Lines of your poem">
          {endings.map((ending, i) => {
            const d = draft[i];
            const l = compose(typed[i], ending);
            const raw = d.text;
            const blank = !raw.trim();
            const tail = compose(raw, ending);
            // While typing, the words stay as typed and only settled marks follow the ending.
            const live: Line = {
              ...l,
              open: '',
              close: blank ? '' : d.mark,
            };
            const gap = blank || /\s$/.test(raw) || tail.open || !l.gap ? '' : ' ';
            const bad = !!typed[i] && problem?.at === i && (i === at ? !!shown : true);
            const letter = scheme[i];
            return (
              <li
                key={i}
                className="r-line"
                data-now={i === at || undefined}
                data-filled={!blank || undefined}
                data-bad={
                  (bad && lineProblem(typed[i], ending) !== 'Write a little more') || undefined
                }
              >
                <span
                  className="r-rhyme"
                  data-pair={letter ? letter.charCodeAt(0) - 65 : undefined}
                  aria-hidden="true"
                >
                  {letter ?? i + 1}
                </span>
                <div className="r-flow">
                  <div className="r-mirror" aria-hidden="true">
                    {blank ? <span className="r-blank" /> : <span className="r-ghost">{raw}</span>}
                    {blank ? ' ' : gap}
                    <Ending line={live} />
                  </div>
                  <textarea
                    ref={(el) => {
                      boxes.current[i] = el;
                    }}
                    rows={1}
                    aria-label={`Line ${i + 1}, ending in ${ending}`}
                    aria-describedby={`${id}-help`}
                    aria-invalid={bad || undefined}
                    value={raw}
                    maxLength={LONGEST + ending.length + 4}
                    disabled={!myTurn}
                    autoComplete="off"
                    autoCapitalize="sentences"
                    spellCheck
                    enterKeyHint={
                      filled === LINES || (i === LINES - 1 && filled >= LINES - 1) ? 'done' : 'next'
                    }
                    onFocus={() => {
                      if (i !== at) setSparking(false);
                      setAt(i);
                    }}
                    onBlur={() => leave(i)}
                    onKeyDown={(e) => onKey(e, i)}
                    onChange={(e) => {
                      const text = e.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
                      update(i, { text, mark: text.trim() ? d.mark : '' });
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
        <fieldset className="r-marks" disabled={!myTurn || !typed[at]}>
          <legend className="z-hidden">Punctuation after {endings[at]}</legend>
          <span className="r-marks-label" aria-hidden="true">
            After <b>{endings[at]}</b>
          </span>
          {MARKS.map((m) => (
            <button
              key={m}
              type="button"
              aria-label={MARK_NAMES[m]}
              aria-pressed={markNow === m}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => update(at, toggleMark(latest.current[at], endings[at], m))}
            >
              <span data-low={m === ',' || m === '.' || undefined}>{m}</span>
            </button>
          ))}
        </fieldset>
      </div>
      <span id={`${id}-help`} className="z-hidden">
        {scheme ? `Rhyme scheme ${scheme}. ` : ''}Enter moves to the next line.
      </span>
      <Controls status={status} error={shown}>
        <ToolButton
          tool="hint"
          onClick={() => {
            setIdeas(ideas + 1);
            setSparking(true);
          }}
        >
          {sparking ? 'Another idea' : 'Idea'}
        </ToolButton>
        <Button primary disabled={!!problem || !myTurn} onClick={read}>
          Review poem
        </Button>
      </Controls>
    </Board>
  );
}
