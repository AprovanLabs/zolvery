// Drawings for Toad and Thistle, in the kit's 48 by 48 figure style.

const PAPER = 'var(--z-paper)';
const BODY = 'var(--tt-body, var(--z-paper))';

/** Soft ground for pond, thistle, and clover. */
export const TINTS = ['#cfe2ff', '#e6d9ff', '#d3efcf'];

const Eyes = ({ y, gap, happy }: { y: number; gap: number; happy?: boolean }) =>
  happy ? (
    <path
      d={`M${24 - gap - 2.6} ${y + 1}q2.6-4 5.2 0M${24 + gap - 2.6} ${y + 1}q2.6-4 5.2 0`}
      fill="none"
      strokeWidth="2.4"
    />
  ) : (
    <path d={`M${24 - gap} ${y}h.01M${24 + gap} ${y}h.01`} strokeWidth="3.8" />
  );

function Toad({ happy }: { happy?: boolean }) {
  return (
    <>
      <path d="M8 41c-3 0-4-3-2-5M40 41c3 0 4-3 2-5" fill="none" />
      <path
        d="M5 32c0-6 2-10 5-12a6.5 6.5 0 0 1 12-5q2-.5 4 0a6.5 6.5 0 0 1 12 5c3 2 5 6 5 12 0 7-8 10-19 10S5 39 5 32z"
        fill={BODY}
      />
      <circle cx="16" cy="18" r="4" fill={PAPER} strokeWidth="2" />
      <circle cx="32" cy="18" r="4" fill={PAPER} strokeWidth="2" />
      <Eyes y={18} gap={8} happy={happy} />
      <path d={happy ? 'M17 28q7 7 14 0' : 'M17 29q7 2 14 0'} fill="none" />
      <path d="M11 28h.01M37 28h.01M24 21h.01" strokeWidth="2.6" opacity="0.45" />
      <path d="M16 36q8 3 16 0" fill="none" strokeWidth="2" opacity="0.45" />
      <path d="M13 41v3M17 42v2.5M31 42v2.5M35 41v3" fill="none" />
    </>
  );
}

function Bee({ happy }: { happy?: boolean }) {
  return (
    <>
      <path d="M20 14l-3-7M28 14l3-7" fill="none" />
      <path
        d="M13 22C3 20 2 10 8 10c5 0 9 5 10 8zM35 22c10-2 11-12 5-12-5 0-9 5-10 8z"
        fill={PAPER}
      />
      <path d="M24 42v4" />
      <ellipse cx="24" cy="28" rx="13" ry="14.5" fill={BODY} />
      <path d="M12.5 33q11.5 4 23 0M16 39q8 2.5 16 0" fill="none" strokeWidth="3.4" />
      <Eyes y={23} gap={5} happy={happy} />
      <path d={happy ? 'M20 27.5q4 4 8 0' : 'M22 28.5h4'} fill="none" strokeWidth="2.2" />
    </>
  );
}

function Snail({ happy }: { happy?: boolean }) {
  return (
    <>
      <path d="M35 24l-2-9M40 24l3-9" fill="none" strokeWidth="2.4" />
      <path d="M33 14h.01M43 14h.01" strokeWidth="4.5" />
      <path d="M4 41c3-5 8-6 14-6h13c1-6 2-12 7-12s7 5 7 10c0 5-3 8-8 8z" fill={PAPER} />
      <circle cx="19" cy="26" r="13" fill={BODY} />
      <path d="M19 26c2-2 5 0 4 3-1 4-8 4-10-1-2-6 4-11 10-9 5 2 7 7 6 11" fill="none" />
      {happy ? (
        <path d="M36.5 29q2-3 4 0M36 33q3 3 6 0" fill="none" strokeWidth="2" />
      ) : (
        <path d="M38.5 28.5h.01" strokeWidth="3.4" />
      )}
    </>
  );
}

const LIFE = [Toad, Bee, Snail];

export function Creature({ kind, happy }: { kind: number; happy?: boolean }) {
  const Draw = LIFE[kind];
  return (
    <svg
      className="z-figure tt-life"
      data-kind={kind}
      data-happy={happy || undefined}
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <Draw happy={happy} />
    </svg>
  );
}

const LAND = [
  // Pond: ripples.
  <path
    key="p"
    d="M7 17q4.25-5 8.5 0t8.5 0 8.5 0 8.5 0M7 26q4.25-5 8.5 0t8.5 0 8.5 0 8.5 0M12 35q4-5 8 0t8 0 8 0"
  />,
  // Thistle: a spiky bloom.
  <path
    key="t"
    d="M24 43V29M15 22l-4-12 7 5 1-9 5 7 5-7 1 9 7-5-4 12zM15 22h18c0 6-4 9-9 9s-9-3-9-9zM24 39q-8 0-10-6 7 0 10 6"
  />,
  // Clover: three leaves.
  <path
    key="c"
    d="M24 25a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM24 25a7 7 0 1 1-12 7 7 7 0 0 1 12-7zM24 25a7 7 0 1 0 12 7 7 7 0 0 0-12-7zM24 25v18"
  />,
];

export function Ground({ kind }: { kind: number }) {
  return (
    <svg className="tt-land" data-kind={kind} viewBox="0 0 48 48" aria-hidden="true">
      {LAND[kind]}
    </svg>
  );
}

/** A swatch of ground with its mark. */
export function Swatch({ kind }: { kind: number }) {
  return (
    <span className="tt-swatch" style={{ background: TINTS[kind] }}>
      <Ground kind={kind} />
    </span>
  );
}
