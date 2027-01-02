import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  foldText,
  Heading,
  playSound,
  refuse,
  Text,
  Tile,
  ToolButton,
  useDraft,
  useDragDrop,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import { anyNote, type Day, dayAt, dayCount, dayFor, indexFor, readDay } from './bank';
import {
  ACCENT,
  ASK,
  DRAFT,
  draftKey,
  FEWEST,
  guidance,
  insert,
  isDraft,
  MARK_NAMES,
  MARKS,
  type Mark,
  MOST,
  marked,
  noteProblem,
  noteText,
  type Piece,
  shift,
  without,
  written,
} from './note';
import './style.css';

type State = Day & { note: string | null; daily: boolean };

export const game = defineGame({
  name: 'Note on the Fridge',
  description: "Write a short note from today's 30 word tiles, then pick your favorite.",
  seats: 1,
  daily: { content: ({ day }) => dayFor(day), distinct: dayCount },
  setup: ({ content, daily, day, random, personal }): State => {
    const given = readDay(content);
    // Practice takes another day's prompt, so it never rehearses today's.
    const pick = daily ? given : dayAt((indexFor(day) + random.int(1, dayCount - 1)) % dayCount);
    return { ...pick, examples: personal.shuffle(pick.examples), note: null, daily };
  },
  moves: {
    // With so few tiles, a player may well write what an example says. That is allowed.
    submit(s, pieces: Piece[]) {
      const why = noteProblem(pieces, s.tiles);
      if (why) refuse(why);
      s.note = noteText(pieces, s.tiles);
    },
  },
  // Examples stay hidden until a practice note is written.
  view: ({ prompt, tiles, note, examples, daily }) => ({
    prompt,
    tiles,
    note,
    examples:
      note && !daily ? examples.filter((e) => foldText(e) !== foldText(note)).slice(0, 3) : [],
  }),
  end: (s) =>
    s.note ? { winners: [0], label: s.daily ? 'Note posted' : 'Practice note finished' } : null,
  bot: (v, { content, random }) =>
    v.note ? null : ['submit', anyNote(v.prompt, v.tiles, content, random)],
  boards: {
    today: {
      title: 'Best notes',
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => readDay(content).prompt,
      entry: (s) => s.note,
      examples: ({ content }) => readDay(content).examples,
      votes: { style: 'pick', batch: 3, ask: ASK },
    },
  },
});

const EMPTY: Piece[] = [];
const isMark = (k: string): k is (typeof MARKS)[number] => (MARKS as readonly string[]).includes(k);
const spoken = (w: string, m: Mark) => (m ? `${w} ${MARK_NAMES[m]}` : w);

function Done({ state }: ViewProps<typeof game>) {
  const { prompt, note, examples } = state;
  const [favorite, setFavorite] = useState<number | null>(null);
  const choose = (i: number) => {
    playSound('good');
    setFavorite(i);
  };
  useKeys(
    examples.length && favorite === null
      ? (k) => {
          const i = Number(k) - 1;
          if (!examples[i]) return;
          choose(i);
          return true;
        }
      : undefined,
  );
  return (
    <Board accent={ACCENT} width={480} fill={false} steady={false} className="nf">
      <figure className="nf-sheet nf-done z-rise">
        <span className="nf-magnet" />
        <figcaption className="nf-about">{prompt}</figcaption>
        <p className="nf-text">{note}</p>
      </figure>
      {examples.length > 0 && (
        <section className="nf-others" aria-label="Other notes">
          <Text look="title">{favorite === null ? ASK : 'Good pick.'}</Text>
          {examples.map((e, i) => (
            <Tile
              key={e}
              className="nf-other"
              tone={favorite === null ? undefined : favorite === i ? 'accent' : 'soft'}
              label={favorite === i ? `Your favorite: ${e}` : undefined}
              onClick={favorite === null ? () => choose(i) : undefined}
            >
              {favorite === i && (
                <svg className="nf-tick" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m3 8.5 3.2 3.2L13 5" />
                </svg>
              )}
              {e}
            </Tile>
          ))}
        </section>
      )}
    </Board>
  );
}

function Writer({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { prompt, tiles } = state;
  const [kept, keep] = useDraft<Piece[]>(EMPTY, draftKey(prompt), DRAFT);
  const note = isDraft(kept, tiles) ? kept : EMPTY;
  const past = useRef<Piece[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(0);
  const send = useSend((o) => setError(o.ok ? null : o.reason));
  const room = useRoom();
  const root = useRef<HTMLDivElement>(null);
  const [mouse] = useState(() => matchMedia('(hover: hover) and (pointer: fine)').matches);

  const words = written(note, tiles);
  const last = note[note.length - 1];
  const why = noteProblem(note, tiles);
  const used = new Set(note.map((p) => p[0]));
  const isFull = note.length >= MOST;

  const change = (next: Piece[], sound: 'place' | 'take' | 'tap' = 'place') => {
    past.current = [...past.current.slice(-29), note];
    setError(null);
    setFull(0);
    playSound(sound, { force: 0.6, material: 'wood' });
    keep(next);
  };
  const add = (t: number, at = note.length) => {
    if (isFull) {
      playSound('nope');
      setFull((n) => n + 1);
      return;
    }
    change(insert(note, [t, ''], at));
  };
  const drop = (i: number) => change(without(note, i), 'take');
  const mark = (m: Mark) => last && change(marked(note, m), 'tap');
  const undo = () => {
    // A draft from before a reload, or from voice, has no history here.
    const back = past.current.pop() ?? (note.length ? note.slice(0, -1) : null);
    if (!back) return;
    setError(null);
    setFull(0);
    playSound('take', { force: 0.5, material: 'wood' });
    keep(back);
  };

  // Keyboard players stay in the note when a tile leaves it or moves.
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    const i = refocus.current;
    if (i === null) return;
    refocus.current = null;
    const placed = root.current?.querySelectorAll<HTMLElement>('.nf-words button');
    const to =
      placed?.[Math.min(i, placed.length - 1)] ??
      root.current?.querySelector<HTMLElement>('.nf-tray button');
    to?.focus({ preventScroll: true });
  });

  const { held } = useDragDrop(
    root,
    myTurn
      ? (piece, target) => {
          const from = Number(piece.slice(1));
          const to = target === 'end' ? note.length : Number(target.slice(1));
          if (piece[0] === 't') return add(from, to);
          if (target === 'tray') return drop(from);
          const at = Math.min(to, note.length - 1);
          if (at !== from) change(shift(note, from, at));
        }
      : undefined,
    { accepts: (piece, target) => piece[0] === 'p' || target !== 'tray' },
  );

  useKeys(
    myTurn && note.length
      ? (k) => {
          if (k === 'Backspace') drop(note.length - 1);
          else if (isMark(k)) mark(k);
          else return;
          return true;
        }
      : undefined,
  );

  const nudge = (e: KeyboardEvent, i: number) => {
    if (!e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const to = i + (e.key === 'ArrowLeft' ? -1 : 1);
    if (to < 0 || to >= note.length) return;
    refocus.current = to;
    change(shift(note, i, to));
  };

  const size = words.join(' ').length;
  const bad = note.length >= FEWEST && why;
  const status = full ? `A note holds ${MOST} tiles. Remove one first.` : guidance(note, tiles);

  return (
    <Board accent={ACCENT} width={540} fill={false} className="nf">
      <Heading kicker={daily ? undefined : 'Practice'}>{prompt}</Heading>
      <div
        ref={root}
        className="nf-work"
        data-fit={room.height < 620 ? 'short' : undefined}
        data-dragging={held ? true : undefined}
      >
        <div className="nf-sheet">
          <span className="nf-magnet" />
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div
            className="nf-words"
            role="group"
            aria-label="Your note"
            data-dense={size > 70 || note.length > 9 ? true : undefined}
          >
            {note.map(([t, m], i) => (
              <button
                key={`${i}:${t}`}
                type="button"
                className="nf-tile nf-placed z-appear"
                data-grab={`p${i}`}
                data-drop={`p${i}`}
                disabled={!myTurn}
                aria-label={`Remove ${spoken(tiles[t], m)}`}
                aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
                onKeyDown={(e) => nudge(e, i)}
                onClick={(e) => {
                  if (e.detail === 0) refocus.current = i;
                  drop(i);
                }}
              >
                {words[i]}
              </button>
            ))}
            {!note.length && <p className="nf-blank">Your note goes here</p>}
            {/* After the tiles, so that a tile under the pointer wins. */}
            <span className="nf-end" data-drop="end" />
          </div>
          <p className="z-hidden" aria-live="polite">
            {note.length ? words.join(' ') : 'Empty note'}
          </p>
          <fieldset className="nf-foot" disabled={!myTurn || !last}>
            <legend className="z-hidden">
              {last ? `Punctuation after ${tiles[last[0]]}` : 'Punctuation'}
            </legend>
            <span key={full} className={full ? 'nf-count z-shake' : 'nf-count'}>
              <b>{note.length}</b>/{MOST}
              <span className="z-hidden"> tiles</span>
            </span>
            {MARKS.map((m) => (
              <button
                key={m}
                type="button"
                aria-label={MARK_NAMES[m]}
                aria-pressed={last?.[1] === m}
                onClick={() => mark(m)}
              >
                <i data-low={m === ',' || m === '.' || undefined}>{m}</i>
              </button>
            ))}
          </fieldset>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div
          className="nf-tray"
          role="group"
          aria-label="Word tiles"
          data-drop="tray"
          data-full={isFull || undefined}
        >
          {tiles.map((w, t) => (
            <button
              key={w}
              type="button"
              className="nf-tile"
              data-grab={mouse && !isFull ? `t${t}` : undefined}
              data-used={used.has(t) || undefined}
              disabled={!myTurn}
              onClick={() => add(t)}
            >
              {w}
            </button>
          ))}
        </div>
      </div>
      <Controls status={status} tone={bad ? 'bad' : full ? 'hold' : undefined} error={error}>
        <ToolButton
          tool="undo"
          disabled={!myTurn || (!note.length && !past.current.length)}
          onClick={undo}
        />
        <ToolButton
          tool="clear"
          disabled={!myTurn || !note.length}
          onClick={() => change([], 'take')}
        />
        <Button
          primary
          disabled={!myTurn || !!why}
          onClick={() => send(() => move('submit', note))}
        >
          Post note
        </Button>
      </Controls>
    </Board>
  );
}

export default function View(props: ViewProps<typeof game>) {
  useKeepFocus(props.state.note ? 'done' : null);
  return props.state.note ? <Done {...props} /> : <Writer {...props} />;
}
