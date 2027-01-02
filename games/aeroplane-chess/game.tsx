import {
  CourseBoard,
  type CourseSpot,
  courseCount,
  courseCountSetting,
  defineGame,
  Figure,
  Seats,
  seatColor,
  type Trail,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  colorOf,
  FLIGHT,
  flew,
  hangarOf,
  LANDING,
  layoutOf,
  quarters,
  race,
  type State,
  TRACK,
} from './race';
import './style.css';

const COUNTS = [2, 3, 4];

export const game = defineGame({
  name: 'Aeroplane Chess',
  description:
    'Land on your own color to leap ahead, and catch the flight straight across the board.',
  seats: [2, 4],
  settings: {
    planes: courseCountSetting(
      'Planes each',
      COUNTS,
      'Auto gives three each, or two with more players.',
    ),
  },
  setup: ({ random, seats, settings }) =>
    race.start(seats, { planes: courseCount(settings.planes, COUNTS, seats > 2 ? 2 : 3) }, random),
  ...race.game,
});

const WORDS = { one: 'plane', base: 'hangar', enter: 'Launch' };

export default function View({ state, move }: ViewProps<typeof game>) {
  const s: State = state;
  const { bottom } = useTable();
  const c = race.course(s);
  const seats = quarters(s.seats);
  const gates = c.routes.map((r) => r[FLIGHT]);

  const spot = (sq: number): CourseSpot => {
    const seat = seats.indexOf(colorOf(sq));
    if (seat < 0) return { faint: true };
    if (sq >= TRACK) return { seat, says: 'home lane' };
    const gate = gates.indexOf(sq);
    if (gate >= 0) return { seat, mark: 'star', says: 'flight' };
    return seat === bottom ? { seat, mark: 'dot', says: 'your color' } : { seat };
  };
  const trails: Trail[] = c.routes.map((r, o) => ({
    cells: [r[FLIGHT], r[LANDING]],
    color: o === bottom ? seatColor(o) : `color-mix(in srgb, ${seatColor(o)} 80%, var(--z-ink))`,
    width: o === bottom ? 0.14 : 0.09,
    dashed: true,
    arrow: true,
    inset: 0.45,
  }));

  return (
    <CourseBoard
      race={race}
      state={s}
      move={move}
      layout={layoutOf(s.seats)}
      turn="face"
      accent="sky"
      className="aero"
      words={WORDS}
      dice={{ count: 1, total: false }}
      spot={spot}
      trails={trails}
      ground={(l) =>
        [0, 1, 2, 3].map((q) => {
          const [x, y] = l.place(...hangarOf(q));
          const seat = seats.indexOf(q);
          return (
            <rect
              key={q}
              className="ac-hangar"
              x={x - 1.3}
              y={y - 1.3}
              width={2.6}
              height={2.6}
              rx={0.6}
              style={seat >= 0 ? ({ '--ac': seatColor(seat) } as object) : undefined}
            />
          );
        })
      }
      piece={(p) =>
        p.where === 'home' ? undefined : (
          <span className="ac-plane" data-base={p.where === 'base' || undefined}>
            <Figure art="plane" seat={p.seat} turn={p.where === 'base' ? 0 : p.heading + 90} />
            {p.pieces.length > 1 && <b>{p.pieces.length}</b>}
          </span>
        )
      }
      news={(m, table) =>
        flew(m.land, m.to) && !m.hit.length
          ? `${table.say(m.seat, 'flew', 'flew')} across.`
          : undefined
      }
      prompt={([n]) =>
        c.waiting(s.at, s.turn) === s.planes ? `Rolled ${n}. Launch a plane.` : undefined
      }
      over={`All ${s.planes} planes are home.`}
    >
      <Seats compact scores={race.scores(s)} goal={s.planes} />
    </CourseBoard>
  );
}
