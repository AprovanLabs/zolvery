import type { PlayingCard } from '../play/cards';
import { type MahjongSuit, type MahjongTile, mahjongName, mahjongRank } from '../play/mahjong';
import type { Piece } from './base';
import { type CardFaces, Face } from './face';

// Emblems in a 40 by 32 box. Each suit has its own shape as well as its color.
function suitArt(suit: string) {
  if (suit === 'd')
    return (
      <>
        <circle cx="20" cy="16" r="14.5" fill="currentColor" />
        <circle cx="20" cy="16" r="9" fill="none" stroke="var(--z-paper)" strokeWidth="2.6" />
        <circle cx="20" cy="16" r="3.6" fill="var(--z-paper)" />
      </>
    );
  if (suit === 'b')
    return (
      <g fill="currentColor">
        {[7, 16.5, 26].map((x) => (
          <g key={x}>
            <rect x={x} y="1" width="7" height="14" rx="3" />
            <rect x={x} y="17" width="7" height="14" rx="3" />
          </g>
        ))}
      </g>
    );
  return (
    <path
      d="M6 5h28M17 6c0 11-3 18-10 23M17 14h14c0 8-1 12-3 14-1.5 1.3-3.5 1-6 0"
      fill="none"
      stroke="currentColor"
      strokeWidth="5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** A compass with its needle pointing the wind's way. */
const compass = (turn: number) => (
  <>
    <circle cx="20" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2.6" />
    <path
      d="M20 5.5 25.5 17h-11z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      transform={`rotate(${turn} 20 16)`}
    />
    <path
      d="M14.5 17h11L20 26z"
      fill="currentColor"
      opacity="0.3"
      transform={`rotate(${turn} 20 16)`}
    />
  </>
);

// Dragons fill the face, each with a shape of its own: 中, a leaf, and an empty frame.
function dragonArt(r: number) {
  if (r === 1)
    return (
      <path
        d="M10 22h30v22H10zM25 10v46"
        fill="none"
        stroke="currentColor"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  if (r === 2)
    return (
      <g>
        <path
          d="M25 50C8 46 6 28 9 18c10 2 16 10 16 22 0-14 6-24 16-28 4 16 0 34-16 38z"
          fill="currentColor"
        />
        <path
          d="M25 58V40m0 0 8-14"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M25 40l8-14"
          fill="none"
          stroke="var(--z-paper)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </g>
    );
  return (
    <g fill="none" stroke="currentColor" strokeLinejoin="round">
      <rect x="8" y="10" width="34" height="46" rx="4" strokeWidth="5" />
      <rect x="16" y="18" width="18" height="30" rx="1.5" strokeWidth="2.6" />
    </g>
  );
}

const WIND_TURNS = [90, 180, 270, 0];

function art(t: MahjongTile) {
  const suit = t[1] as MahjongSuit;
  const r = mahjongRank(t);
  const kind = suit === 'r' ? `r${r}` : suit;
  return (
    <svg viewBox="0 0 50 72" aria-hidden="true" className="z-mj-art" data-suit={kind}>
      {suit === 'r' ? (
        <>
          <g className="z-mj-dragon">{dragonArt(r)}</g>
          <text className="z-mj-word" x="25" y="66" textAnchor="middle" fill="currentColor">
            DRAGON
          </text>
        </>
      ) : (
        <>
          <text x="25" y="34" textAnchor="middle" fill="currentColor">
            {suit === 'w' ? 'ESWN'[r - 1] : r}
          </text>
          <g transform="translate(7 37) scale(0.9)">
            {suit === 'w' ? compass(WIND_TURNS[r - 1]) : suitArt(suit)}
          </g>
        </>
      )}
    </svg>
  );
}

/** Draws mahjong tiles in `<Hand faces={MAHJONG_FACES} layout="rack">` and `<Spread>`. */
export const MAHJONG_FACES: CardFaces<MahjongTile> = {
  draw: art,
  name: mahjongName,
  back: 'Face-down tile',
  className: 'z-mj',
  material: 'stone',
};

/** One mahjong tile, such as `<MahjongFace tile="5d" />`. Null is face down. */
export function MahjongFace({
  tile,
  ...piece
}: Piece & {
  tile: MahjongTile | null;
  small?: boolean;
  label?: string;
  mark?: boolean | string;
}) {
  return <Face {...piece} card={tile as unknown as PlayingCard | null} own={MAHJONG_FACES} />;
}
