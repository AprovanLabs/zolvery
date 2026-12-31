import type { ReactNode } from 'react';
import { seatColor } from 'zolvery';

// Small drawings of each kind of place on a 32 by 32 canvas.
const PLACES: Record<string, ReactNode> = {
  a: (
    <>
      <path d="M7 28V14a9 9 0 0 1 18 0v14M12 28V15a4 4 0 0 1 8 0v13" />
      <circle className="f" cx="16" cy="6" r="3" />
    </>
  ),
  b: (
    <>
      <path className="f" d="M4 13 16 5l12 8z" />
      <path d="M8 13v11M16 13v11M24 13v11M5 26h22" />
    </>
  ),
  c: (
    <>
      <path className="f" d="M6 12h16v7a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7z" />
      <path d="M22 14h2a3.5 3.5 0 0 1 0 7h-2M11 5v3M17 5v3" />
    </>
  ),
  d: (
    <>
      <path className="f" d="M3 26c4-12 9-14 14-6 4-6 8-4 12 6z" />
      <path d="M22 5v1M27 9h-1" />
    </>
  ),
  f: (
    <>
      <path className="f" d="M5 20h22c-1 5-5 7-11 7S6 25 5 20z" />
      <path d="M16 20V8M16 9c-3-5-8-3-8 4M16 9c3-5 8-3 8 4" />
    </>
  ),
  g: (
    <>
      <path className="f" d="M5 14c5-2 9-6 11-10 2 4 6 8 11 10z" />
      <path d="M8 14v13M24 14v13M5 27h22M8 21h16" />
    </>
  ),
  h: <path className="f" d="M3 26C8 8 24 8 29 26z" />,
  k: (
    <>
      <path d="M7 13h18v14H7zM7 20h18" />
      <path className="f" d="M4 13l3-7h18l3 7z" />
    </>
  ),
  l: <path d="M4 25h24M9 25c0-6-2-9-4-11M14 25c0-8 1-12 3-16M19 25c1-6 3-9 7-11" />,
  m: <path d="M5 27V5h22v22H11V11h10v10h-5v-5" />,
  o: (
    <>
      <path
        className="f"
        d="M16 11c-5-3-11 0-11 7 0 6 5 10 8 10l3-1 3 1c3 0 8-4 8-10 0-7-6-10-11-7z"
      />
      <path d="M16 11c0-3 1-5 4-7" />
    </>
  ),
  p: <path d="M4 12h24M8 12v14M16 12v14M24 12v14M4 20h24" />,
  r: (
    <>
      <path d="M16 18v10M16 25c3-3 6-3 8-3" />
      <circle className="f" cx="16" cy="11" r="7.5" />
      <path d="M16 11a2 2 0 1 1 2 2" />
    </>
  ),
  s: (
    <>
      <path d="M3 27 8 6h16l5 21M13 6v14M19 6v14" />
      <path className="f" d="M11 20h10v3H11z" />
    </>
  ),
  t: (
    <>
      <path className="f" d="M10 28V5h4v4h4V5h4v23z" />
      <path d="M16 15v4" />
    </>
  ),
  w: (
    <>
      <path d="M16 22v6" />
      <path className="f" d="M16 4 6 22h20z" />
    </>
  ),
};

export const PlaceIcon = ({ kind }: { kind: string }) => (
  <svg className="b-icon" viewBox="0 0 32 32" aria-hidden="true">
    {PLACES[kind]}
  </svg>
);

export const Bench = () => (
  <svg className="b-icon b-bench" viewBox="0 0 32 32" aria-hidden="true">
    <path className="f" d="M5 8h22v7H5z" />
    <path d="M3 20h26M8 15v12M24 15v12" />
  </svg>
);

export const Dog = () => (
  <svg className="b-dog" viewBox="0 0 48 48" aria-hidden="true">
    <path className="coat" d="M12 20c0-8 5-12 12-12s12 4 12 12v8c0 8-5 12-12 12s-12-4-12-12z" />
    <path
      className="ear"
      d="M15 11C8 10 4 17 5 26c1 4 6 4 8-1zM33 11c7-1 11 6 10 15-1 4-6 4-8-1z"
    />
    <path className="muzzle" d="M17 31c0-5 14-5 14 0s-3 7-7 7-7-2-7-7z" />
    <circle className="ink" cx="19" cy="21" r="1.8" />
    <circle className="ink" cx="29" cy="21" r="1.8" />
    <path className="ink" d="M21 28h6l-3 3.5z" />
    <path d="M24 31.5V34" />
  </svg>
);

export const Scenery = ({ what }: { what: string }) =>
  what === 'water' ? (
    <svg className="b-scenery" viewBox="0 0 64 48" aria-hidden="true">
      <path className="water" d="M10 14C18 4 40 6 50 10s12 18 4 26-30 8-40 2S4 22 10 14z" />
      <path d="M20 22c3-3 6-3 9 0s6 3 9 0M28 31c3-3 6-3 9 0s6 3 9 0" />
    </svg>
  ) : (
    <svg className="b-scenery" viewBox="0 0 64 48" aria-hidden="true">
      <path
        className="bush"
        d="M12 38a9 9 0 0 1-1-18 12 12 0 0 1 20-8 11 11 0 0 1 18 6 10 10 0 0 1 3 20z"
      />
      <path d="M24 28c2-3 5-3 7 0M36 24c2-3 5-3 7 0" />
    </svg>
  );

/** A witness: a round face in their own color, wearing their initial. */
export const Face = ({ i, name }: { i: number; name: string }) => (
  <span className="b-face" style={{ background: seatColor(i) }} aria-hidden="true">
    {name[0]}
  </span>
);
