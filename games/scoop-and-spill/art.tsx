// Drawings for Scoop and Spill, in the kit's 48 by 48 figure style.
import { Figure } from 'zolvery';

const SPRING = [
  'pM5 34c0-6 9-10 19-10s19 4 19 10-9 10-19 10S5 40 5 34z',
  'fM14 35c3 3 17 3 20 0',
  'bM24 4c6 8 10 13 10 18a10 10 0 0 1-20 0c0-5 4-10 10-18z',
  'fM19.5 23a4.5 4.5 0 0 0 4 4',
];

const CROP = [
  'sM24 38V22',
  'bM24 28C14 28 8 22 8 12c10 0 16 6 16 16z',
  'bM24 24c0-10 6-16 16-16 0 10-6 16-16 16z',
  'wM8 43c2-5 8-7 16-7s14 2 16 7z',
];
const COTTAGE = ['pM11 22h26v20H11z', 'bM5 24L24 7l19 17z', 'kM20 42V31h8v11z'];
const FLOOD = 'sM3 40c3.5-4 7-4 10.5 0s7 4 10.5 0 7-4 10.5 0 7 4 10.5 0';

export const Spring = () => <Figure layers={SPRING} color="var(--z-accent)" />;
export const Field = ({ wet }: { wet: boolean }) => (
  <Figure layers={CROP} color={wet ? 'var(--z-good)' : 'var(--z-paper)'} />
);
export const Cottage = ({ wet }: { wet: boolean }) => (
  <Figure
    layers={wet ? [...COTTAGE, FLOOD] : COTTAGE}
    color={wet ? 'var(--z-bad)' : 'var(--z-ink)'}
  />
);
