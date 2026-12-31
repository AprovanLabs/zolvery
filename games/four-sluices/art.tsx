import type { Outcome, Role } from './rules';

/** A sluice gate across the channel, with the boat waiting before it. */
export function Gate({ boat, out }: { boat: boolean | null; out?: Outcome }) {
  const jammed = out === 'jammed';
  return (
    <svg className="fs-art fs-gate" viewBox="0 0 152 70" aria-hidden="true" data-out={out}>
      <path className="water" d="M2 50h148v18H2z" />
      <path d="M2 50h148" />
      <path className="ripple" d="M12 60q5-4 10 0t10 0M116 60q5-4 10 0t10 0" />
      {boat && (
        <g className="boat">
          <path d="M30 16v28" />
          <path className="sail" d="M30 17l15 22H30z" />
          <path className="sail" d="M26 23v16H15z" />
          <path className="hull" d="M10 44h40l-6 11H16z" />
        </g>
      )}
      {boat === null && (
        <text x="30" y="42" textAnchor="middle">
          ?
        </text>
      )}
      <g className="door">
        <rect className="plank" x="64" y="30" width="30" height="32" />
        <path d="M64 41h30M64 51h30M66 60l26-28" />
        <path d="M79 30V6" />
      </g>
      <rect className="post" x="58" y="14" width="7" height="52" rx="1.5" />
      <rect className="post" x="93" y="14" width="7" height="52" rx="1.5" />
      <rect className="post" x="54" y="11" width="50" height="7" rx="2" />
      <path d="M72 5h14" />
      {jammed && (
        <g className="jam">
          <circle cx="118" cy="24" r="12" />
          <path d="M113.5 19.5l9 9M122.5 19.5l-9 9" />
        </g>
      )}
    </svg>
  );
}

export function Current({ turn }: { turn: number }) {
  return (
    <svg
      className="fs-current"
      viewBox="0 0 24 24"
      style={{ rotate: `${turn}deg` }}
      aria-hidden="true"
    >
      <path d="M5 12h13M12 6l6 6-6 6" />
    </svg>
  );
}

export function Emblem({ of }: { of: Role }) {
  return (
    <svg className="fs-art fs-emblem" viewBox="0 0 48 48" aria-hidden="true">
      {of === 'keeper' ? (
        <>
          <circle className="sail" cx="24" cy="24" r="14" />
          <circle className="hull" cx="24" cy="24" r="5" />
          <path d="M24 4v15M24 29v15M4 24h15M29 24h15" />
        </>
      ) : (
        <>
          <path d="M12 44V5" />
          <path className="ink" d="M12 7h28l-7 11 7 11H12z" />
          <circle className="sail" cx="23" cy="18" r="4.5" />
        </>
      )}
    </svg>
  );
}
