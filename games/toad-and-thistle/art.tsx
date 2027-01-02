// Drawings for Toad and Thistle, kept in `art/`.
import { Figure } from 'zolvery';

import { TINTS } from './garden';

export { TINTS };

const LIFE = ['toad', 'bee', 'snail'];
const LAND = ['pond', 'thistle', 'clover'];

export function Creature({ kind, happy }: { kind: number; happy?: boolean }) {
  return <Figure art={happy ? `happy-${LIFE[kind]}` : LIFE[kind]} className="tt-life" />;
}

export function Ground({ kind }: { kind: number }) {
  return <Figure art={LAND[kind]} still className="tt-land" />;
}

/** A swatch of ground with its mark. */
export function Swatch({ kind }: { kind: number }) {
  return (
    <span className="tt-swatch" style={{ background: TINTS[kind] }}>
      <Ground kind={kind} />
    </span>
  );
}
