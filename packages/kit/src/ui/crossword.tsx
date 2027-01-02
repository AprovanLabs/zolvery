import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  CrossCheck,
  CrossPlay,
  CrossWay,
  CrossWord,
  Crossword,
  LaidTile,
  WordCheck,
} from '../play/crossword';
import { spell } from '../play/tiles';
import { Button, cx } from './base';
import { useDragDrop } from './drag';
import { type Cell, Grid } from './grid';
import { useKeys } from './keys';
import { carryOver, emptyLaying, type Laying, laidTiles, layer } from './laying';
import { inOrder, type Spelling, useShuffler, useTypedEnter } from './words';

export interface CrosswordOptions {
  /** Words accepted. Without it any run of letters counts. */
  words?: WordCheck;
  /**
   * `false` lets tiles go anywhere, as when each player builds a crossword of
   * their own. By default the tiles of one play share a line.
   */
  line?: boolean;
  /** Cells the first play on an empty board must cover one of. */
  cover?: readonly number[];
  /** The draft starts over when this changes. Otherwise tiles that still fit stay when `board` or `rack` changes. */
  key?: string | number;
  /** Hears Enter once tiles are laid. */
  onEnter?: (tiles: LaidTile[]) => void;
  /** Hears every change to the tiles laid. */
  onChange?: (tiles: LaidTile[]) => void;
  /** Hears why a tile or letter couldn't be used. */
  onMiss?: (why: string) => void;
  /** Whether tiles can be laid. Defaults to true. */
  listen?: boolean;
}

/** Tiles being laid on a crossword board. Made by `useCrossword`. */
export interface CrosswordDraft extends Spelling {
  crossword: Crossword;
  /** The board with the draft's tiles on it. */
  board: string;
  /** The tiles laid, ready for `crossword.play`. */
  laid: LaidTile[];
  /** How the tiles laid would play. Null before any are laid. */
  play: CrossPlay | null;
  /** How the whole board reads, for crosswords built freely. */
  check: CrossCheck;
  /** Why the tiles can't be played, or null. */
  problem: string | null;
  /** The square the next tile goes to, or -1. */
  next: number;
  /** The square aimed at, or -1. */
  aim: number;
  way: CrossWay;
  /** Whether tiles can be laid now. */
  live: boolean;
  /** Turns the way the next tiles run. */
  turn(): void;
  /** Whether `turn` can change the way. */
  turns: boolean;
  /** Presses a square of the board. */
  press(cell: number): void;
  /** Moves the aim to a square. */
  point(cell: number): void;
  /** Replaces the draft with these tiles, as for a hint. */
  load(tiles: readonly LaidTile[]): void;
}

const LINE = 'Place letters in one row or column';

/**
 * Lays tiles from `rack` onto `board` by tapping, dragging, or typing. Tap a
 * square and then letters, or a letter and then a square. Tapping the aimed
 * square again turns the way. Give the result to `<CrosswordBoard>` and
 * `<LetterRack spelling={draft} />`.
 */
export function useCrossword(
  cw: Crossword,
  board: string,
  rack: string,
  o: CrosswordOptions = {},
): CrosswordDraft {
  const line = o.line !== false;
  const live = o.listen !== false;
  const rules = useMemo(() => layer(cw, line), [cw, line]);
  const id = useId();
  const [kept, keep] = useState<{ key: typeof o.key; s: Laying } | null>(null);
  const [mixed, mix] = useState<{ rack: string; order: number[] } | null>(null);
  const now =
    kept && kept.key === o.key ? carryOver(cw, kept.s, board, rack) : emptyLaying(board, rack);
  // Keys can arrive faster than renders.
  const latest = useRef(now);
  latest.current = now;
  const plain = useMemo(() => inOrder(rack), [rack]);
  const order = mixed && mixed.rack === rack ? mixed.order : plain;
  const shuffler = useShuffler(rack);

  const set = (s: Laying | null) => {
    const was = latest.current;
    if (!s) return o.onMiss?.(LINE);
    if (s === was) return;
    latest.current = s;
    keep({ key: o.key, s });
    o.onChange?.(laidTiles(s));
  };
  const enter = () => {
    const t = laidTiles(latest.current);
    if (t.length) o.onEnter?.(t);
  };
  const typed = useTypedEnter(live, () => !!o.onEnter && latest.current.laid.length > 0, enter);

  const root = useRef<HTMLElement | null>(null);
  const [mounted, mount] = useState(false);
  useEffect(() => {
    root.current = document.body;
    mount(true);
  }, []);
  const mine = (v: string) => v.startsWith(`${id}/`);
  const num = (v: string) => Number(v.slice(id.length + 2));
  useDragDrop(
    root,
    mounted && live
      ? (piece, target) => {
          if (!mine(piece)) return;
          const t = num(piece);
          set(
            target.endsWith('/rack')
              ? rules.take(latest.current, t)
              : rules.put(latest.current, t, num(target)),
          );
        }
      : undefined,
    {
      accepts: (piece, target) => {
        if (!mine(piece) || !mine(target)) return false;
        const s = latest.current;
        const t = num(piece);
        if (target.endsWith('/rack')) return s.laid.some(([, x]) => x === t);
        return rules.free(s, num(target), t);
      },
    },
  );

  useKeys(
    !live
      ? undefined
      : (k, e) => {
          const s = latest.current;
          if (k === 'Enter') {
            if (!s.laid.length || !o.onEnter) return;
            enter();
          } else if (k === 'Backspace') {
            if (!s.laid.length && s.held < 0) return;
            set(rules.back(s));
          } else if (k === 'Escape') {
            if (s.held >= 0) set({ ...s, held: -1 });
            else if (s.laid.length || s.at >= 0) set(rules.clear(s));
            else return;
          } else if (/^[a-zA-Z]$/.test(k)) {
            typed.current = true;
            let from = s;
            // Before any square is chosen, typing starts where keyboard focus is.
            const cell = (e.target as Element | null)?.closest?.('[data-cell]');
            if (s.at < 0 && !s.laid.length && cell?.matches(':focus-visible'))
              from = rules.aim(s, Number(cell.getAttribute('data-cell')));
            const t = rules.type(from, k.toLowerCase());
            if (t) set(t);
            else o.onMiss?.(`No ${k.toUpperCase()} left to use`);
          } else return;
          return true;
        },
  );

  const laid = laidTiles(now);
  const after = cw.lay(board, laid);
  const play = laid.length ? cw.play(board, laid, o.words, { rack, line, cover: o.cover }) : null;
  const check = cw.check(after, o.words);
  const tiles = now.laid.map(([, t]) => t);
  const act = (f: (s: Laying) => Laying | null) => {
    if (live) set(f(latest.current));
  };
  return {
    rack,
    tiles,
    word: spell(rack, tiles),
    order,
    add: (t) => act((s) => rules.pick(s, t)),
    drop: (t) => act((s) => rules.take(s, t)),
    back: () => act(rules.back),
    clear: () => set(rules.clear(latest.current)),
    shuffle: () => mix({ rack, order: shuffler(order) }),
    enter,
    onBoard: { held: live ? now.held : -1, grab: (t) => `${id}/t${t}`, drop: `${id}/rack` },
    crossword: cw,
    board: after,
    laid,
    play,
    check,
    problem: line ? (play ? play.problem : 'Place a letter') : check.problem,
    next: live ? rules.next(now) : -1,
    aim: live ? now.at : -1,
    way: now.way,
    live,
    turns: rules.turns(now),
    turn: () => act(rules.turn),
    press: (i) => act((s) => rules.press(s, i)),
    point: (i) => act((s) => rules.aim(s, i)),
    load: (t) => set(rules.load(latest.current, t)),
  };
}

/** Drop targets share the prefix of the draft's pieces. */
const target = (d: CrosswordDraft, i: number) => d.onBoard!.drop.replace(/rack$/, `c${i}`);

const ARROW = (
  <svg className="z-cross-way" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12h13M12.5 6l6 6-6 6" />
  </svg>
);

/**
 * A crossword board for letter tiles. Give it a `draft` from `useCrossword`,
 * or `crossword` and `board` to only show one. `cell` adds to any square, such
 * as a bonus mark in `content` or `last` on the latest play. A mark stays
 * beneath the letter that covers it.
 */
export function CrosswordBoard({
  draft,
  crossword,
  board,
  cell,
  wrong,
  maxCell = 56,
  label = 'Board',
  className,
}: {
  draft?: CrosswordDraft;
  crossword?: Crossword;
  board?: string;
  /** Adds to what a square shows. `letter` is '' on an open square. */
  cell?: (index: number, letter: string, laid: boolean) => Cell | undefined;
  /** Words to mark as wrong. Defaults to those the draft makes. */
  wrong?: readonly CrossWord[];
  maxCell?: number;
  label?: string;
  className?: string;
}) {
  const cw = draft?.crossword ?? crossword!;
  const shown = draft?.board ?? board ?? cw.blank;
  const g = cw.grid;
  const laid = new Map<number, number>(draft?.laid.map(([i], k) => [i, draft.tiles[k]]));
  const bad = new Set<number>();
  for (const w of wrong ?? draft?.play?.wrong ?? [])
    for (const i of w.cells) if (laid.has(i)) bad.add(i);
  const live = !!draft?.live;
  const next = draft?.next ?? -1;
  const cursor = next >= 0 ? next : (draft?.aim ?? -1);
  const grab = draft?.onBoard?.grab;

  const draw = (i: number): Cell => {
    if (!cw.open(i)) return { hidden: true };
    const l = cw.letter(shown, i);
    const tile = laid.get(i);
    const mine = tile !== undefined;
    const { content, label: said, className: extra, ...more } = cell?.(i, l, mine) ?? {};
    const where = g.name(i);
    const aimed = i === next;
    const name = [
      where,
      l.toUpperCase(),
      mine && 'placed',
      said,
      aimed && `next letter, ${draft!.way}`,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      label: name,
      selected: aimed || undefined,
      tone: bad.has(i) ? 'bad' : undefined,
      piece: l || false,
      grab: live && mine ? grab!(tile) : undefined,
      drop: live && !l ? target(draft, i) : undefined,
      ...more,
      className: cx(l ? (mine ? 'z-cross-laid' : 'z-cross-set') : 'z-cross-open', extra),
      content: l ? (
        <>
          {content}
          <span className="z-cross-tile" data-piece={l}>
            {l.toUpperCase()}
          </span>
        </>
      ) : (
        <>
          {content}
          {aimed && (
            <span className="z-cross-aim" data-way={draft!.way}>
              {ARROW}
            </span>
          )}
        </>
      ),
    };
  };

  return (
    <Grid
      rows={g.rows}
      columns={g.cols}
      look="tiles"
      gap={2}
      maxCell={maxCell}
      motion="place"
      label={label}
      className={cx('z-cross', className)}
      cell={draw}
      onCell={live ? draft.press : undefined}
      cursor={live && cursor >= 0 ? cursor : undefined}
      onCursor={live ? draft.point : undefined}
      onKey={
        live
          ? (k) => {
              if (k !== ' ' || cursor < 0) return;
              draft.turn();
              return true;
            }
          : undefined
      }
    />
  );
}

const TOOLS = {
  shuffle: {
    label: 'Shuffle',
    d: 'M3 7h3.5c5 0 6 10 11 10H21M18 14l3 3-3 3M3 17h3.5c1.6 0 2.8-1 3.9-2.4M13.6 9.4C14.7 8 15.9 7 17.5 7H21M18 4l3 3-3 3',
  },
  clear: { label: 'Take back letters', d: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11' },
  turn: { label: 'Turn', d: 'M5 19V9a4 4 0 0 1 4-4h10M15 1.5 19 5l-4 3.5' },
};

/**
 * A small icon button for a draft's tools: `<CrosswordTool draft={d} tool="shuffle" />`.
 * `clear` takes every laid tile back and `turn` switches between across and down.
 */
export function CrosswordTool({
  draft,
  tool,
  disabled,
}: {
  draft: CrosswordDraft;
  tool: 'shuffle' | 'clear' | 'turn';
  disabled?: boolean;
}) {
  const t = TOOLS[tool];
  const off =
    disabled ||
    (tool === 'clear' && (!draft.live || !draft.laid.length)) ||
    (tool === 'turn' && (!draft.live || !draft.turns || (draft.aim < 0 && !draft.laid.length)));
  const label = tool === 'turn' ? `Turn ${draft.way === 'across' ? 'down' : 'across'}` : t.label;
  return (
    <Button
      className="z-cross-tool"
      aria-label={label}
      title={label}
      disabled={off}
      onClick={draft[tool]}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={t.d} />
      </svg>
    </Button>
  );
}
