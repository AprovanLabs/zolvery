import type { ReactNode } from 'react';
import type { CardFaces } from 'zolvery';
import { countOf, KIND_NAMES, KIND_PLURALS, kindOf, type NestCard } from './rules';

export type Glyph = 'key' | 'button' | 'bell' | 'twigs' | 'snatch' | 'topple' | 'thorns' | 'nest';
export const KIND_GLYPHS: Glyph[] = ['key', 'button', 'bell'];

const line = {
  fill: 'none',
  stroke: 'var(--z-ink)',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;
const body = { ...line, fill: 'var(--nr-fill, var(--z-paper))', strokeWidth: 3 } as const;
const ink = { fill: 'var(--z-ink)' };

/** A thick stroke with a filled core, for stems and shafts. */
const tube = (d: string, w = 5) => (
  <>
    <path d={d} {...line} strokeWidth={w + 6} />
    <path d={d} {...line} stroke="var(--nr-fill, var(--z-paper))" strokeWidth={w} />
  </>
);

const drawGlyphs = (): Record<Glyph, ReactNode> => ({
  key: (
    <g transform="rotate(-40 24 24)">
      <path d="M20 20.5h23a2 2 0 0 1 2 2v11h-6v-6h-4v4h-6v-4H20z" {...body} />
      <circle cx="13" cy="24" r="10" {...body} />
      <circle cx="12" cy="24" r="3.2" {...ink} />
    </g>
  ),
  button: (
    <>
      <circle cx="24" cy="24" r="19" {...body} />
      <circle cx="24" cy="24" r="13" {...line} strokeWidth={2} />
      <circle cx="19.5" cy="19.5" r="2.8" {...ink} />
      <circle cx="28.5" cy="19.5" r="2.8" {...ink} />
      <circle cx="19.5" cy="28.5" r="2.8" {...ink} />
      <circle cx="28.5" cy="28.5" r="2.8" {...ink} />
    </>
  ),
  bell: (
    <>
      <circle cx="24" cy="39" r="5" {...body} />
      <path d="M24 4v5" {...line} strokeWidth={4} />
      <path d="M7 36c4-4 5-8 5-15a12 12 0 0 1 24 0c0 7 1 11 5 15z" {...body} />
      <path d="M18 22a6 6 0 0 1 4-6" {...line} strokeWidth={2.5} />
    </>
  ),
  twigs: (
    <>
      {tube('M8 40 38 8', 4)}
      {tube('M10 8l30 32', 4)}
      {tube('M24 44V5', 4)}
      <path d="M24 16l7-6M15 15l-8-1" {...line} strokeWidth={3} />
      <rect x="15" y="20" width="18" height="9" rx="3" fill="var(--z-ink)" />
    </>
  ),
  snatch: (
    <>
      {/* A magpie's claw closing on a trinket. */}
      <circle cx="24" cy="33" r="8" {...body} fill="var(--z-paper)" />
      <path d="M24 4v10" {...line} strokeWidth={5} />
      <path d="M24 14c-9 0-14 6-14 14 0 5 2 8 6 10" {...line} strokeWidth={4.5} />
      <path d="M24 14c9 0 14 6 14 14 0 5-2 8-6 10" {...line} strokeWidth={4.5} />
      <path d="M24 14v13" {...line} strokeWidth={4.5} />
      <path
        d="M13 37l5 3-6 2zM35 37l-5 3 6 2zM21 26h6l-3 6z"
        fill="var(--z-ink)"
        stroke="var(--z-ink)"
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </>
  ),
  topple: (
    <>
      <rect x="8" y="34" width="26" height="9" rx="4.5" {...body} fill="var(--z-paper)" />
      <rect x="11" y="25" width="24" height="9" rx="4.5" {...body} fill="var(--z-paper)" />
      <rect
        x="16"
        y="9"
        width="24"
        height="9"
        rx="4.5"
        transform="rotate(-24 28 13)"
        {...body}
        fill="var(--z-paper)"
      />
      <path d="M5 20c0-6 3-10 8-12M9 6l5 2-2 5" {...line} strokeWidth={3.5} />
    </>
  ),
  thorns: (
    <>
      <path
        d="M24 3l4 9 9-4-3 10 10 3-8 6 6 9-10-1-1 10-7-7-7 7-1-10-10 1 6-9-8-6 10-3-3-10 9 4z"
        {...body}
      />
      <circle cx="24" cy="25" r="6" {...body} fill="var(--z-paper)" />
    </>
  ),
  nest: (
    <>
      <path d="M4 18h40c-1 14-9 22-20 22S5 32 4 18z" {...body} />
      <path
        d="M8 25c10 5 22 5 32 0M13 33c8 3 14 3 22 0M14 19l12 10M30 19l8 7"
        {...line}
        strokeWidth={2.5}
      />
    </>
  ),
});
let glyphs: Record<Glyph, ReactNode> | undefined;
function glyph(name: Glyph) {
  glyphs ??= drawGlyphs();
  return glyphs[name];
}

export function Icon({ name }: { name: Glyph }) {
  return (
    <svg className="nr-icon" viewBox="0 0 48 48" aria-hidden="true">
      {glyph(name)}
    </svg>
  );
}

const at = (name: Glyph, x: number, y: number, size: number) => (
  <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 48})`}>{glyph(name)}</g>
);

const ACTIONS: Record<string, { name: string; brief: string; says: string }> = {
  twigs: { name: 'Twigs', brief: 'Build 2', says: 'build 2 levels' },
  snatch: { name: 'Snatch', brief: 'Steal 1', says: "take a rival's loose trinket" },
  topple: { name: 'Topple', brief: 'Steal level', says: "take a level from a rival's nest" },
  thorns: { name: 'Thorns', brief: 'Guard', says: 'stop the next raid on you' },
};

export const some = (kind: number, n: number) =>
  n === 1 ? `a ${KIND_NAMES[kind].toLowerCase()}` : `${n} ${KIND_PLURALS[kind].toLowerCase()}`;

function nameOf(c: NestCard) {
  const k = kindOf(c);
  if (k >= 0)
    return countOf(c) === 1 ? KIND_NAMES[k] : `${countOf(c)} ${KIND_PLURALS[k].toLowerCase()}`;
  return `${ACTIONS[c].name}: ${ACTIONS[c].says}`;
}

export const FACES: CardFaces<NestCard> = {
  draw: (c) => {
    const k = kindOf(c);
    if (k >= 0) {
      const two = countOf(c) === 2;
      return (
        <svg viewBox="0 0 70 98" className="nr-face" aria-hidden="true">
          <text className="nr-count" x="9" y="25">
            {two ? '×2' : '×1'}
          </text>
          {two ? (
            <>
              {at(KIND_GLYPHS[k], 25, 44, 34)}
              {at(KIND_GLYPHS[k], 45, 58, 34)}
            </>
          ) : (
            at(KIND_GLYPHS[k], 35, 51, 44)
          )}
          <text className="nr-word" x="35" y="90" textAnchor="middle">
            {two ? KIND_PLURALS[k] : KIND_NAMES[k]}
          </text>
        </svg>
      );
    }
    const a = ACTIONS[c];
    return (
      <svg viewBox="0 0 70 98" className="nr-face" data-act={c} aria-hidden="true">
        <text className="nr-title" x="35" y="20" textAnchor="middle">
          {a.name}
        </text>
        {at(c as Glyph, 35, 50, 44)}
        <text className="nr-word" x="35" y="90" textAnchor="middle">
          {a.brief}
        </text>
      </svg>
    );
  },
  name: nameOf,
  back: 'Hidden card',
  className: 'nr-card',
};
