import type { ReactNode } from 'react';
import type { Seat } from '../api';
import { cx, seatColor, vars } from './base';
import { type Cell, Token, useMove } from './grid';
import { useDraft } from './table';

/** One piece in a `Tower`. */
export interface TowerLayer {
  seat?: Seat;
  /** `light`, `dark`, or any CSS color. */
  color?: 'light' | 'dark' | (string & {});
  /** Draws a stripe on the edge of this piece, to tell a special one apart. */
  striped?: boolean;
}

const layerFill = (l: TowerLayer) =>
  l.color === 'light'
    ? 'var(--z-paper)'
    : l.color === 'dark'
      ? 'var(--z-ink)'
      : (l.color ?? (l.seat === undefined ? 'var(--z-paper)' : seatColor(l.seat)));

/** At most `most` layers, keeping the bottom, the top, and every change of color it can. */
export function shownLayers<T extends TowerLayer>(layers: readonly T[], most: number): T[] {
  if (layers.length <= most) return layers.slice();
  const keep = new Set<number>([0, layers.length - 1]);
  for (let i = layers.length - 2; i > 0 && keep.size < most; i--)
    if (layerFill(layers[i]) !== layerFill(layers[i + 1])) keep.add(i);
  for (let i = layers.length - 2; i > 0 && keep.size < most; i--) keep.add(i);
  return [...keep].sort((a, b) => a - b).map((i) => layers[i]);
}

/**
 * A pile of pieces seen from the side, such as chips or a tower. `layers` run
 * from the bottom up, each a seat or a `TowerLayer`. `children` sit on top.
 * It fills a grid cell and moves as one piece.
 */
export function Tower({
  layers,
  shape = 'disc',
  crowned,
  marked,
  count,
  ground,
  size,
  label,
  className,
  children,
}: {
  layers: readonly (Seat | TowerLayer)[];
  shape?: 'disc' | 'square';
  /** Draws a ring on the top piece. */
  crowned?: boolean;
  /** Adds the top seat's own shape, as on `Token`. */
  marked?: boolean;
  /** Shows how many pieces there are. Defaults to showing it from five up. */
  count?: boolean;
  /**
   * Draws the layers as fixed ground, such as raised terrain. `children`
   * stand on top and move by themselves. With no layers they stand on the floor.
   */
  ground?: boolean;
  /** Width in pixels. Defaults to most of a cell. */
  size?: number;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  if (!layers.length && !ground) return null;
  const all = layers.map((l) => (typeof l === 'number' ? { seat: l } : l));
  if (ground) {
    const blocks = shownLayers(all, 7);
    return (
      <span
        className={cx('z-ground', className)}
        data-shape={shape}
        {...(label ? { role: 'img', 'aria-label': label } : {})}
        style={vars({
          '--z-s': size === undefined ? undefined : `${size}px`,
          '--z-rise': Math.min(0.13, 0.52 / Math.max(1, blocks.length)),
          '--z-under': blocks.length,
        })}
      >
        {blocks.map((l, i) => (
          <i
            key={i}
            data-striped={l.striped || undefined}
            style={vars({ '--z-fill': layerFill(l), '--z-at': i })}
          />
        ))}
        <span className="z-ground-top">{children}</span>
        {all.length > 0 && (count ?? all.length >= 5) && <b>{all.length}</b>}
      </span>
    );
  }
  const shown = shownLayers(all, 7);
  const head = all[all.length - 1];
  const under = shown.slice(0, -1);
  // Taller piles pack their layers closer.
  const rise = Math.min(0.17, 0.62 / Math.max(1, under.length));
  const fill = layerFill(head);
  return (
    <span
      className={cx('z-tower', className)}
      data-piece={`tower${fill}`}
      data-side={fill}
      data-shape={shape}
      data-tall={under.length > 0 || undefined}
      {...(label ? { role: 'img', 'aria-label': label } : {})}
      style={vars({
        '--z-s': size === undefined ? undefined : `${size}px`,
        '--z-rise': rise,
        '--z-under': under.length,
      })}
    >
      {under.map((l, i) => (
        <i
          key={i}
          data-striped={l.striped || undefined}
          style={vars({ '--z-fill': layerFill(l), '--z-at': i })}
        />
      ))}
      <Token seat={head.seat} color={head.color} shape={shape} crowned={crowned} marked={marked}>
        {children}
      </Token>
      {(count ?? all.length >= 5) && <b>{all.length}</b>}
    </span>
  );
}

/** A move along a path of cells, such as a chain of jumps. */
export interface Chain {
  path: readonly number[];
}

/** One place a player may press next while choosing a chain. */
export interface ChainStep<M extends Chain> {
  from: number;
  to: number;
  /** The path chosen so far, this step included. */
  path: number[];
  /** The move this step finishes. */
  done?: M;
}

/**
 * The next steps open after `chosen`, an empty list before any. Besides each
 * next stop, the end of a chain is offered when only one chain ends there.
 */
export function chainSteps<M extends Chain>(
  moves: readonly M[],
  chosen: readonly number[],
): ChainStep<M>[] {
  const mid = chosen.length > 1;
  const k = mid ? chosen.length : 1;
  const open = mid
    ? moves.filter((m) => m.path.length > k && chosen.every((c, i) => m.path[i] === c))
    : moves;
  const out: ChainStep<M>[] = [];
  const has = (from: number, to: number) => out.some((s) => s.from === from && s.to === to);
  for (const m of open) {
    const from = m.path[0];
    const to = m.path[k];
    if (has(from, to)) continue;
    out.push({
      from,
      to,
      path: m.path.slice(0, k + 1),
      done: m.path.length === k + 1 ? m : undefined,
    });
  }
  for (const m of open) {
    const from = m.path[0];
    const to = m.path[m.path.length - 1];
    if (to === from || to === m.path[k - 1] || has(from, to)) continue;
    if (open.some((o) => o !== m && o.path[0] === from && o.path[o.path.length - 1] === to))
      continue;
    out.push({ from, to, path: m.path.slice(), done: m });
  }
  return out;
}

const UNCHOSEN: number[] = [];

/**
 * `useMove` for moves along a `path`, such as several jumps in one turn. The
 * player picks each stop in turn, or the end when only one path leads there.
 * Partway through, `chosen` holds the path so far and `from` is where the piece stands.
 */
export function useChain<M extends Chain>(moves: readonly M[], onMove: (move: M) => void) {
  const [draft, setDraft] = useDraft(UNCHOSEN);
  const steps = chainSteps(moves, draft);
  const chosen = draft.length > 1 && steps.length ? draft : UNCHOSEN;
  const mid = chosen.length > 1;
  const list = mid || !draft.length ? steps : chainSteps(moves, UNCHOSEN);
  const go = (s: ChainStep<M>) => {
    if (s.done) onMove(s.done);
    else setDraft(s.path);
  };
  const sel = useMove(mid ? [] : list, go);
  const from = mid ? chosen[chosen.length - 1] : sel.from;
  const clear = () => {
    setDraft(UNCHOSEN);
    sel.clear();
  };
  return {
    from,
    chosen,
    /** A move that follows `chosen`, for showing what has happened so far. */
    along: mid ? (moves.find((m) => chosen.every((c, i) => m.path[i] === c)) ?? null) : null,
    targets: from === null ? [] : list.filter((s) => s.from === from).map((s) => s.to),
    clear,
    pick: (i: number) => {
      if (!mid) return sel.pick(i);
      const s = list.find((x) => x.to === i);
      if (s) go(s);
      else clear();
    },
    cell: (i: number): Pick<Cell, 'selected' | 'mark' | 'disabled'> => {
      if (!mid) return sel.cell(i);
      const target = list.some((s) => s.to === i);
      return {
        selected: i === from || undefined,
        mark: target ? 'dot' : undefined,
        disabled: !target && i !== from,
      };
    },
  };
}
