import { Figure } from 'zolvery';
import type { Act, Kite } from './rules';

export function Emblem({ of }: { of: Act }) {
  return <Figure art={of} still className="sk-art" />;
}

/** A plain diamond kite, as hidden kites look from the ground. */
export function Diamond({ lit }: { lit?: boolean }) {
  return (
    <svg className="sk-diamond" viewBox="-13 -18 26 36" aria-hidden="true">
      <path className={lit ? 'a' : 'p'} d="M0-16l11 12L0 16-11-4z" />
      <path className="t" d="M0-16V16M-11-4h22" />
    </svg>
  );
}

export function Face({ of, name }: { of: Kite; name: string }) {
  return (
    <svg className="sk-face" viewBox="0 0 60 84" aria-hidden="true">
      <Figure art={of} still at={[8, 10, 44]} />
      <text x="30" y="72" textAnchor="middle">
        {name}
      </text>
    </svg>
  );
}
