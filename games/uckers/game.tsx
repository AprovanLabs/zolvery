import {
  CourseBoard,
  courseCount,
  courseCountSetting,
  defineGame,
  Seats,
  seatColor,
  Token,
  Tower,
  type ViewProps,
} from 'zolvery';
import {
  CENTER,
  HARBOR,
  harborOf,
  isLane,
  layoutOf,
  quarterOf,
  quarters,
  race,
  type State,
} from './race';
import './style.css';

const COUNTS = [2, 3, 4];

export const game = defineGame({
  name: 'Uckers',
  description:
    "Split two dice between your pieces and pair them into barriers your opponents can't pass.",
  seats: [2, 4],
  teams: 2,
  settings: {
    pieces: courseCountSetting(
      'Pieces each',
      COUNTS,
      'Auto gives four each, or three with four players.',
    ),
  },
  setup: ({ random, seats, settings }) =>
    race.start(
      seats,
      { pieces: courseCount(settings.pieces, COUNTS, seats === 4 ? 3 : 4) },
      random,
    ),
  ...race.game,
});

const WORDS = { base: 'harbor', enter: 'Launch' };

export default function View({ state, move }: ViewProps<typeof game>) {
  const s: State = state;
  const c = race.course(s);
  const seats = quarters(s.seats);
  const scores = race.scores(s);
  const team = s.seats === 4;
  const helping = race.who(s, s.turn).length > 1;
  return (
    <CourseBoard
      race={race}
      state={s}
      move={move}
      layout={layoutOf(s.seats)}
      turn="face"
      accent="sea"
      material="wood"
      className="uckers"
      words={WORDS}
      stacks
      ground={(l) => {
        const [cx, cy] = l.place(CENTER[0], CENTER[1]);
        const h = HARBOR / 2 - 0.1;
        return (
          <>
            {[0, 1, 2, 3].map((q) => {
              const [x, y] = l.place(...harborOf(q));
              const seat = seats.indexOf(q);
              return (
                <rect
                  key={q}
                  className="uk-harbor"
                  x={x - h}
                  y={y - h}
                  width={h * 2}
                  height={h * 2}
                  rx={0.5}
                  style={seat >= 0 ? ({ '--uk': seatColor(seat) } as object) : undefined}
                />
              );
            })}
            <rect
              className="uk-port"
              x={cx - 1.45}
              y={cy - 1.45}
              width={2.9}
              height={2.9}
              rx={0.3}
            />
          </>
        );
      }}
      spot={(sq) => {
        const q = quarterOf(sq);
        if (q < 0) return undefined;
        const seat = seats.indexOf(q);
        if (seat < 0) return isLane(sq) ? { faint: true } : undefined;
        return isLane(sq) ? { seat, says: 'home lane' } : { seat, mark: 'ring', says: 'doorstep' };
      }}
      piece={(p) =>
        p.where === 'base' ? (
          <span className="uk-fleet">
            {p.pieces.map((i) => (
              <Token key={i} seat={p.seat} marked />
            ))}
          </span>
        ) : p.where === 'track' &&
          p.pieces.length > 1 &&
          !isLane(p.cell) &&
          p.seats.every((k) => k === p.seat) ? (
          <Tower layers={p.seats} shape="square" marked count={p.pieces.length > 2} />
        ) : undefined
      }
      prompt={(counts) =>
        helping
          ? 'Move for your partner.'
          : c.waiting(s.at, s.turn) === s.pieces && counts.includes(6)
            ? 'Launch a piece with the 6.'
            : undefined
      }
      over="Every piece on the winning side is home."
    >
      {team ? (
        <Seats compact sides={[0, 1, 0, 1]} scores={scores.slice(0, 2)} goal={s.pieces * 2} />
      ) : (
        <Seats compact scores={scores} goal={s.pieces} />
      )}
    </CourseBoard>
  );
}
