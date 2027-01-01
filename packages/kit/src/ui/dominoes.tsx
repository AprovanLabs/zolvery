import type { KeyboardEvent, ReactNode } from 'react';
import type { PlayingCard } from '../play/cards';
import {
  type Domino,
  type DominoEnd,
  dominoHalves,
  dominoId,
  dominoName,
  type DominoLine as Line,
  lineEnds,
} from '../play/dominoes';
import { cx, type Piece } from './base';
import { type CardFaces, Face } from './face';
import { type Box2, frameOf, snake } from './snake';
import { useSound } from './sound';

const U = 40;
const SPOTS: Record<number, string> = {
  0: '',
  1: '4',
  2: '26',
  3: '246',
  4: '0268',
  5: '02468',
  6: '023568',
  7: '0234568',
  8: '01235678',
  9: '012345678',
};

function Pips({ n, x, y, across }: { n: number; x: number; y: number; across?: boolean }) {
  return (
    <g className="z-dom-pips" data-pips={n}>
      {[...SPOTS[n]].map((k) => {
        const c = Number(k) % 3;
        const r = Math.floor(Number(k) / 3);
        const [i, j] = across ? [r, c] : [c, r];
        return <circle key={k} cx={x + 10 + i * 10} cy={y + 10 + j * 10} r={4.2} />;
      })}
    </g>
  );
}

const art = (d: Domino) => {
  const [a, b] = dominoHalves(d);
  return (
    <svg className="z-dom-art" viewBox={`0 0 ${U} ${U * 2}`} aria-hidden="true">
      <Pips n={a} x={0} y={0} />
      <path className="z-dom-bar" d={`M7 ${U}h26`} />
      <Pips n={b} x={0} y={U} />
    </svg>
  );
};

/** Draws dominoes in `<Hand faces={DOMINO_FACES} layout="rack">` and `<Spread>`. */
export const DOMINO_FACES: CardFaces<Domino> = {
  draw: art,
  name: dominoName,
  back: 'Face-down domino',
  className: 'z-dom',
  ratio: 2,
  material: 'stone',
};

/** One upright domino, such as `<DominoFace tile="36" />`. Null is face down. */
export function DominoFace({
  tile,
  ...piece
}: Piece & {
  tile: Domino | null;
  small?: boolean;
  label?: string;
  mark?: boolean | string;
}) {
  return <Face {...piece} card={tile as unknown as PlayingCard | null} own={DOMINO_FACES} />;
}

export interface DominoTarget {
  /** Short text in the place, such as the points it scores. */
  note?: ReactNode;
  label?: string;
  /** Fills the place in, as for a play that scores. */
  strong?: boolean;
}

const size = (b: Box2) => ({ w: (b.across ? 2 : 1) * U, h: (b.across ? 1 : 2) * U });

/**
 * A line of dominoes on the table. It winds to fit and shrinks as it grows.
 * `ends` offers places past either end, and `onEnd` hears which was picked.
 * An empty line offers its `right` end in the middle.
 */
export function DominoBoard({
  line,
  ends,
  onEnd,
  last,
  note,
  span = 16,
  label = 'Dominoes',
  empty,
  className,
}: {
  line: Line;
  ends?: Partial<Record<DominoEnd, DominoTarget>>;
  onEnd?: (end: DominoEnd) => void;
  /** The domino laid last, which is pointed out. */
  last?: Domino | null;
  /** Short text pinned to the `last` domino, such as the points it scored. */
  note?: ReactNode;
  /** Width of the layout in half dominoes. */
  span?: number;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const s = snake(line, span);
  const spots: Record<DominoEnd, Box2 | null> = {
    left: s.left,
    right: s.right ?? { x: -1, y: 0, across: true },
  };
  // The frame always holds both open places, so offering them moves nothing.
  const f = frameOf(s);
  const pad = 14;
  const view = `${f.x * U - pad} ${f.y * U - pad} ${f.w * U + pad * 2} ${f.h * U + pad * 2}`;
  const marked = last ? dominoId(last) : null;
  const n = s.laid.length;
  useSound(n, (was, now) => now > was && { sound: 'place', material: 'stone' });
  const pinned = note != null && marked ? s.laid.find((t) => dominoId(t.tile) === marked) : null;

  const open = lineEnds(line);
  const said = open ? `${n} laid. Open ends ${open[0]} and ${open[1]}.` : 'No dominoes laid.';

  const target = (end: DominoEnd) => {
    const t = ends?.[end];
    const b = spots[end];
    if (!t || !b || !onEnd) return null;
    const { w, h } = size(b);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      onEnd(end);
    };
    return (
      // biome-ignore lint/a11y/useSemanticElements: drawn inside an SVG
      <g
        key={end}
        className="z-dom-end"
        data-end={end}
        data-strong={t.strong || undefined}
        role="button"
        tabIndex={0}
        aria-label={t.label ?? `Play on the ${end} end`}
        transform={`translate(${b.x * U} ${b.y * U})`}
        onClick={() => onEnd(end)}
        onKeyDown={key}
      >
        <rect x={-14} y={-14} width={w + 28} height={h + 28} fill="transparent" />
        <rect className="z-dom-spot" x={2} y={2} width={w - 4} height={h - 4} rx={7} />
        {t.note != null && (
          <text
            x={w / 2}
            y={h / 2}
            dy="0.35em"
            textAnchor="middle"
            data-tall={!b.across || undefined}
          >
            {t.note}
          </text>
        )}
      </g>
    );
  };

  return (
    <div className={cx('z-domboard z-grow', className)} data-material="stone">
      {/* biome-ignore lint/a11y/useSemanticElements: an SVG holds the pieces */}
      <svg viewBox={view} role="group" aria-label={label}>
        <svg role="img" aria-label={said} overflow="visible">
          {s.laid.map((t) => {
            const { w, h } = size(t);
            const id = dominoId(t.tile);
            return (
              <g
                key={id}
                className="z-dom-laid"
                data-last={id === marked || undefined}
                data-open={(n > 1 && (t.index === 0 || t.index === n - 1)) || undefined}
                transform={`translate(${t.x * U} ${t.y * U})`}
              >
                <g className="z-dom-body">
                  <rect
                    className="z-dom-side"
                    x={1.5}
                    y={4.5}
                    width={w - 3}
                    height={h - 3}
                    rx={7}
                  />
                  <rect
                    className="z-dom-face"
                    x={1.5}
                    y={1.5}
                    width={w - 3}
                    height={h - 3}
                    rx={7}
                  />
                  <path className="z-dom-bar" d={t.across ? `M${U} 8v24` : `M8 ${U}h24`} />
                  <Pips n={t.a} x={0} y={0} across={t.across} />
                  <Pips n={t.b} x={t.across ? U : 0} y={t.across ? 0 : U} across={t.across} />
                </g>
              </g>
            );
          })}
          {pinned && (
            <g
              key={marked}
              className="z-dom-note"
              transform={`translate(${pinned.x * U + size(pinned).w / 2} ${pinned.y * U - 2})`}
            >
              <g className="z-dom-body">
                <rect x={-24} y={-13} width={48} height={26} rx={13} />
                <text dy="0.35em" textAnchor="middle">
                  {note}
                </text>
              </g>
            </g>
          )}
        </svg>
        {target('left')}
        {target('right')}
      </svg>
      {!n && !ends?.right && empty && <span className="z-empty">{empty}</span>}
    </div>
  );
}
