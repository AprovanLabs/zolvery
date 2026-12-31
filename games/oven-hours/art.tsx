// Drawings on a 48 by 48 grid. The first letter picks the paint:
// b body, p paper, k ink, s stroke only.
const ring = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const oval = (x: number, y: number, a: number, b: number) =>
  `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`;
const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

/** A helper: shoulders, head, and whatever they wear. */
const person = (hat: string[], extra: string[] = []) => [
  'bM9 43c0-9 6-13 15-13s15 4 15 13z',
  `p${ring(24, 21, 8)}`,
  ...hat,
  ...extra,
];

const ART: Record<string, string[]> = {
  tip: [`b${ring(24, 24, 15)}`, `s${ring(24, 24, 8)}`],

  whisk: [
    'pM22 28C10 22 10 5 24 5s14 17 2 23z',
    'sM24 28c-6-8-6-23 0-23s6 15 0 23',
    `b${box(21, 28, 6, 15)}`,
  ],
  kettle: [
    'sM14 20c0-16 20-16 20 0',
    'bM35 27l8-8v6l-6 10z',
    'bM9 40c-2-12 4-21 15-21s17 9 15 21z',
    `k${box(21, 15, 6, 4)}`,
    'sM12 33h24',
  ],
  scale: [
    'pM8 12h32c-2 6-8 8-16 8s-14-2-16-8z',
    'sM24 20v5',
    'bM10 42l4-17h20l4 17z',
    `p${ring(24, 33.5, 5)}`,
    'sM24 33.5l2-2',
  ],
  tray: [
    'bM5 22h38l-4 14H9z',
    'sM5 22L2 19M43 22l3-3',
    `p${oval(16, 28.5, 4, 2.5)}`,
    `p${oval(32, 28.5, 4, 2.5)}`,
    'sM18 15c-2-3 2-4 0-7M30 15c-2-3 2-4 0-7',
  ],
  ladle: ['sM26 28L38 6c2-3 6-1 5 2', 'bM6 28h22c0 8-5 14-11 14S6 36 6 28z', 'sM11 33c1 2 2 3 4 4'],
  mixer: [
    'bM8 38h32v5H8z',
    'bM10 38V20h7v18z',
    'bM10 21V14c0-4 3-6 7-6h17c4 0 6 3 6 7v6z',
    'sM30 21v5',
    'pM21 26h18c0 8-4 12-9 12s-9-4-9-12z',
  ],
  torch: [
    `b${box(10, 22, 14, 21)}`,
    `k${box(13, 14, 8, 8)}`,
    `p${box(21, 15, 9, 6)}`,
    'bM33 18c4-7 8-5 12 0-4 5-8 7-12 0z',
    'sM10 29h14',
  ],
  oven: [
    `b${box(7, 7, 34, 35)}`,
    'sM7 16h34',
    `p${box(13, 22, 22, 14)}`,
    'sM18 31h12',
    'kM14 11.5h.1M21 11.5h.1',
    'sM29 11.5h6',
  ],

  intern: person([`bM16 19c0-11 16-11 16 0z`, 'sM24 19h12']),
  runner: person(['bM16 18c1-9 15-9 16 0z'], ['sM3 24h7M1 30h8M4 36h4']),
  porter: person(
    ['bM15 17c0-10 18-10 18 0z', 'sM12 17h24'],
    [`p${box(17, 32, 14, 11)}`, 'sM24 32v5'],
  ),
  taster: person(
    ['kM16 20c-1-12 17-12 16 0c-5-1-9-3-11-5c-1 2-3 4-5 5z'],
    ['sM36 40l5-12', `p${oval(42, 25, 3, 4)}`],
  ),
  chef: person(
    ['pM17 18v-5c-6-1-5-9 1-8 2-4 10-4 12 0 6-1 7 7 1 8v5z', 'sM17 14h14'],
    ['sM20 31l4 6 4-6'],
  ),

  scone: [
    'bM7 36L22 10c1-2 3-2 4 0l15 26c1 2 0 3-2 3H9c-2 0-3-1-2-3z',
    'kM22 22h.1M28 29h.1M18 31h.1',
  ],
  loaf: ['bM6 36V26c0-8 8-13 18-13s18 5 18 13v10z', 'sM15 19l4 7M23 17l4 7M31 19l4 7'],
  muffin: [
    'pM12 25h24l-4 17H16z',
    'sM20 26l1 15M28 26l-1 15',
    'bM9 26c-3-8 5-17 15-17s18 9 15 17z',
    'kM19 18h.1M28 16h.1M25 21h.1',
  ],
  bun: [
    'bM6 34c0-13 8-21 18-21s18 8 18 21c0 3-2 4-5 4H11c-3 0-5-1-5-4z',
    'sM24 14c-2 6-2 10 0 14M15 22c4 3 14 3 18 0',
  ],
  bagel: [
    `b${ring(24, 25, 17)}`,
    `p${ring(24, 25, 6)}`,
    'sM15 17l2-1M30 14l2 1M35 28l-1 2M14 31l1 2',
  ],
  pretzel: [
    'bM24 16c-6-9-20-5-19 7 1 10 10 15 19 15s18-5 19-15c1-12-13-16-19-7z',
    'pM17 17c-4 0-6 3-5 7 1 3 4 5 7 6l4-6c-1-4-3-7-6-7zM31 17c4 0 6 3 5 7-1 3-4 5-7 6l-4-6c1-4 3-7 6-7z',
    'sM18 34l12-14M30 34L18 20',
  ],
  waffle: [`b${box(9, 9, 30, 30)}`, 'sM19 9v30M29 9v30M9 19h30M9 29h30'],
  flan: [
    'sM4 38h40',
    'bM10 38l5-22h18l5 22z',
    'kM15 16h18l2 9c-3 0-3 5-6 5s-2-6-5-6-3 4-6 4-2-4-5-4z',
  ],
  pie: [
    'bM8 27h32l-4 12H12z',
    'bM5 27c2-9 10-13 19-13s17 4 19 13z',
    'sM17 20l3 3M24 18v4M31 20l-3 3',
    'sM5 27c3 3 6 3 9.5 0 3 3 6 3 9.5 0 3 3 6 3 9.5 0 3 3 6 3 9.5 0',
  ],
  tart: [
    'bM6 26h36l-5 12H11z',
    `p${ring(14, 23, 5)}`,
    `p${ring(34, 23, 5)}`,
    `p${ring(24, 21, 6)}`,
    'sM16 31l1 3M24 31v3M32 31l-1 3',
  ],
  eclair: [
    'bM13 17h22a9 9 0 0 1 0 18H13a9 9 0 0 1 0-18z',
    'kM13 17h22a9 9 0 0 1 9 8c-4 3-6-1-10 1s-6-1-10 0-6 2-10 0-6 2-10-1a9 9 0 0 1 9-8z',
  ],
  strudel: [
    'bM6 34V22c0-6 5-9 10-9h18c5 0 8 5 8 11v10c0 2-2 3-4 3H10c-2 0-4-1-4-3z',
    `p${oval(15, 25, 9, 12)}`,
    'sM15 25c2 0 2 3-1 3-3 0-4-6 1-7 5 0 6 10 0 11',
    'sM28 15l4 8M35 16l3 6',
  ],
  souffle: [
    'bM11 24c-3-10 4-17 13-17s16 7 13 17z',
    'pM9 24h30l-3 18H12z',
    'sM17 29l1 8M24 29v8M31 29l-1 8',
  ],
  cake: [
    `b${box(8, 22, 32, 19)}`,
    'pM8 22h32v7c-3 4-5 4-8 0-3 4-5 4-8 0-3 4-5 4-8 0-3 4-5 4-8 0z',
    `p${box(22, 12, 4, 10)}`,
    'bM24 4c3 3 3 6 0 6s-3-3 0-6z',
  ],
  torte: [
    `b${box(6, 30, 36, 12)}`,
    `p${box(11, 20, 26, 10)}`,
    `b${box(16, 11, 16, 9)}`,
    `k${ring(24, 7, 3)}`,
    'sM6 36h36',
  ],
};

const PAINT: Record<string, string> = {
  b: 'var(--oh-fill, var(--z-used))',
  p: 'var(--z-paper)',
  k: 'var(--z-ink)',
  s: 'none',
};

export function Art({ id }: { id: string }) {
  return (
    <svg className="oh-art" viewBox="0 0 48 48" aria-hidden="true">
      {(ART[id] ?? ART.tip).map((d, i) => (
        <path key={i} d={d.slice(1)} fill={PAINT[d[0]]} />
      ))}
    </svg>
  );
}

export type Sign = 'coin' | 'point' | 'draw';
const SIGNS: Record<Sign, string> = {
  coin: 'M12 2.5a9.5 9.5 0 1 0 .01 0zM12 8a4 4 0 1 0 .01 0z',
  point: 'M12 2.5l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.6l-6 3.3 1.3-6.7-5-4.7 6.8-.8z',
  draw: 'M9 6h10v15H9zM5 17V3h10',
};

export function Mark({ of }: { of: Sign }) {
  return (
    <svg className="oh-mark" data-of={of} viewBox="0 0 24 24" aria-hidden="true">
      <path d={SIGNS[of]} />
    </svg>
  );
}
