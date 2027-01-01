import { Figure, type FigureLayers } from 'zolvery';
import { EVERY, TOP } from './sandbar';

const SHELL: FigureLayers = [
  'bM16 39c-7-4-13-10-13-18 0-5 3-9 8-11 2-4 7-6 13-6s11 2 13 6c5 2 8 6 8 11 0 8-6 14-13 18l1 5H15z',
  'fM20 40l-8-8M28 40l8-8M24 41v-6',
];

const CRAB: FigureLayers = [
  'sM13 33 6 39M16 37l-3 7M35 33l7 6M32 37l3 7M14 25 10 20M34 25l4-5',
  'bM10 22c-5 0-7-4-7-8 0-4 2-7 5-8l1 7 5-4c2 6 1 13-4 13z',
  'bM38 22c5 0 7-4 7-8 0-4-2-7-5-8l-1 7-5-4c-2 6-1 13 4 13z',
  'bM10 31c0-8 6-13 14-13s14 5 14 13-6 10-14 10-14-2-14-10z',
  'kM17 27a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0zM26.4 27a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0z',
  'sM20.5 33q3.5 3 7 0',
];

/** Low sand is dark and wet, high sand pale and dry. */
export const sand = (height: number) =>
  `color-mix(in srgb, #cf9a62 ${Math.round(100 - ((height - 1) / (TOP - 1)) * 90)}%, #fffaf0)`;

export const Shell = ({ worth }: { worth: number }) => (
  <span className="cw-shell">
    <Figure layers={SHELL} color="var(--z-paper)" />
    <b>{worth}</b>
  </span>
);

export const Crab = () => <Figure layers={CRAB} seat={1} className="cw-crab" />;

export const Ripple = () => (
  <svg className="cw-ripple" viewBox="0 0 40 16" aria-hidden="true">
    <path d="M4 6q4-4 8 0t8 0 8 0 8 0M10 13q3.5-3.5 7 0t7 0 7 0" />
  </svg>
);

/** Water lapping over the foot of sand that floods next. */
export const Surf = () => (
  <svg className="cw-surf" viewBox="0 0 60 20" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 4q7.5-5 15 0t15 0 15 0 15 0v16H0z" />
    <path className="cw-crest" d="M0 4q7.5-5 15 0t15 0 15 0 15 0" />
  </svg>
);

/** One mark for each rise of the tide a square will last, in threes for quick counting. */
export const Gauge = ({ left }: { left: number }) => (
  <span className="cw-gauge">
    {Array.from({ length: Math.ceil(left / EVERY) }, (_, k) => (
      <i key={k} />
    ))}
  </span>
);
