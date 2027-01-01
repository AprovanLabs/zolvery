import { type CardFaces, Figure } from 'zolvery';
import { isLoom, KIND_NAMES, kindOf, threadOf, type Weave } from './rules';

const artOf = (kind: number) => KIND_NAMES[kind].toLowerCase();

/** The symbol of a kind of thread, the size and color of the text around it. */
export function KindMark({ kind }: { kind: number }) {
  return <Figure art={artOf(kind)} still className="sl-symbol" />;
}

export function LoomMark() {
  return <Figure art="loom" still className="sl-symbol" />;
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
      {isLoom(c) ? (
        <Figure art={`${artOf(kindOf(c))}-loom`} still at={[4, 22, 52]} />
      ) : (
        <>
          <Figure art={artOf(kindOf(c))} still at={[31, 9, 22]} />
          {spoolFace(threadOf(c))}
        </>
      )}
      <text className="sl-word" x="30" y="80" textAnchor="middle">
        {KIND_NAMES[kindOf(c)]}
      </text>
    </svg>
  ),
  name: nameOf,
  back: 'Hidden card',
  className: 'sl-card',
};
