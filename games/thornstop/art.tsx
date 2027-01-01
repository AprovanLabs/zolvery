// Drawings for Thornstop on a 48 by 48 square. Sides run up, right, down, left.
import { Figure } from 'zolvery';

const TURN = [0, 90, 180, 270];

/** The outline of one square of a joined patch, inset on the sides that end it. */
function patch(joins: readonly boolean[], inset: number, round: number) {
  const [u, r, d, l] = joins;
  const t = u ? -1 : inset;
  const b = d ? 49 : 48 - inset;
  const x0 = l ? -1 : inset;
  const x1 = r ? 49 : 48 - inset;
  const c = (a: boolean, e: boolean) => (a || e ? 0 : round);
  const tl = c(u, l);
  const tr = c(u, r);
  const br = c(d, r);
  const bl = c(d, l);
  const fill = `M${x0 + tl} ${t}H${x1 - tr}Q${x1} ${t} ${x1} ${t + tr}V${b - br}Q${x1} ${b} ${x1 - br} ${b}H${x0 + bl}Q${x0} ${b} ${x0} ${b - bl}V${t + tl}Q${x0} ${t} ${x0 + tl} ${t}z`;
  let edge = '';
  if (!u) edge += `M${x0 + tl} ${t}H${x1 - tr}${tr ? `Q${x1} ${t} ${x1} ${t + tr}` : ''}`;
  if (!r) edge += `M${x1} ${t + tr}V${b - br}${br ? `Q${x1} ${b} ${x1 - br} ${b}` : ''}`;
  if (!d) edge += `M${x1 - br} ${b}H${x0 + bl}${bl ? `Q${x0} ${b} ${x0} ${b - bl}` : ''}`;
  if (!l) edge += `M${x0} ${b - bl}V${t + tl}${tl ? `Q${x0} ${t} ${x0 + tl} ${t}` : ''}`;
  return { fill, edge };
}

export function Pond({ joins, seed }: { joins: boolean[]; seed: number }) {
  const { fill, edge } = patch(joins, 4, 16);
  return (
    <svg className="ts-ground ts-pond" viewBox="0 0 48 48" aria-hidden="true">
      <path className="fill" d={fill} />
      <path className="edge" d={edge} />
      <path
        className="ripple"
        d={seed % 2 ? 'M14 21q5-4 10 0t10 0M19 30q5-4 10 0' : 'M14 28q5-4 10 0t10 0M19 19q5-4 10 0'}
      />
    </svg>
  );
}

export function Brambles({
  joins,
  seed,
  bare,
}: {
  joins: boolean[];
  seed: number;
  bare?: boolean;
}) {
  return (
    <svg className="ts-ground ts-bramble" viewBox="0 0 48 48" aria-hidden="true">
      {joins.map(
        (on, k) =>
          on && (
            <g key={k} transform={`rotate(${TURN[k]} 24 24)`}>
              <path className="vine" d="M20 16C12 10 30 6 24 -1c-2 3-1 4 1 5M29 14c6-6-4-10-5-15" />
            </g>
          ),
      )}
      {!bare && (
        <g transform={`rotate(${seed * 47} 24 24)`}>
          <Figure art={seed % 2 ? 'bramble-2' : 'bramble'} at={[0, 0, 48]} />
        </g>
      )}
    </svg>
  );
}

/** Marks a square the brambles take next. */
export function Shoots({ from, bare }: { from: boolean[]; bare: boolean }) {
  return (
    <svg className="ts-ground ts-shoots" viewBox="0 0 48 48" aria-hidden="true">
      <rect x="3" y="3" width="42" height="42" rx="8" />
      {bare && (
        <>
          {from.map(
            (on, k) =>
              on && (
                <path key={k} transform={`rotate(${TURN[k]} 24 24)`} d="M24 1c-4 6 4 10 0 17" />
              ),
          )}
          <Figure art="shoot" at={[0, 0, 48]} />
        </>
      )}
    </svg>
  );
}

export function Tuft({ seed }: { seed: number }) {
  return (
    <svg className="ts-ground ts-tuft" viewBox="0 0 48 48" aria-hidden="true">
      <path
        transform={seed % 2 ? 'translate(-7 6)' : 'translate(7 -6)'}
        d="M20 28l-3-6M24 28v-9M28 28l3-6"
      />
    </svg>
  );
}

export function Stone({ order }: { order?: number }) {
  return (
    <span className="ts-stone">
      <Figure art={order ? 'stone-plain' : 'stone'} />
      {order ? <b>{order}</b> : null}
    </span>
  );
}

/** A bramble seed counting down the turns until it sprouts. */
export function Seed({ wait }: { wait: number }) {
  return (
    <span className="ts-seed">
      <Figure art={wait === 1 ? 'seed-soon' : 'seed'} />
      <b>{wait}</b>
    </span>
  );
}
