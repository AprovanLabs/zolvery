// Drawings for Cabbage Watch, kept in `art/`.
import { Figure } from 'zolvery';
import { WAYS } from './garden';

export const Cabbage = () => <Figure art="cabbage" className="cb-cabbage" />;

export const Gardener = ({ spent }: { spent?: boolean }) => (
  <Figure art={spent ? 'gardener-spent' : 'gardener'} className="cb-gardener" />
);

// The number rides behind each goat, clear of its head.
const SPOT = [
  [9, 40],
  [9, 10],
  [9, 9],
  [39, 10],
];

export function Goat({ n, face }: { n: number; face: number }) {
  const [x, y] = SPOT[face];
  return (
    <svg className="z-figure cb-goat" data-name="goat" viewBox="0 0 48 48" aria-hidden="true">
      <Figure art={`goat-${WAYS[face]}`} at={[0, 0, 48]} />
      <circle cx={x} cy={y} r="9" fill="var(--z-ink)" stroke="var(--z-paper)" strokeWidth="1.8" />
      <text
        x={x}
        y={y}
        dy="0.36em"
        textAnchor="middle"
        fill="var(--z-paper)"
        stroke="none"
        fontSize="14"
      >
        {n}
      </text>
    </svg>
  );
}
