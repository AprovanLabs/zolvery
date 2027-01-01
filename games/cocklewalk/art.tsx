import { Figure } from 'zolvery';
import { EVERY, TOP } from './sandbar';

/** Low sand is dark and wet, high sand pale and dry. */
export const sand = (height: number) =>
  `color-mix(in srgb, #cf9a62 ${Math.round(100 - ((height - 1) / (TOP - 1)) * 90)}%, #fffaf0)`;

export const Shell = ({ worth }: { worth: number }) => (
  <span className="cw-shell">
    <Figure art="shell" />
    <b>{worth}</b>
  </span>
);

export const Crab = () => <Figure art="crab" className="cw-crab" />;

export const Ripple = () => <Figure art="ripple" still className="cw-ripple" />;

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
