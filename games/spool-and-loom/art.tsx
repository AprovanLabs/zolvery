import type { CardFaces } from 'zolvery';
import { isLoom, KIND_NAMES, kindOf, threadOf, type Weave } from './rules';

/** One solid silhouette per kind on a 24-unit square: a fleece, a flax flower, a moth. */
const SYMBOLS = [
  'M6.6 19.5a4.8 4.8 0 0 1-2.4-8.9 5 5 0 0 1 5.6-6.4 5.2 5.2 0 0 1 8.4 2.6 4.6 4.6 0 0 1 3.2 6.6 4.6 4.6 0 0 1-3.9 6.1z',
  'M12 12C8.6 9.4 8.4 4.4 12 1.2c3.6 3.2 3.4 8.2 0 10.8zm0 0c1.4-4 6.1-5.8 10.3-3.3-1.9 4.4-6.7 5.7-10.3 3.3zm0 0c4.3.1 7.4 4 6.3 8.7-4.7-.4-7.5-4.6-6.3-8.7zm0 0c1.2 4.1-1.6 8.3-6.3 8.7C4.6 16 7.7 12.1 12 12zm0 0c-3.6 2.4-8.4 1.1-10.3-3.3C5.9 6.2 10.6 8 12 12z',
  'M10.6 9.5C8 5.6 4.4 3.4 1.5 3.6c-.6 4.6.6 8.6 4 10-2.6 1.6-2.8 5.2-.6 7 2.6.4 4.8-2 5.7-5.2zm2.8 0c2.6-3.9 6.2-6.1 9.1-5.9.6 4.6-.6 8.6-4 10 2.6 1.6 2.8 5.2.6 7-2.6.4-4.8-2-5.7-5.2zM12 6.5c1 0 1.5 1.2 1.5 3v8c0 1.8-.7 3-1.5 3s-1.5-1.2-1.5-3v-8c0-1.8.5-3 1.5-3z',
];

/** The symbol of a kind of thread, the size of the text around it. */
export function KindMark({ kind }: { kind: number }) {
  return (
    <svg className="sl-symbol" viewBox="0 0 24 24" aria-hidden="true">
      <path d={SYMBOLS[kind]} fill="currentColor" />
    </svg>
  );
}

const placed = (kind: number, x: number, y: number, size: number) => (
  <path
    className="sl-ink"
    d={SYMBOLS[kind]}
    transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`}
  />
);

/** A small loom: two posts, a beam, and woven cloth. */
const LOOM = 'M4 21V4M20 21V4M2 5h20M4 17h16M9.5 5v12M14.5 5v12M4 11h16';

export function LoomMark() {
  return (
    <svg className="sl-symbol sl-loommark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={LOOM} />
    </svg>
  );
}

export function SpoolMark() {
  return (
    <svg className="sl-symbol sl-loommark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4h14M5 20h14M8 4v16M16 4v16M8 10l8-2M8 15l8-2" />
    </svg>
  );
}

export function Arrow() {
  return (
    <svg className="sl-symbol sl-arrow" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

export const nameOf = (c: Weave) =>
  isLoom(c)
    ? `${KIND_NAMES[kindOf(c)]} loom`
    : `${threadOf(c)} ${KIND_NAMES[kindOf(c)].toLowerCase()}`;

/** One small spool for each thread on the card. */
function spoolFace(n: number) {
  const w = n === 1 ? 24 : n === 2 ? 18 : 11;
  const gap = n === 3 ? 7 : 8;
  return Array.from({ length: n }, (_, i) => {
    const x = 30 + (i - (n - 1) / 2) * (w + gap);
    const l = x - w / 2 + 2;
    const r = x + w / 2 - 2;
    return (
      <g key={i}>
        <rect className="sl-wound" x={l} y="40" width={r - l} height="24" />
        <path
          className="sl-wind"
          d={[45, 51, 57].map((y) => `M${l} ${y + 2.5}L${r} ${y}`).join('')}
        />
        <path className="sl-rim" d={`M${x - w / 2} 39h${w}M${x - w / 2} 65h${w}`} />
      </g>
    );
  });
}

function loomFace(kind: number) {
  return (
    <>
      <path className="sl-warp" d="M18 31v33M24 31v33M30 31v33M36 31v33M42 31v33" />
      <path className="sl-frame" d="M10 29v38M50 29v38M7 31h46M10 65h40" />
      <rect className="sl-cloth" x="15" y="35" width="30" height="26" rx="4" />
      {placed(kind, 30, 48, 21)}
    </>
  );
}

export const FACES: CardFaces<Weave> = {
  draw: (c) => (
    <svg
      viewBox="0 0 60 86"
      className="sl-face"
      data-loom={isLoom(c) || undefined}
      aria-hidden="true"
    >
      {isLoom(c) ? (
        <text className="sl-times" x="30" y="21" textAnchor="middle">
          Loom
        </text>
      ) : (
        <text className="sl-count" x="16" y="29" textAnchor="middle">
          {threadOf(c)}
        </text>
      )}
      {!isLoom(c) && placed(kindOf(c), 42, 20, 22)}
      {isLoom(c) ? loomFace(kindOf(c)) : spoolFace(threadOf(c))}
      <text className="sl-word" x="30" y="80" textAnchor="middle">
        {KIND_NAMES[kindOf(c)]}
      </text>
    </svg>
  ),
  name: nameOf,
  back: 'Hidden card',
  className: 'sl-card',
};
