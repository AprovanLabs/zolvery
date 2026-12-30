import { useState } from 'react';
import {
  Board,
  type Cell,
  Controls,
  defineGame,
  FASTEST_SOLVE,
  Grid,
  HintButton,
  refuse,
  seatColor,
  solved,
  useEdits,
  type ViewProps,
} from 'zolvery';
import { type Level, make, type Puzzle, read } from './make';
import { locate, type Span, same, shapeOf, snap, spell } from './search';
import './style.css';

interface State extends Puzzle {
  found: boolean[];
  /** Index of the word whose first letter a hint shows. */
  hint: number;
  hints: number;
}

function find(s: State, span: Span) {
  const g = shapeOf(s.size);
  if (!Array.isArray(span) || span.length !== 2 || !g.isCell(span[0]) || !g.isCell(span[1])) {
    refuse('Pick the first and last letters of a word');
  }
  if (span[0] === span[1] || !g.line(span[0], span[1])) {
    refuse('Words run in straight lines');
  }
  const i = s.spans.findIndex((w) => same(w, span));
  if (i < 0) refuse("That isn't one of the words");
  if (s.found[i]) refuse(`You already found ${s.words[i].toUpperCase()}`);
  s.found[i] = true;
  if (s.hint === i) s.hint = -1;
}

export const game = defineGame({
  name: 'Word Search',
  description: 'Find every hidden word in a themed grid.',
  settings: {
    level: {
      type: 'choice',
      label: 'Difficulty',
      options: [
        { value: 'easy', label: 'Easy' },
        { value: 'medium', label: 'Medium' },
        { value: 'hard', label: 'Hard' },
      ],
      default: 'medium',
    },
  },
  daily: {
    optional: true,
    attempts: 1,
    content: ({ random }) => {
      const p = make('medium', random);
      const grid = Array.from({ length: p.size }, (_, r) =>
        p.grid.slice(r * p.size, (r + 1) * p.size),
      );
      return { theme: p.theme, grid, words: p.words };
    },
  },
  setup: ({ content, settings, random }): State => {
    const p = content === null ? make(settings.level as Level, random) : read(content);
    return { ...p, found: p.words.map(() => false), hint: -1, hints: 0 };
  },
  moves: {
    find(s, spans: Span[]) {
      if (!Array.isArray(spans) || !spans.length || spans.length > s.words.length) {
        refuse('Pick the first and last letters of a word');
      }
      for (const span of spans) find(s, span);
    },
    hint(s, _, { random }) {
      if (s.hint >= 0) refuse('Find the word that starts at the marked letter');
      const left = s.words.flatMap((_, i) => (s.found[i] ? [] : [i]));
      s.hint = random.pick(left);
      s.hints++;
    },
  },
  view: (s) => ({
    theme: s.theme,
    size: s.size,
    grid: s.grid,
    words: s.words,
    spans: s.spans.map((w, i) => (s.found[i] ? w : null)),
    hint: s.hint >= 0 ? s.spans[s.hint][0] : -1,
    hints: s.hints,
  }),
  end: (s) =>
    s.found.every(Boolean)
      ? solved(
          s.hints,
          s.words.length === 1 ? 'Found the word' : `Found all ${s.words.length} words`,
        )
      : null,
  bot: (v) => {
    const i = v.spans.indexOf(null);
    const [span] = i < 0 ? [] : locate(v.grid, v.size, v.words[i]);
    return span ? ['find', [span]] : null;
  },
  boards: { today: FASTEST_SOLVE },
});

type Seen = ViewProps<typeof game>['state'];

const back = (w: string) => w.split('').reverse().join('');
const wordAt = (v: Seen, span: Span) => {
  const text = spell(v.grid, v.size, span);
  return v.words.findIndex((w) => w === text || w === back(text));
};
const mark = (v: Seen, span: Span): Seen => {
  const i = wordAt(v, span);
  const hinted = span[0] === v.hint || span[1] === v.hint;
  return {
    ...v,
    spans: v.spans.map((w, k) => (k === i ? span : w)),
    hint: hinted ? -1 : v.hint,
  };
};

export default function View({ move, myTurn }: ViewProps<typeof game>) {
  const edits = useEdits<Seen, Span>(mark, (spans) => move('find', spans), 20);
  const { state } = edits;
  const { size, grid, words, spans: shown, hint } = state;
  const g = shapeOf(size);
  const [at, setAt] = useState(0);
  const [anchor, setAnchor] = useState(-1);
  const [drag, setDrag] = useState<Span | null>(null);
  const [keyed, setKeyed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = shown.filter(Boolean).length;
  const inWord = new Set(shown.flatMap((w) => (w ? g.line(w[0], w[1])! : [])));

  const pick = (span: Span) => {
    setAnchor(-1);
    setError(null);
    const i = wordAt(state, span);
    if (i < 0) return setError("That isn't one of the words. Try another line.");
    if (shown[i]) return setError(`You already found ${words[i].toUpperCase()}.`);
    edits.add(span);
  };

  const press = (i: number) => {
    setAt(i);
    setError(null);
    if (anchor < 0) setAnchor(i);
    else if (anchor === i) setAnchor(-1);
    else if (g.line(anchor, i)) pick([anchor, i]);
    else setAnchor(i);
  };

  const onDrag = (a: number, b: number, done: boolean) => {
    setKeyed(false);
    const end = snap(size, a, b);
    setAt(end);
    if (!done) {
      setAnchor(-1);
      setError(null);
      setDrag([a, end]);
      return;
    }
    setDrag(null);
    if (end !== a) pick([a, end]);
  };

  const onKey = (k: string) => {
    if (k.startsWith('Arrow')) setKeyed(true);
    if (k === 'Escape' && anchor >= 0) {
      setAnchor(-1);
      return true;
    }
  };

  const live: Span | null =
    drag ?? (anchor >= 0 ? [anchor, g.line(anchor, at) ? at : anchor] : null);

  const cell = (i: number): Cell => {
    const marks = `${inWord.has(i) ? ', in a found word' : ''}${i === hint ? ', a word starts here' : ''}`;
    return {
      content: grid[i].toUpperCase(),
      label: `${grid[i].toUpperCase()}, row ${g.row(i) + 1}, column ${g.col(i) + 1}${marks}`,
      selected: myTurn ? i === anchor : undefined,
      className: i === hint ? 'w-hint' : undefined,
    };
  };

  const stroke = ([a, b]: Span, color: string, key: string | number, now = false) => (
    <line
      key={key}
      x1={g.col(a) + 0.5}
      y1={g.row(a) + 0.5}
      x2={g.col(b) + 0.5}
      y2={g.row(b) + 0.5}
      stroke={color}
      data-now={now || undefined}
    />
  );

  let status = `${count} of ${words.length} found`;
  if (live && live[0] !== live[1]) status = spell(grid, size, live).toUpperCase();
  else if (anchor >= 0) status = 'Now pick the last letter.';
  else if (hint >= 0) status = 'A word starts at the ringed letter.';
  else if (!count) status = 'Drag across a word, or tap its first and last letters.';

  return (
    <Board fill width={500} className="search">
      <h2 className="w-theme">{state.theme}</h2>
      <div className="w-board" data-keyed={keyed || undefined}>
        <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          {shown.map((w, i) => w && stroke(w, seatColor(i), i))}
          {live && stroke(live, 'var(--z-hold)', 'now', true)}
        </svg>
        <Grid
          columns={size}
          label="Word search grid"
          maxCell={100}
          cell={cell}
          {...(myTurn
            ? {
                cursor: at,
                onCursor: (i: number) => {
                  setAt(i);
                  setError(null);
                },
                onCell: press,
                onDrag,
                onKey,
              }
            : {})}
        />
      </div>
      <ul className="w-words" aria-label="Words">
        {words.map((w, i) => (
          <li
            key={w}
            data-found={shown[i] ? true : undefined}
            style={shown[i] ? { background: seatColor(i) } : undefined}
          >
            {w.toUpperCase()}
            {shown[i] && <span className="w-sr">, found</span>}
          </li>
        ))}
      </ul>
      <Controls status={myTurn ? status : null} error={error} hints={state.hints}>
        {myTurn && (
          <HintButton
            disabled={hint >= 0}
            onClick={() => {
              setError(null);
              void edits.after(() => move('hint'));
            }}
          >
            Show a hint
          </HintButton>
        )}
      </Controls>
    </Board>
  );
}
