// Drawings for Thornstop on a 48 by 48 square. Sides run up, right, down, left.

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

/** A spiky burst around the middle of the square. */
function burst(points: number, outer: number, inner: number, turn = 0) {
  let d = '';
  for (let k = 0; k < points * 2; k++) {
    const a = ((k / (points * 2)) * 360 + turn) * (Math.PI / 180);
    const r = k % 2 ? inner : outer - (k % 4 ? 3 : 0);
    d += `${k ? 'L' : 'M'}${(24 + r * Math.cos(a)).toFixed(1)} ${(24 + r * Math.sin(a)).toFixed(1)}`;
  }
  return `${d}z`;
}
const BUSH = [burst(9, 19, 11), burst(8, 19, 11, 12)];
const SPROUT = burst(7, 10, 5.5, -90);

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
          <path className="bush" d={BUSH[seed % 2]} />
          <path className="curl" d="M17 27c-1-7 6-11 11-8s4 10-2 11-7-5-3-7 5 2 3 3" />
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
          <path className="sprout" d={SPROUT} />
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
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path
          className="base"
          transform="translate(0 4)"
          d="M13 6l22-1c5 0 8 4 8 9l1 16c0 5-3 9-8 9l-23 1c-5 0-9-3-9-8l1-17c0-5 3-9 8-9z"
        />
        <path
          className="top"
          d="M13 6l22-1c5 0 8 4 8 9l1 16c0 5-3 9-8 9l-23 1c-5 0-9-3-9-8l1-17c0-5 3-9 8-9z"
        />
        {!order && <path className="seam" d="M27 6l-3 12 9 8 10 1M24 18l-11 5" />}
      </svg>
      {order ? <b>{order}</b> : null}
    </span>
  );
}

const HUSK = burst(10, 23, 18.5, -90);

/** A bramble seed counting down the turns until it sprouts. */
export function Seed({ wait }: { wait: number }) {
  return (
    <span className="ts-seed" data-soon={wait === 1 || undefined}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d={HUSK} />
      </svg>
      <b>{wait}</b>
    </span>
  );
}
