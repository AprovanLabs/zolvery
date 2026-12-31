import { useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  entryName,
  Meter,
  matchTyped,
  refuse,
  Stat,
  Stats,
  Tile,
  ToolButton,
  TypedAnswer,
  typedText,
  useDraft,
  useSend,
  type ViewProps,
} from 'zolvery';
import { CELLS, fill, fits, type Grid, MISSES, readGrid, SIDE } from './grid';
import './style.css';

// `pnpm puzzles fits-both` writes one grid per file to data/<topic>/<day>.json.
const GRIDS = 180;
const order = (key: string) => key.slice(key.indexOf('/') + 1);

interface State {
  grid: Grid;
  /** The answer in each square, or -1. */
  filled: number[];
  /** Wrong guesses as [square, answer]. */
  misses: [number, number][];
  /** What the latest guess did. */
  last: { cell: number; text: string; ok: boolean } | null;
  done: boolean;
}

interface Seen {
  kind: string;
  title: string;
  rows: string[];
  cols: string[];
  filled: string[];
  misses: number;
  last: State['last'];
  /** An answer for each empty square, once the game is over. */
  shown: string[] | null;
}

const score = (s: State) => s.filled.filter((a) => a >= 0).length;
const article = (kind: string) => (/^[aeio]/i.test(kind) ? 'an' : 'a');

export const game = defineGame({
  name: 'Fits Both',
  description: 'Fill each square of the grid with an answer that fits both its row and column.',
  settings: {
    topic: {
      type: 'choice',
      label: 'Topic',
      options: [
        { value: 'mixed', label: 'Mixed' },
        { value: 'countries', label: 'Countries' },
        { value: 'states', label: 'US states' },
        { value: 'elements', label: 'Elements' },
      ],
      default: 'mixed',
    },
  },
  daily: { optional: true, attempts: 1, distinct: GRIDS },
  data: ({ daily, day, keys, random, settings }) => {
    if (daily) {
      const all = keys.slice().sort((a, b) => (order(a) < order(b) ? -1 : 1));
      return all[dayNumber(day) % all.length];
    }
    const some = keys.filter((k) => k.startsWith(`${settings.topic}/`));
    return random.pick(some.length ? some : keys);
  },
  setup: ({ content }): State => ({
    grid: readGrid(content),
    filled: Array<number>(CELLS).fill(-1),
    misses: [],
    last: null,
    done: false,
  }),
  moves: {
    guess(s, args: { cell: number; text: string }) {
      const cell = args?.cell;
      if (!Number.isInteger(cell) || cell < 0 || cell >= CELLS) refuse('Choose a square');
      if (s.filled[cell] >= 0) refuse('That square is filled');
      const text = typedText(args.text);
      if (!text) refuse('Type an answer');
      const i = matchTyped(text, s.grid.answers);
      if (i < 0) refuse(`"${text}" isn't ${article(s.grid.kind)} ${s.grid.kind} we know`);
      const name = entryName(s.grid.answers[i]);
      if (s.filled.includes(i)) refuse(`${name} is already on the grid`);
      if (s.misses.some(([c, a]) => c === cell && a === i))
        refuse(`You already tried ${name} here`);
      const ok = fits(s.grid, cell, i);
      s.last = { cell, text: name, ok };
      if (ok) s.filled[cell] = i;
      else s.misses.push([cell, i]);
      if (s.misses.length >= MISSES || score(s) === CELLS) s.done = true;
    },
    finish(s) {
      s.done = true;
      s.last = null;
    },
  },
  view(s): Seen {
    const g = s.grid;
    const name = (i: number) => (i >= 0 ? entryName(g.answers[i]) : '');
    let shown: string[] | null = null;
    if (s.done) {
      const full = fill(g.cells, s.filled) ?? s.filled.map((a, c) => (a >= 0 ? a : g.cells[c][0]));
      shown = full.map((a, c) => (s.filled[c] >= 0 ? '' : name(a)));
    }
    return {
      kind: g.kind,
      title: g.title,
      rows: g.rows,
      cols: g.cols,
      filled: s.filled.map(name),
      misses: s.misses.length,
      last: s.last,
      shown,
    };
  },
  end: (s) => {
    if (!s.done) return null;
    const n = score(s);
    return { winners: n === CELLS ? [0] : [], label: `Filled ${n} of ${CELLS}` };
  },
  bot(v, { content }) {
    const g = readGrid(content);
    const names = g.answers.map(entryName);
    const taken = v.filled.map((n) => (n ? names.indexOf(n) : -1));
    const full = fill(g.cells, taken);
    const cell = taken.indexOf(-1);
    return full && cell >= 0 ? ['guess', { cell, text: names[full[cell]] }] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score,
    },
  },
});

const rowOf = (c: number) => Math.floor(c / SIDE);
const colOf = (c: number) => c % SIDE;

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const send = useSend();
  const [asking, setAsking] = useDraft(false);
  const [picked, setPicked] = useState<number | null>(null);
  const count = s.filled.filter(Boolean).length;

  // After a hit, move on to the next open square.
  let cell = picked ?? 0;
  for (let k = 0; k < CELLS && s.filled[cell]; k++) cell = (cell + 1) % CELLS;
  const what = `${article(s.kind)} ${s.kind}`;
  const both = (c: number) => `${s.rows[rowOf(c)]} and ${s.cols[colOf(c)]}`;

  const choose = (c: number) => {
    setPicked(c);
    setAsking(false);
  };
  const answer = (text: string) => {
    setPicked(cell);
    setAsking(false);
    return move('guess', { cell, text });
  };

  let status = `Name ${what} that fits both.`;
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (s.shown) {
    status =
      count === CELLS
        ? s.misses
          ? 'You filled the whole grid!'
          : 'A perfect grid!'
        : 'Grey squares show one answer that fits.';
    if (count === CELLS) tone = 'good';
  } else if (asking) {
    status = `End the game with ${count} of ${CELLS}?`;
    tone = 'hold';
  } else if (s.last && (s.last.ok || s.last.cell === cell)) {
    status = s.last.ok ? `${s.last.text} fits!` : `${s.last.text} doesn't fit both.`;
    tone = s.last.ok ? 'good' : 'bad';
  }

  const head = (text: string, on: boolean, side: string) => (
    <div key={`${side}${text}`} className="fb-head" data-side={side} data-on={on || undefined}>
      {text}
    </div>
  );

  return (
    <Board accent="sea" width={520} className="fitsboth">
      <Stats>
        <Stat label="Filled" value={`${count}/${CELLS}`} />
        <Stat
          label="Misses left"
          value={<Meter label="Misses left" hideLabel value={MISSES - s.misses} max={MISSES} />}
        />
      </Stats>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div className="fb-grid z-grow" role="group" aria-label="Grid">
        <div className="fb-topic">{s.title}</div>
        {s.cols.map((c, i) => head(c, live && colOf(cell) === i, 'col'))}
        {s.rows.map((r, y) => [
          head(r, live && rowOf(cell) === y, 'row'),
          ...s.cols.map((_, x) => {
            const c = y * SIDE + x;
            const got = s.filled[c];
            const hint = s.shown?.[c];
            const text = got || hint || '';
            const long = text.split(/[\s-]/).some((w) => w.length > 9) || text.length > 16;
            return (
              <Tile
                key={c}
                className={`fb-cell${long ? ' fb-long' : ''}${s.last && !s.last.ok && s.last.cell === c ? ' z-shake' : ''}`}
                tone={got ? 'good' : hint ? 'soft' : undefined}
                selected={live && !got ? c === cell : undefined}
                label={`${both(c)}: ${got || (hint ? `missed, ${hint} fits` : 'empty')}`}
                onClick={live && !got ? () => choose(c) : undefined}
              >
                {text || (live ? '+' : '')}
              </Tile>
            );
          }),
        ])}
      </div>
      {live && (
        <div className="fb-ask">
          <p className="fb-both">
            <b>{s.rows[rowOf(cell)]}</b>
            <span>+</span>
            <b>{s.cols[colOf(cell)]}</b>
          </p>
          <TypedAnswer
            label={`Name ${what}`}
            onAnswer={answer}
            focus={picked === null ? undefined : picked}
          />
        </div>
      )}
      <Controls status={status} tone={tone}>
        {live &&
          (asking ? (
            <>
              <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>
              <Button primary onClick={() => send(() => move('finish'))}>
                End game
              </Button>
            </>
          ) : (
            <ToolButton onClick={() => setAsking(true)}>Give up</ToolButton>
          ))}
      </Controls>
    </Board>
  );
}
