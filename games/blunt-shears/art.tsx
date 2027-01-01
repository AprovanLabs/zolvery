import { Figure } from 'zolvery';

// A round gardener in a wide sun hat.
const GARDENER = [
  'bM24 16a13 13 0 1 0 .01 0z',
  'kM18.5 26a2 2 0 1 0 .01 0z',
  'kM29.5 26a2 2 0 1 0 .01 0z',
  'sM20 33q4 3.5 8 0',
  'pM13 20c0-8 5-13 11-13s11 5 11 13z',
  'pM5 21q19-6 38 0q-19 5-38 0z',
];

// An arched garden gate.
const GATE = [
  'sM7 43V21a17 17 0 0 1 34 0v22',
  'bM14 42V24l5-5 5 5 5-5 5 5v18z',
  'sM24 24v18M14 32h20',
  'sM4 43h40',
];

const SHEARS = [
  'pM20 26L38 7l1 6-13 16z',
  'pM28 26L10 7l-1 6 13 16z',
  'bM14 31a6 6 0 1 0 .01 0z',
  'bM34 31a6 6 0 1 0 .01 0z',
  'sM18 32l4-5M30 32l-4-5',
];

export const Gardener = () => <Figure layers={GARDENER} className="bs-gardener" />;
export const Gate = () => <Figure layers={GATE} className="bs-gate" />;
export const Shears = ({ spent }: { spent?: boolean }) => (
  <Figure layers={SHEARS} className={spent ? 'bs-shears bs-spent' : 'bs-shears'} />
);
