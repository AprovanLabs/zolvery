const art = () => [
  // Book
  <>
    <path className="f" d="M10 8h26v32H10z" />
    <path className="w" d="M14 34h22v6H14a3 3 0 0 1 0-6z" />
    <path d="M17 16h12M17 23h8" />
  </>,
  // Teapot
  <>
    <path d="M35 22c9-2 9 12 0 11" />
    <path className="f" d="M13 27L4 20l7 14z" />
    <path className="f" d="M11 38c-3-12 3-20 13-20s16 8 13 20z" />
    <path d="M16 18c2-6 14-6 16 0" />
    <circle className="k" cx="24" cy="11" r="2.5" />
  </>,
  // Socks
  <>
    <path className="f" d="M18 6h16v22L22 41c-5 4-13-1-11-7 1-3 7-6 7-9z" />
    <path className="w" d="M18 6h16v8H18z" />
    <path d="M22 22h6" />
  </>,
  // Ukulele
  <>
    <path d="M26 22L40 8" strokeWidth="5" />
    <path className="f" d="M38 5l5 5-4 4-5-5z" />
    <path
      className="f"
      d="M22 18c5-3 11 3 8 8-1 2 0 4-1 7-3 9-13 11-19 5S6 22 15 19c3-1 5 0 7-1z"
    />
    <circle className="k" cx="19" cy="29" r="3.5" />
  </>,
  // Cactus
  <>
    <path d="M20 24h-6a3 3 0 0 1-3-3v-5M28 21h6a3 3 0 0 0 3-3v-4" strokeWidth="4" />
    <path className="f" d="M19 30V11a5 5 0 0 1 10 0v19z" />
    <path className="w" d="M13 30h22l-3 13H16z" />
  </>,
  // Candle
  <>
    <path className="f" d="M24 4c5 6 6 9 6 11a6 6 0 0 1-12 0c0-2 1-5 6-11z" />
    <path className="f" d="M16 24h16v18H16z" />
    <path d="M24 21v3M22 24v8" />
    <path d="M11 42h26" />
  </>,
];

export const Gift = ({ kind }: { kind: number }) => (
  <svg className="r-art" viewBox="0 0 48 48" aria-hidden="true">
    {art()[kind]}
  </svg>
);

const HAIR = [
  'M10 22C8 8 18 5 24 5s16 3 14 17c-6-2-10-6-12-10-3 5-9 9-16 10z',
  'M11 20c0-10 6-14 13-14s13 4 13 14c-5-5-21-5-26 0z',
  'M10 24C6 12 14 6 24 6s18 6 14 18l-4-10c-6 3-14 3-20 0z',
  'M12 18l2-10 6 4 4-7 4 7 6-4 2 10c-8-4-16-4-24 0z',
];

export const Face = ({ who, mood }: { who: number; mood: number }) => (
  <svg className="r-art r-face" viewBox="0 0 48 48" aria-hidden="true">
    {who % 3 === 0 && <circle className="k" cx="24" cy="7" r="5" />}
    <circle className="w" cx="24" cy="26" r="15" />
    <path className="k" d={HAIR[who % 4]} transform="translate(0 3)" />
    <circle className="k" cx="18.5" cy="27" r="1.2" />
    <circle className="k" cx="29.5" cy="27" r="1.2" />
    <path
      d={mood >= 5 ? 'M18 32c2 6 10 6 12 0z' : mood >= 3 ? 'M19 33c3 3 7 3 10 0' : 'M20 34h8'}
    />
  </svg>
);
