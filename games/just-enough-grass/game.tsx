import { type CSSProperties, useRef } from 'react';
import {
  Beside,
  Board,
  cellOutline,
  defineGame,
  Figure,
  ORTHO,
  PushGrid,
  type PushSpot,
  SheetControls,
  Stat,
  Stats,
  SteerPad,
  usePush,
  useRoom,
  type ViewProps,
} from 'zolvery';
import { board, type Field, pen, verdict } from './field';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles just-enough-grass` makes these fields.
export const game = defineGame(
  board.game({
    name: 'Just Enough Grass',
    description: 'Push hay bales to fence a sheep into a pen of exactly the right size.',
    bank,
  }),
);

/** Height taken by the counts and controls when stacked, and by the counts alone. */
const STACKED = 250;
const WIDE = 90;

const r2 = (n: number) => Math.round(n * 100) / 100;
const disc = (x: number, y: number, r: number) =>
  `M${r2(x - r)} ${r2(y)}a${r} ${r} 0 1 1 ${r2(2 * r)} 0a${r} ${r} 0 1 1 ${r2(-2 * r)} 0Z`;

/** Overlapping clumps of leaves, joined to neighboring hedges. */
function hedges(f: Field) {
  const is = (c: number) => c >= 0 && f.floor[c] === '#';
  let shape = '';
  let leaves = '';
  for (const c of f.cells('#')) {
    const x = f.grid.col(c);
    const y = f.grid.row(c);
    const flip = (c * 7) % 3 === 0;
    const at = (u: number) => x + (flip ? 1 - u : u);
    shape += disc(at(0.32), y + 0.34, 0.24) + disc(at(0.67), y + 0.32, 0.25);
    shape += disc(at(0.33), y + 0.67, 0.25) + disc(at(0.68), y + 0.68, 0.24);
    shape += disc(x + 0.5, y + 0.5, 0.34);
    if (is(f.next(c, 1))) shape += `M${x + 0.5} ${y + 0.12}h1v.76h-1Z`;
    if (is(f.next(c, 2))) {
      shape += `M${x + 0.12} ${y + 0.5}h.76v1h-.76Z`;
      const far = f.next(f.next(c, 2), 1);
      if (is(f.next(c, 1)) && is(far)) shape += `M${x + 0.5} ${y + 0.5}h1v1h-1Z`;
    }
    const s = flip ? -1 : 1;
    leaves += `M${r2(at(0.24))} ${y + 0.4}q${0.04 * s}-.14 ${0.18 * s}-.15`;
    leaves += `M${r2(at(0.56))} ${y + 0.76}q${0.14 * s}.02 ${0.2 * s}-.12`;
    leaves += `M${r2(at(0.6))} ${y + 0.36}q${0.08 * s}-.04 ${0.13 * s}.03`;
  }
  return { shape, leaves };
}

export default function View({ move }: ViewProps<typeof game>) {
  const play = usePush(board, move, {
    sound(f, a, b) {
      if (!board.shifted(f, a, b)) return null;
      const was = pen(f, a);
      const is = pen(f, b);
      return was.inside && !is.inside && is.cells.length !== f.extra.size
        ? { sound: 'collect', force: 0.5 }
        : { sound: 'thud', force: 0.5 };
    },
    blocked(f, p, d) {
      const to = f.next(p.at, d);
      if (to === f.extra.sheep) return 'Let the sheep sleep.';
      if (f.solid(to)) return null;
      return f.next(to, d) === f.extra.sheep
        ? "Don't push hay onto the sheep."
        : "That bale won't budge.";
    },
  });
  const { room: f, pos, over } = play;
  const { sheep, size } = f.extra;
  const { cells, inside } = pen(f, pos);
  const count = cells.length;
  const grass = new Map(cells.map((c, i) => [c, i + 1]));
  const numbered = count <= size + 4;
  const mood = over ? 'right' : count < size ? 'small' : inside ? 'open' : 'closed';

  // The field fits the screen and keeps its size once solved.
  const space = useRoom();
  const kept = useRef(0);
  if (!over) kept.current = space.height;
  const tall = kept.current || space.height;
  const fit = (room: number) =>
    `${Math.max(36, Math.min(88, Math.floor(room / f.rows), Math.floor(600 / f.cols))) * f.cols + 6}px`;
  const widths = {
    '--g-stacked': fit(tall - STACKED),
    '--g-wide': fit(Math.max(360, tall - WIDE)),
  } as CSSProperties;

  const hedge = hedges(f);
  const tufts = f.grid.cells
    .filter((c) => f.floor[c] === '.' && (c * 7) % 3 !== 0 && !(numbered && grass.has(c)))
    .map((c) => {
      const x = r2(f.grid.col(c) + 0.3 + ((c * 37) % 5) * 0.1);
      const y = r2(f.grid.row(c) + 0.45 + ((c * 13) % 4) * 0.1);
      return `M${r2(x - 0.1)} ${r2(y - 0.1)}l.07.12.03-.17.03.17.07-.12`;
    })
    .join('');

  const cell = (s: PushSpot) => {
    const n = grass.get(s.cell);
    const what =
      s.floor === '#'
        ? 'hedge'
        : s.cell === sheep
          ? 'sheep'
          : s.block >= 0
            ? 'hay bale'
            : s.walker
              ? n
                ? "dog on the sheep's grass"
                : 'dog'
              : n
                ? "sheep's grass"
                : 'bare ground';
    return { label: `${what}, ${f.grid.name(s.cell)}`, won: false };
  };

  return (
    <Board accent="leaf" width={960} fill={false} material="soft" className="grass">
      <Beside
        width={320}
        side={
          <>
            {play.live && (
              <SteerPad
                onSteer={(d) => play.go(ORTHO.findIndex((o) => o[0] === d[0] && o[1] === d[1]))}
              />
            )}
            <SheetControls
              sheet={play}
              reset
              status={play.pushed ? verdict(f, pos) : `Fence in exactly ${size} squares of grass.`}
            />
          </>
        }
      >
        <div className="g-field" style={widths}>
          <Stats>
            <Stat
              label="Grass now"
              value={count}
              tone={over ? 'good' : count < size ? 'bad' : undefined}
            />
            <Stat label="Grass wanted" value={size} tone="accent" />
          </Stats>
          <PushGrid
            play={play}
            label="Field"
            maxCell={88}
            pad={false}
            walls={false}
            ground={
              <g data-mood={mood}>
                <path
                  className="g-pen"
                  d={cellOutline(f.rows, f.cols, (c) => grass.has(c), {
                    round: 0.22,
                    inner: 0.1,
                    inset: 0.04,
                  })}
                />
                <path className="g-tufts" d={tufts} />
                <path className="g-hedge-edge" d={hedge.shape} />
                <path className="g-hedge" d={hedge.shape} />
                <path className="g-leaves" d={hedge.leaves} />
              </g>
            }
            walker={() => <Figure art="dog" />}
            block={() => <Figure art="bale" />}
            floor={(s) =>
              s.cell === sheep ? (
                <Figure art={over ? 'sheep-awake' : 'sheep'} still />
              ) : (
                numbered &&
                grass.has(s.cell) && (
                  <span className="g-count" data-mood={mood} aria-hidden="true">
                    {grass.get(s.cell)}
                  </span>
                )
              )
            }
            cell={cell}
          />
        </div>
      </Beside>
    </Board>
  );
}
