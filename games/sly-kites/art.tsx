import type { Act, Kite } from './rules';

/** The shapes of each kite in a 48 by 48 box. */
export function Shape({ of }: { of: Act }) {
  switch (of) {
    case 'crane':
      // Long wings raised, a neck reaching up, and trailing legs.
      return (
        <>
          <path d="M22 33l-4 12M26 33l4 12" />
          <path
            className="p"
            d="M22 24C14 22 6 15 3 5c9 2 17 7 21 14 4-7 12-12 21-14-3 10-11 17-19 19z"
          />
          <path d="M24 20V8" />
          <path className="k" d="M22 4h4l6 3-6 1h-4z" />
          <path className="a" d="M24 17l6 9-6 10-6-10z" />
        </>
      );
    case 'octopus':
      return (
        <>
          <path d="M13 26c-5 5 1 9-4 16M20 28c-3 6 2 10-1 17M28 28c3 6-2 10 1 17M35 26c5 5-1 9 4 16" />
          <path className="a" d="M11 27C9 12 16 4 24 4s15 8 13 23c-4-2-8 3-13 1-5 2-9-3-13-1z" />
          <circle className="p" cx="18.5" cy="18" r="3.6" />
          <circle className="p" cx="29.5" cy="18" r="3.6" />
          <path d="M18.5 18.5v.5M29.5 18.5v.5" />
        </>
      );
    case 'hawk':
      // Swept wings and a fanned tail.
      return (
        <>
          <path className="p" d="M20 30l-5 13 9-3 9 3-5-13z" />
          <path
            className="a"
            d="M24 15C18 9 10 7 3 9c1 9 7 16 17 19h8c10-3 16-10 17-19-7-2-15 0-21 6z"
          />
          <path d="M9 16l8 6M39 16l-8 6" />
          <path className="k" d="M24 7c4 3 5 8 4 14l-4 13-4-13c-1-6 0-11 4-14z" />
        </>
      );
    case 'turtle':
      return (
        <>
          <path
            className="p"
            d="M14 16L5 10l2 11 7 2zM34 16l9-6-2 11-7 2zM15 33l-6 9 10-4zM33 33l6 9-10-4z"
          />
          <circle className="p" cx="24" cy="8" r="5" />
          <path className="a" d="M24 12l12 7v12l-12 8-12-8V19z" />
          <path className="p" d="M24 19l6 3.5v7L24 33l-6-3.5v-7z" />
        </>
      );
    case 'climb':
      return (
        <>
          <path d="M24 30c-4 4 4 8 0 15" />
          <path className="p" d="M24 4l13 11-13 15-13-15z" />
          <path d="M18.5 17L24 11.5 29.5 17" />
        </>
      );
    case 'cut':
      return (
        <>
          <path d="M24 3c-3 4 3 7 0 12M24 33c-3 4 3 7 0 12" />
          <circle className="p" cx="10" cy="18" r="5" />
          <circle className="p" cx="10" cy="30" r="5" />
          <path d="M14.5 20.5L42 31M14.5 27.5L42 17" />
        </>
      );
  }
}

export function Emblem({ of }: { of: Act }) {
  return (
    <svg className="sk-art" viewBox="0 0 48 48" aria-hidden="true">
      <Shape of={of} />
    </svg>
  );
}

/** A plain diamond kite, as hidden kites look from the ground. */
export function Diamond({ lit }: { lit?: boolean }) {
  return (
    <svg className="sk-diamond" viewBox="-13 -18 26 36" aria-hidden="true">
      <path className={lit ? 'a' : 'p'} d="M0-16l11 12L0 16-11-4z" />
      <path className="t" d="M0-16V16M-11-4h22" />
    </svg>
  );
}

export function Face({ of, name }: { of: Kite; name: string }) {
  return (
    <svg className="sk-face" viewBox="0 0 60 84" aria-hidden="true">
      <g className="sk-art" transform="translate(8 10) scale(0.92)">
        <Shape of={of} />
      </g>
      <text x="30" y="72" textAnchor="middle">
        {name}
      </text>
    </svg>
  );
}
