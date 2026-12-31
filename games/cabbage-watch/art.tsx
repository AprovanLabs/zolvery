// Drawings for Cabbage Watch, in the kit's 48 by 48 figure style.

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';

export function Cabbage() {
  return (
    <svg className="z-figure cb-cabbage" data-name="cabbage" viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M24 43C11 43 4 35 5 25c1-6 4-9 8-10 1-6 6-9 11-9s10 3 11 9c4 1 7 4 8 10 1 10-6 18-19 18z"
        fill="var(--cb-leaf)"
      />
      <path
        d="M24 12c7 0 11 6 11 13 0 8-5 14-11 18-6-4-11-10-11-18 0-7 4-13 11-13z"
        fill="var(--cb-heart)"
      />
      <path d="M24 39V24m0 8-5-5m5 1 5-5" fill="none" strokeWidth="2.2" />
      <path d="M6 22c8 1 14 8 18 21C12 43 5 36 5 27z" fill="var(--cb-leaf)" />
      <path d="M42 22c-8 1-14 8-18 21 12 0 19-7 19-16z" fill="var(--cb-leaf)" />
    </svg>
  );
}

export function Gardener() {
  return (
    <svg
      className="z-figure cb-gardener"
      data-name="gardener"
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <path d="M10 44v-5c0-7 6-10 14-10s14 3 14 10v5z" fill="var(--cb-coat)" />
      <path d="M18 31v6h12v-6" fill="none" stroke={PAPER} strokeWidth="2.4" />
      <path d="M24 13a9.5 9.5 0 1 0 .01 0z" fill={PAPER} />
      <path d="M20.5 24h.01M27.5 24h.01" strokeWidth="3.4" />
      <path d="M14 17c0-8 4-12 10-12s10 4 10 12z" fill="var(--cb-hat)" />
      <path d="M6 18c6-3 30-3 36 0-6 3-30 3-36 0z" fill="var(--cb-hat)" />
    </svg>
  );
}

/** A goat seen from the side, facing right. */
function Side() {
  return (
    <>
      <path d="M13 33v9M19 34v8M28 34v8M34 32v10" fill="none" strokeWidth="3.6" />
      <path d="M9 21 5 16" fill="none" />
      <path d="M36 12c-1-6-5-9-10-9 3 2 5 6 5 10z" fill={INK} />
      <path d="M40 26l1 9-5-6z" fill={INK} />
      <path
        d="M8 26c0-6 4-9 10-9h11l3-6c2-3 7-3 9 1l4.5 9.5c1 3-1 5-4 5L37 25c0 7-3 11-9 11H17c-6 0-9-4-9-10z"
        fill={PAPER}
      />
      <path d="M38.5 16.5h.01" strokeWidth="3.6" />
      <path d="M33 15l-6 1.5 5 3z" fill={PAPER} strokeWidth="2.2" />
    </>
  );
}

/** A goat coming toward the viewer. */
function Front() {
  return (
    <>
      <path d="M13 30v10M35 30v10" fill="none" strokeWidth="3.8" />
      <path d="M9 22c0-8 6-13 15-13s15 5 15 13v5c0 5-4 8-9 8H18c-5 0-9-3-9-8z" fill={PAPER} />
      <path
        d="M20 18c-1-7-5-11-10-12 3 4 4 8 4 13zM28 18c1-7 5-11 10-12-3 4-4 8-4 13z"
        fill={INK}
      />
      <path d="M16 22 6 25l10 3zM32 22l10 3-10 3z" fill={PAPER} strokeWidth="2.4" />
      <path d="M21 38l3 8 3-8z" fill={INK} />
      <path d="M15 24c0-6 4-8 9-8s9 2 9 8l-3.5 12c-1 3-3 4-5.5 4s-4.5-1-5.5-4z" fill={PAPER} />
      <path d="M20 25h.01M28 25h.01" strokeWidth="3.6" />
      <path d="M22 35h4" strokeWidth="2.4" />
    </>
  );
}

/** A goat running away from the viewer. */
function Back() {
  return (
    <>
      <path d="M20 13c-1-6-4-9-9-10 3 3 4 7 4 11zM28 13c1-6 4-9 9-10-3 3-4 7-4 11z" fill={INK} />
      <path d="M17 15 8 17l9 3zM31 15l9 2-9 3z" fill={PAPER} strokeWidth="2.4" />
      <path d="M17 24v-8c0-5 3-7 7-7s7 2 7 7v8z" fill={PAPER} />
      <path d="M17 36v8M31 36v8" fill="none" strokeWidth="3.8" />
      <path d="M11 30c0-7 5-12 13-12s13 5 13 12c0 6-5 10-13 10s-13-4-13-10z" fill={PAPER} />
      <path d="M24 29c-3-3-3-7 0-10 3 3 3 7 0 10z" fill={PAPER} strokeWidth="2.4" />
    </>
  );
}

// The number rides behind each goat, clear of its head.
const SPOT = [
  [9, 40],
  [9, 10],
  [9, 9],
  [39, 10],
];

export function Goat({ n, face }: { n: number; face: number }) {
  const [x, y] = SPOT[face];
  return (
    <svg className="z-figure cb-goat" data-name="goat" viewBox="0 0 48 48" aria-hidden="true">
      {face === 0 ? (
        <Back />
      ) : face === 2 ? (
        <Front />
      ) : face === 1 ? (
        <Side />
      ) : (
        <g transform="translate(48 0) scale(-1 1)">
          <Side />
        </g>
      )}
      <circle cx={x} cy={y} r="9" fill={INK} stroke={PAPER} strokeWidth="1.8" />
      <text x={x} y={y} dy="0.36em" textAnchor="middle" fill={PAPER} stroke="none" fontSize="14">
        {n}
      </text>
    </svg>
  );
}
