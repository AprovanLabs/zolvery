const art = () => [
  // Tortoise
  <>
    <path d="M14 34v7M30 34v7" strokeWidth="5" />
    <circle className="w" cx="40" cy="27" r="6" />
    <path className="f" d="M5 34C5 10 37 10 37 34z" />
    <path d="M15 34l3-9h8l3 9M18 25l-4-6M26 25l4-6" strokeWidth="2.2" />
    <circle className="k" cx="41.5" cy="26" r="0.8" />
  </>,
  // Cat
  <>
    <path className="f" d="M8 28L9 7l11 8h8l11-8 1 21c0 9-7 14-16 14S8 37 8 28z" />
    <circle className="k" cx="17" cy="26" r="1.8" />
    <circle className="k" cx="31" cy="26" r="1.8" />
    <path d="M22 31h4l-2 2zM24 33c-1 3-4 3-5 2M24 33c1 3 4 3 5 2" />
  </>,
  // Dog
  <>
    <ellipse className="f" cx="24" cy="26" rx="13" ry="16" />
    <path className="w" d="M15 12C6 11 3 24 6 32c5 1 9-6 10-15z" />
    <path className="w" d="M33 12c9-1 12 12 9 20-5 1-9-6-10-15z" />
    <circle className="k" cx="19" cy="23" r="1.6" />
    <circle className="k" cx="29" cy="23" r="1.6" />
    <ellipse className="k" cx="24" cy="30" rx="3.5" ry="2.5" />
    <path d="M24 32v4M20 37c2 1 6 1 8 0" />
  </>,
];

export const Animal = ({ who }: { who: number }) => (
  <svg className="l-art" viewBox="0 0 48 48" aria-hidden="true">
    {art()[who]}
  </svg>
);

export const Print = () => (
  <svg className="l-print" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M24 22c8 0 14 8 14 14 0 6-7 6-14 4-7 2-14 2-14-4 0-6 6-14 14-14z" />
    <ellipse cx="9" cy="20" rx="4.5" ry="6" />
    <ellipse cx="18" cy="11" rx="4.5" ry="6" />
    <ellipse cx="30" cy="11" rx="4.5" ry="6" />
    <ellipse cx="39" cy="20" rx="4.5" ry="6" />
  </svg>
);
