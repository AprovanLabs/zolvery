import { useId, useState } from 'react';
import { Board, Button, defineGame, Field, refuse, type ViewProps } from 'zolvery';
import { promptAt, promptCount, promptFor, readPrompt } from './prompts';
import { type Haiku, type Line, lay, MAX_TEXT, problem, syllables, textOf } from './syllables';
import './style.css';

interface State {
  prompt: string;
  examples: string[][];
  poem: string[] | null;
  daily: boolean;
}

const SPARE = 'an old silent pond a frog jumps into the pond splash silence again';
const bare = (lines: string[]) =>
  lines
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, '');

export const game = defineGame({
  name: 'Poetry Slam',
  description: "Write a haiku for today's prompt, then rate what others wrote.",
  daily: {
    attempts: 1,
    // A prompt is no secret, so the date picks it and none repeats early.
    content: ({ day }) => promptFor(day),
  },
  setup: ({ content, daily, random }): State => {
    const today = readPrompt(content);
    // Practice wanders through the other prompts.
    const pick = daily || content === null ? today : promptAt(random.int(0, promptCount - 1));
    return { ...pick, poem: null, daily };
  },
  moves: {
    submit(s, text: string) {
      const why = problem(text);
      if (why) refuse(why);
      const poem = textOf(lay(text));
      if (s.examples.some((e) => bare(e) === bare(poem))) refuse("That's one of today's examples");
      s.poem = poem;
    },
  },
  // Examples stay hidden until the player has written.
  view: (s) => ({ prompt: s.prompt, poem: s.poem, examples: s.poem ? s.examples : [] }),
  end: (s) =>
    s.poem
      ? { winners: [0], label: s.daily ? 'Haiku submitted' : 'Practice haiku finished' }
      : null,
  bot: (v) => (v.poem ? null : ['submit', SPARE]),
  boards: {
    today: {
      title: "Today's haiku",
      period: 'day',
      when: (_, f) => f.daily,
      entry: (s) => s.poem,
      format: 'verse',
      examples: ({ content }) => readPrompt(content).examples,
      votes: {
        range: [1, 5],
        start: 3,
        batch: 3,
        perPlayer: 10,
        perEntry: 50,
        tally: 'average',
        minimum: 2,
        entrantsOnly: true,
      },
    },
  },
});

const plural = (n: number) => `${n} ${n === 1 ? 'syllable' : 'syllables'}`;

function hintFor(h: Haiku, daily: boolean): string {
  const long = h.lines.findIndex((l) => l.count > l.goal);
  if (long >= 0) {
    const l = h.lines[long];
    return `Line ${long + 1} is ${plural(l.count - l.goal)} over. Try a shorter word.`;
  }
  if (h.extra.length) return 'There are words left after the third line.';
  if (h.exact) return daily ? 'Five, seven, five. You get one haiku a day.' : 'Five, seven, five.';
  if (!h.lines[0].words.length) return 'Write 17 syllables. The lines break on their own.';
  const at = h.lines.findIndex((l) => l.count < l.goal);
  const l = h.lines[at];
  return `${plural(l.goal - l.count)} to go in line ${at + 1}.`;
}

function Verse({ line, i, now }: { line: Line; i: number; now: boolean }) {
  const fit = line.count > line.goal ? 'over' : line.count === line.goal ? 'full' : 'open';
  return (
    <li className="p-line" data-fit={fit} data-now={now || undefined}>
      <p className="p-words">
        {line.words.map((w, k) => {
          const n = syllables(w);
          return (
            <span key={k} className="p-word" title={plural(n)}>
              <span>{w}</span>
              <span className="p-beats" aria-hidden="true">
                {Array.from({ length: Math.min(n, 8) }, (_, b) => (
                  <i key={b} />
                ))}
              </span>
            </span>
          );
        })}
        {line.count < line.goal && (
          <span className="p-beats p-empty" aria-hidden="true">
            {Array.from({ length: line.goal - line.count }, (_, b) => (
              <i key={b} />
            ))}
          </span>
        )}
      </p>
      <span
        className="p-count"
        role="img"
        aria-label={`Line ${i + 1}: ${line.count} of ${line.goal}`}
      >
        {fit === 'full' && (
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="m3 8.5 3.2 3.2L13 5" />
          </svg>
        )}
        {fit === 'over' && <b aria-hidden="true">!</b>}
        {line.count}/{line.goal}
      </span>
    </li>
  );
}

const Poem = ({ lines }: { lines: string[] }) => (
  <p className="p-poem z-selectable">
    {lines.map((l, i) => (
      <span key={i}>{l}</span>
    ))}
  </p>
);

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const [text, setText] = useState('');
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [peek, setPeek] = useState(false);
  const hintId = useId();
  const h = lay(text);
  const why = problem(text);
  const now = h.lines.findIndex((l) => l.count !== l.goal);

  const change = (next: string) => {
    // A finished haiku takes no more characters until something is deleted.
    if (h.exact && next.length > text.length) return setHeld(true);
    setHeld(false);
    setText(next);
  };
  const submit = async () => {
    if (why || busy) return;
    setBusy(true);
    const out = await move('submit', text);
    if (!out.ok) setBusy(false);
  };

  if (state.poem) {
    return (
      <Board width={500} className="poetry">
        <div className="p-sheet p-done">
          <h1 className="p-prompt">{state.prompt}</h1>
          <Poem lines={state.poem} />
        </div>
        {!daily && state.examples.length > 0 && (
          <div className="p-examples">
            <Button aria-expanded={peek} onClick={() => setPeek(!peek)}>
              {peek ? 'Hide examples' : 'See examples'}
            </Button>
            {peek &&
              state.examples.map((e, i) => (
                <div key={i} className="p-example">
                  <Poem lines={e} />
                </div>
              ))}
          </div>
        )}
      </Board>
    );
  }

  const wrong = !!why && (h.extra.length > 0 || h.exact || h.lines.some((l) => l.count > l.goal));
  const hint = held
    ? 'Your haiku is complete. Delete a word to change it.'
    : why && h.exact
      ? `${why}.`
      : hintFor(h, !!daily);

  return (
    <Board width={500} className="poetry">
      <header className="p-head">
        <p>{daily ? 'Prompt' : 'Practice prompt'}</p>
        <h1 className="p-prompt">{state.prompt}</h1>
      </header>

      <div className="p-write">
        <ol className="p-sheet" aria-label="Lines">
          {h.lines.map((l, i) => (
            <Verse key={i} line={l} i={i} now={i === now} />
          ))}
          {h.extra.length > 0 && (
            <li className="p-line" data-fit="over">
              <p className="p-extra">{h.extra.join(' ')}</p>
              <span className="p-count">Extra</span>
            </li>
          )}
        </ol>
        <Field
          label="Your haiku"
          multiline
          rows={2}
          value={text}
          onChange={change}
          maxLength={MAX_TEXT}
          placeholder="Start writing…"
          disabled={!myTurn}
          aria-describedby={hintId}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </div>

      <div className="p-foot">
        <p id={hintId} className="p-hint" role="status" data-error={wrong || undefined}>
          {hint}
        </p>
        <Button primary disabled={!!why || busy || !myTurn} onClick={submit}>
          {daily ? 'Submit haiku' : 'Finish haiku'}
        </Button>
      </div>
    </Board>
  );
}
