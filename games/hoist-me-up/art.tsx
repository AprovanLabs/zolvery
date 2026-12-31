import type { ReactNode } from 'react';

const eyes = (y = 24, dx = 7) => (
  <>
    <circle className="k" cx={24 - dx} cy={y} r="1.6" />
    <circle className="k" cx={24 + dx} cy={y} r="1.6" />
  </>
);
const head = (rx = 16, ry = 14, y = 27) => <ellipse className="f" cx="24" cy={y} rx={rx} ry={ry} />;
const round = (x: number, y: number, r: number) => (
  <>
    <circle className="f" cx={x} cy={y} r={r} />
    <circle className="f" cx={48 - x} cy={y} r={r} />
  </>
);
const both = (d: string, c = 'f') => (
  <>
    <path className={c} d={d} />
    <path className={c} d={d} transform="matrix(-1 0 0 1 48 0)" />
  </>
);

const faces = (): ReactNode[] => [
  // Bear
  <>
    {round(12, 14, 6)}
    {head()}
    {eyes(24)}
    <ellipse className="w" cx="24" cy="32" rx="7" ry="5.5" />
    <circle className="k" cx="24" cy="30.5" r="2" />
  </>,
  // Moose
  <>
    {both('M17 16C8 18 3 12 4 4l5 5 2-6 4 6 4-3z', 'w')}
    {head(11, 15, 29)}
    {eyes(24, 5)}
    <ellipse className="w" cx="24" cy="36" rx="10" ry="7" />
    <path d="M20 36h.1M28 36h.1" />
  </>,
  // Hippo
  <>
    {round(13, 11, 4)}
    {head(13, 12, 20)}
    {eyes(18, 6)}
    <rect className="f" x="5" y="23" width="38" height="19" rx="9.5" />
    <path d="M17 30h.1M31 30h.1M16 36c5 2 11 2 16 0" />
  </>,
  // Giraffe
  <>
    <path d="M19 16V6M29 16V6" />
    <circle className="k" cx="19" cy="6" r="2.5" />
    <circle className="k" cx="29" cy="6" r="2.5" />
    {both('M15 20L4 15c1 6 5 9 11 9z')}
    {head(11, 15, 28)}
    {eyes(24, 5)}
    <ellipse className="w" cx="24" cy="36" rx="10" ry="7" />
    <path d="M20 36h.1M28 36h.1" />
  </>,
  // Goat
  <>
    {both('M18 15C17 8 12 4 7 5c4 3 6 7 6 12z', 'w')}
    {both('M14 22L3 26l12 2z')}
    <path className="w" d="M20 38l4 9 4-9z" />
    {head(12, 14, 27)}
    {eyes(24, 5)}
    <path d="M21 33l3 2 3-2" />
  </>,
  // Pig
  <>
    {both('M10 20L9 7l12 6z')}
    {head(17, 14)}
    {eyes(23, 8)}
    <ellipse className="w" cx="24" cy="31" rx="8" ry="6" />
    <path d="M21 30v2M27 30v2" />
  </>,
  // Dog
  <>
    {head(13, 15)}
    {both('M15 13C6 12 3 24 6 32c5 1 9-6 10-14z', 'w')}
    {eyes(24, 5)}
    <ellipse className="k" cx="24" cy="31" rx="3.5" ry="2.5" />
    <path d="M24 33v3M20 37c2 1 6 1 8 0" />
  </>,
  // Heron
  <>
    <path d="M16 14C10 10 6 11 3 14M15 18C10 17 7 19 5 22" />
    <circle className="f" cx="21" cy="24" r="12" />
    <path className="w" d="M31 20l15 6-15 3z" />
    <circle className="k" cx="24" cy="22" r="1.8" />
  </>,
  // Cat
  <>
    <path className="f" d="M8 28L9 8l10 7h10l10-7 1 20c0 9-7 14-16 14S8 37 8 28z" />
    {eyes(26)}
    <path d="M22 31h4l-2 2zM24 33c-1 3-4 3-5 2M24 33c1 3 4 3 5 2M4 29l8 1M44 29l-8 1" />
  </>,
  // Tortoise
  <>
    <path className="w" d="M4 36C4 14 44 14 44 36z" />
    <path d="M17 22l3 8h8l3-8M20 30l-3 6M28 30l3 6" />
    <circle className="f" cx="24" cy="35" r="9" />
    {eyes(34, 3.5)}
    <path d="M22 39h4" />
  </>,
  // Rabbit
  <>
    <ellipse className="f" cx="18" cy="12" rx="4.5" ry="10" />
    <ellipse className="f" cx="30" cy="12" rx="4.5" ry="10" />
    {head(14, 12, 31)}
    {eyes(29, 6)}
    <path d="M22 34h4l-2 2zM24 36v3" />
  </>,
  // Mouse
  <>
    {round(12, 15, 9)}
    {head(13, 12, 30)}
    {eyes(28, 5)}
    <circle className="k" cx="24" cy="35" r="2.2" />
  </>,
  // Frog
  <>
    {round(14, 17, 7)}
    {head(19, 12, 30)}
    <circle className="w" cx="14" cy="17" r="5" />
    <circle className="w" cx="34" cy="17" r="5" />
    {eyes(17, 10)}
    <path d="M13 31c6 6 16 6 22 0" />
  </>,
  // Owl
  <>
    <path className="f" d="M8 8l9 6h14l9-6v22c0 8-7 13-16 13S8 38 8 30z" />
    <circle className="w" cx="17" cy="25" r="6.5" />
    <circle className="w" cx="31" cy="25" r="6.5" />
    {eyes(25)}
    <path className="w" d="M21 31h6l-3 5z" />
  </>,
];

export const Critter = ({ who }: { who: number }) => (
  <svg className="h-art" viewBox="0 0 48 48" aria-hidden="true">
    {faces()[who]}
  </svg>
);

const snacks = (): ReactNode[] => [
  // Cookie
  <>
    <circle className="s" cx="24" cy="24" r="17" />
    <path d="M17 17h.1M30 16h.1M24 25h.1M16 29h.1M31 30h.1" strokeWidth="5" />
  </>,
  // Cupcake
  <>
    <path className="w" d="M11 26h26l-4 16H15z" />
    <path className="s" d="M9 26c-2-8 5-11 8-11 1-8 13-8 14 0 3 0 10 3 8 11z" />
    <circle className="k" cx="24" cy="8" r="3" />
  </>,
  // Cheese
  <>
    <path className="s" d="M6 22L32 9l10 13v16H6z" />
    <path d="M6 22h36" />
    <circle className="w" cx="16" cy="30" r="3" />
    <circle className="w" cx="31" cy="31" r="2" />
  </>,
];
export const SNACK_NAMES = ['cookie', 'cupcake', 'cheese'];

export const Treat = ({ kind }: { kind: number }) => (
  <svg className="h-art" viewBox="0 0 48 48" aria-hidden="true">
    {snacks()[kind % 3]}
  </svg>
);
