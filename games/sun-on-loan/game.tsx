import {
  Board,
  defineGame,
  Figure,
  ORTHO,
  PushGrid,
  type PushSpot,
  SheetControls,
  SheetHeader,
  usePush,
  useRoom,
  useSound,
  type ViewProps,
} from 'zolvery';
import { beamLine, crossings, describe, WAYS } from './look';
import bank from './puzzles.txt';
import { type Beam, beam, board, FLOWER, type Garden, RISING } from './rules';
import './style.css';

// `pnpm puzzles sun-on-loan` makes these gardens and proves each answer.
export const game = defineGame(
  board.game({
    name: 'Sun on Loan',
    description: 'Push mirrors to bend one sunbeam through every flower.',
    bank,
  }),
);

/** Each flower that opens rings a little higher. */
const NOTES = [0, 4, 7, 12];
/** Height taken by everything around the garden. */
const AROUND = 250;

function Sunbeam({ room, light }: { room: Garden; light: Beam }) {
  const d = `M${beamLine(room, light)
    .map(([x, y]) => `${x} ${y}`)
    .join('L')}`;
  let lines = '';
  for (let c = 1; c < room.cols; c++) lines += `M${c} 0V${room.rows}`;
  for (let r = 1; r < room.rows; r++) lines += `M0 ${r}H${room.cols}`;
  return (
    <g className="sol-beam">
      <path d={lines} className="sol-lines" />
      <path d={d} className="sol-beam-glow" />
      <path d={d} className="sol-beam-edge" />
      <path d={d} className="sol-beam-core" />
    </g>
  );
}

function Mirror({ kind, sides }: { kind: string; sides: number }) {
  const d = ORTHO.map(([dr, dc], w) =>
    sides & (1 << w) ? `M24 24L${24 + dc * 24} ${24 + dr * 24}` : '',
  ).join('');
  return (
    <svg viewBox="0 0 48 48" className="sol-beam sol-mirror" aria-hidden="true">
      <Figure art="tile" at={[0, 0, 48]} still />
      {d && (
        <>
          <path d={d} className="sol-beam-edge" />
          <path d={d} className="sol-beam-core" />
        </>
      )}
      <Figure art={kind === RISING ? 'glass-rise' : 'glass-fall'} at={[0, 0, 48]} still />
    </svg>
  );
}

export default function View({ move }: ViewProps<typeof game>) {
  const play = usePush(board, move, {
    blocked: (room, pos, way) => {
      const to = room.next(pos.at, way);
      if (to === room.extra.sun) return "The sun won't budge.";
      if (!pos.blocks.includes(to)) return null;
      const on = room.next(to, way);
      if (pos.blocks.includes(on)) return 'One mirror at a time.';
      if (room.floor[on] === FLOWER) return "Mirrors can't go on flowers.";
      return null;
    },
  });
  const space = useRoom();
  const { room, pos, over } = play;
  const light = beam(room, pos);
  const sides = crossings(room, pos, light);
  const total = room.extra.flowers.length;
  const lit = light.lit.length;
  const n = play.state.steps.length;
  const was = play.before ? beam(room, play.before).lit : light.lit;
  const cellSize = Math.max(36, Math.min(80, Math.floor((space.height - AROUND) / room.rows)));

  useSound(n, (a, b) =>
    b > a && lit > was.length && !over
      ? { sound: 'note', pitch: NOTES[Math.min(lit - 1, NOTES.length - 1)], delay: 90 }
      : null,
  );

  const floor = ({ cell, floor, walker }: PushSpot) => {
    if (cell === room.extra.sun) return <Figure art="sun" still className="sol-sun" />;
    if (floor !== FLOWER) return null;
    const open = light.lit.includes(cell);
    const cls = ['sol-flower'];
    if (walker) cls.push('sol-under');
    if (open && !was.includes(cell)) cls.push('z-appear');
    return (
      <Figure
        key={open ? 'open' : 'shut'}
        art={open ? 'bloom' : 'bud'}
        still
        className={cls.join(' ')}
      />
    );
  };

  const status = n ? `${n} ${n === 1 ? 'step' : 'steps'}` : 'Push mirrors to light every flower.';

  return (
    <Board accent="rose" width={560} fill={false} material="glass" className="sunloan">
      <SheetHeader sheet={play} label="Flowers" value={lit} max={total} pips />
      <PushGrid
        play={play}
        label="Garden"
        maxCell={cellSize}
        ground={<Sunbeam room={room} light={light} />}
        floor={floor}
        walker={(facing) => <Figure art={`walker-${WAYS[facing]}`} className="sol-walker" />}
        block={({ cell, kind }) => <Mirror kind={kind} sides={sides[cell] ?? 0} />}
        cell={({ cell }) => {
          const what = describe(room, pos, light, cell);
          const where = room.grid.name(cell);
          return {
            label: what ? `${what[0].toUpperCase()}${what.slice(1)}, ${where}` : where,
            won: over && room.floor[cell] === FLOWER,
          };
        }}
      />
      <SheetControls sheet={play} status={status} reset />
    </Board>
  );
}
