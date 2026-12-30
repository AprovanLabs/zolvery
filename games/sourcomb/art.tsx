import type { Role, Sign } from './rules';

const HEX = 'M24 4l17.3 10v20L24 44 6.7 34V14z';

/** A comb cell: empty, filled with honey, or soured. */
export function Comb({ state, size }: { state: 'empty' | 'now' | 'good' | 'bad'; size?: number }) {
  return (
    <svg className="sc-comb" data-state={state} viewBox="0 0 48 48" aria-hidden="true">
      <path d={HEX} />
      {size !== undefined && (state === 'empty' || state === 'now') && (
        <text x="24" y="30" textAnchor="middle">
          {size}
        </text>
      )}
      {state === 'good' && (
        <path className="sc-in" d="M24 14c4 5.5 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7.5 7-13z" />
      )}
      {state === 'bad' && <path className="sc-x" d="M17.5 17.5l13 13M30.5 17.5l-13 13" />}
    </svg>
  );
}

/** The face of a card played into a comb. */
export function Drop({ sour }: { sour: boolean }) {
  return (
    <svg className="sc-art" viewBox="0 0 48 48" aria-hidden="true">
      {sour ? (
        <>
          <path className="p" d="M24 6c7 10 13 17 13 24a13 13 0 0 1-26 0c0-7 6-14 13-24z" />
          <path d="M19 26l10 10M29 26L19 36" />
        </>
      ) : (
        <>
          <path className="g" d="M24 6c7 10 13 17 13 24a13 13 0 0 1-26 0c0-7 6-14 13-24z" />
          <path d="M18 30a6 6 0 0 0 5 6" />
        </>
      )}
    </svg>
  );
}

const WINGS = 'M22 20C14 8 4 12 7 19c2 5 9 5 15 3zM26 20c8-12 18-8 15-1-2 5-9 5-15 3z';

function Bee() {
  return (
    <>
      <path className="p" d={WINGS} />
      <ellipse className="g" cx="24" cy="28" rx="9" ry="12" />
      <path d="M15.5 26h17M16.5 33h15" />
      <circle className="k" cx="24" cy="14" r="5" />
    </>
  );
}
function Wasp() {
  return (
    <>
      <path className="p" d="M22 18L5 10l4 10 13 2zM26 18l17-8-4 10-13 2z" />
      <path className="r" d="M24 20c8 4 9 12 0 24-9-12-8-20 0-24z" />
      <path d="M19 28l5 3 5-3M20.5 35l3.5 2 3.5-2" />
      <circle className="k" cx="24" cy="14" r="5" />
      <path d="M22 10l-4-5M26 10l4-5" />
    </>
  );
}

/** The emblem of a role or a sign. */
export function Emblem({ of }: { of: Role | Sign }) {
  return (
    <svg className="sc-art" viewBox="0 0 48 48" aria-hidden="true">
      {of === 'bee' && <Bee />}
      {(of === 'wasp' || of === 'foe') && <Wasp />}
      {of === 'scout' && (
        <>
          <path className="p" d="M4 24c10-15 30-15 40 0-10 15-30 15-40 0z" />
          <path className="g" d="M24 15l7.8 4.5v9L24 33l-7.8-4.5v-9z" />
          <circle className="k" cx="24" cy="24" r="3" />
        </>
      )}
      {of === 'guard' && (
        <>
          <path className="g" d="M24 5l16 6v11c0 11-7 17-16 21-9-4-16-10-16-21V11z" />
          <path className="p" d="M24 15l7 4v8l-7 4-7-4v-8z" />
        </>
      )}
      {of === 'stinger' && (
        <>
          <path className="r" d="M8 10c12-6 24 0 26 14L42 42 26 32C14 32 6 24 8 10z" />
          <path d="M12 24c6-2 10-7 11-14M19 30c5-3 9-8 11-14" />
        </>
      )}
      {of === 'mimic' && (
        <>
          <path
            className="g"
            d="M6 12c6 3 12 4 18 4s12-1 18-4v10c0 10-8 16-18 18C14 38 6 32 6 22z"
          />
          <path className="r" d="M24 16c6 0 12-1 18-4v10c0 10-8 16-18 18z" />
          <path className="k" d="M12 22l8 2c-1 4-7 4-8-2zM36 22l-8 2c1 4 7 4 8-2z" />
        </>
      )}
      {of === 'shade' && (
        <>
          <path className="k" d="M24 5c10 0 15 9 15 20l3 17H6l3-17C9 14 14 5 24 5z" />
          <path className="r" d="M15 24l7 3-6 3zM33 24l-7 3 6 3z" />
        </>
      )}
      {of === 'stray' && (
        <>
          <path d="M6 40c8 0 6-10 14-10" strokeDasharray="1 6" />
          <path className="r" d="M30 8l11 6.5v13L30 34l-11-6.5v-13z" />
          <path d="M30 15v12M25 18l10 6" />
        </>
      )}
      {of === 'maybe' && (
        <>
          <path className="p" d={HEX} />
          <path d="M19 19a5 5 0 1 1 7.5 4.3c-1.8 1-2.5 2-2.5 4" />
          <circle className="k" cx="24" cy="33" r="1.5" />
        </>
      )}
    </svg>
  );
}
