import { Figure } from 'zolvery';

// A round gardener in a wide sun hat.
export const Gardener = () => <Figure art="gardener" className="bs-gardener" />;
// An arched garden gate.
export const Gate = () => <Figure art="gate" className="bs-gate" />;
export const Shears = ({ spent }: { spent?: boolean }) => (
  <Figure art="shears" className={spent ? 'bs-shears bs-spent' : 'bs-shears'} />
);
