import { useEffect, useMemo, useRef } from 'react';
import {
  type ChessKind,
  type ChessMove,
  type ChessPromotion,
  chessCell,
  chessPosition,
  chessSquare,
} from '../play/chess';
import { CHESS_ART } from '../play/chessart';
import type { PieceLayer } from '../widget';
import { Button } from './base';
import { type Cell, Grid, useMove } from './grid';
import { useDraft } from './table';

function shape({ d, rect, circle, stroke }: PieceLayer, key: number, className?: string) {
  const line = stroke ? { fill: 'none', strokeWidth: stroke } : {};
  if (rect) {
    const [x, y, width, height, rx] = rect;
    return <rect key={key} {...{ x, y, width, height, rx, className, ...line }} />;
  }
  if (circle) {
    const [cx, cy, r] = circle;
    return <circle key={key} {...{ cx, cy, r, className, ...line }} />;
  }
  return <path key={key} d={d} className={className} {...line} />;
}

/** One chess piece that fills its box. `side` is 0 for white and 1 for black. */
export function ChessPiece({ kind, side = 0 }: { kind: ChessKind; side?: number }) {
  const art = CHESS_ART[kind];
  const black = side === 1;
  return (
    <svg
      className="z-chess-piece"
      viewBox="0 0 100 100"
      data-black={black || undefined}
      aria-hidden="true"
    >
      <g className="z-chess-body">{art.map((l, i) => (l.paint ? null : shape(l, i)))}</g>
      {art.map((l, i) =>
        !l.paint || (l.paint === 'seam' && !black)
          ? null
          : shape(l, i, l.stroke ? 'z-chess-line' : 'z-chess-dot'),
      )}
    </svg>
  );
}

const PROMOTIONS: ChessPromotion[] = ['queen', 'rook', 'bishop', 'knight'];
const ends = (name: string) => [chessCell(name.slice(0, 2)), chessCell(name.slice(2, 4))];

/**
 * A chessboard that plays by tapping a piece and then its square, and asks
 * what a promoted pawn becomes. Without `onMove` it only shows the position.
 */
export function Chessboard({
  fen,
  onMove,
  moves,
  last,
  path,
  flip,
  marks,
  coords = true,
  maxCell,
  label = 'Chessboard',
}: {
  fen: string;
  onMove?: (move: ChessMove) => void;
  /** The moves on offer. Defaults to every legal one. */
  moves?: readonly ChessMove[];
  /** The move just played, such as `e2e4`. Its squares are shaded. */
  last?: string | null;
  /** The move pieces slide along when it isn't `last`, as when one is taken back. */
  path?: string | null;
  /** Puts black at the bottom. */
  flip?: boolean;
  /** Changes to single squares, by cell. A `label` here is added to the square's own. */
  marks?: { [cell: number]: Pick<Cell, 'tone' | 'mark' | 'dim' | 'label' | 'note'> };
  coords?: boolean;
  /** Largest square in pixels, as on `Grid`. */
  maxCell?: number;
  label?: string;
}) {
  const pos = useMemo(() => chessPosition(fen), [fen]);
  const live = !!onMove;
  const legal = useMemo(() => (live ? (moves ?? pos.moves()) : []), [pos, moves, live]);
  const [promote, setPromote] = useDraft<readonly ChessMove[] | null>(null, fen);
  const picker = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const play = (m: ChessMove) => {
    setPromote(null);
    onMove?.(m);
  };
  const sel = useMove(promote ? [] : legal, play, setPromote);

  const promoting = !!promote;
  useEffect(() => {
    if (promoting) picker.current?.querySelector('button')?.focus();
  }, [promoting]);
  const cancel = () => {
    const back = promote?.[0].from;
    setPromote(null);
    if (back !== undefined)
      board.current?.querySelector<HTMLElement>(`[data-cell="${back}"]`)?.focus();
  };

  const shaded = last ? ends(last) : [];
  const king = pos.inCheck() ? pos.king() : -1;
  const paths: number[][] = [];
  const slid = path ?? last;
  if (slid) {
    const [from, to] = ends(slid);
    paths.push([from, to]);
    if (pos.piece(to)?.kind === 'king' && Math.abs(to - from) === 2)
      paths.push(to > from ? [from + 3, from + 1] : [from - 4, from - 1]);
  }

  const cell = (i: number): Cell => {
    const p = pos.piece(i);
    const base = sel.cell(i);
    const target = base.mark ? legal.find((m) => m.from === sel.from && m.to === i) : undefined;
    const { label: extra, ...own } = marks?.[i] ?? {};
    const words = [chessSquare(i)];
    if (p) words.push(`${p.side ? 'black' : 'white'} ${p.kind}`);
    if (i === king) words.push('in check');
    if (extra) words.push(extra);
    if (target) words.push(target.takes ? 'capture here' : 'move here');
    return {
      ...base,
      tone: i === king && !base.selected ? 'bad' : undefined,
      ...own,
      mark: target ? (target.takes ? 'ring' : 'dot') : own.mark,
      className: shaded.includes(i) ? 'z-chess-last' : undefined,
      label: words.join(', '),
      piece: p ? `${p.side}${p.kind}` : false,
      content: p ? (
        <span className="z-chess-man">
          <ChessPiece kind={p.kind} side={p.side} />
        </span>
      ) : undefined,
    };
  };

  return (
    <div className="z-chess" ref={board}>
      <Grid
        columns={8}
        look="checkered"
        coords={coords}
        maxCell={maxCell}
        flip={flip}
        label={label}
        onCell={sel.pick}
        onKey={(k) => {
          if (k !== 'Escape' || sel.from === null) return;
          sel.clear();
          return true;
        }}
        cell={cell}
        paths={paths}
      />
      {promote && (
        <div
          className="z-chess-promote"
          role="dialog"
          aria-label="Promote pawn"
          ref={picker}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancel();
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            const all = [...e.currentTarget.querySelectorAll('button')];
            const at = all.indexOf(document.activeElement as HTMLButtonElement);
            all[(at + step + all.length) % all.length].focus();
          }}
        >
          <div className="z-chess-card">
            <div>
              {PROMOTIONS.map((kind) => {
                const m = promote.find((x) => x.promote === kind);
                return (
                  m && (
                    <Button key={kind} aria-label={`Promote to ${kind}`} onClick={() => play(m)}>
                      <ChessPiece kind={kind} side={pos.side} />
                    </Button>
                  )
                );
              })}
            </div>
            <Button onClick={cancel}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
