import {
  CourseBoard,
  type CourseSpot,
  courseCount,
  courseCountSetting,
  defineGame,
  Figure,
  Seats,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  earnsThrow,
  isInner,
  LAYOUT,
  lastPath,
  OUTER,
  race,
  SHELLS,
  STARTS,
  type State,
  sides,
} from './race';
import './style.css';

const COUNTS = [2, 3, 4];

export const game = defineGame({
  name: 'Chowka Bara',
  description:
    'Throw cowrie shells and spiral toward the center. The inner ring opens only after you capture someone.',
  seats: [2, 4],
  settings: {
    pieces: courseCountSetting(
      'Pieces each',
      COUNTS,
      'Auto gives three each, or two with four players.',
    ),
  },
  setup: ({ random, seats, settings }) =>
    race.start(
      seats,
      {
        pieces: courseCount(settings.pieces, COUNTS, seats === 4 ? 2 : 3),
        shut: Array<boolean>(seats).fill(true),
        opened: false,
        circled: false,
      },
      random,
    ),
  ...race.game,
});

const angle = (a: number, b: number) =>
  Math.round(
    (Math.atan2(Math.floor(b / 5) - Math.floor(a / 5), (b % 5) - (a % 5)) * 180) / Math.PI,
  );

export default function View({ state, move }: ViewProps<typeof game>) {
  const s: State = state;
  const { bottom } = useTable();
  const route = race.course(s).routes[bottom];
  const shut = s.shut[bottom];
  const owners = sides(s.seats).map((k) => STARTS[k]);

  const spot = (sq: number): CourseSpot | undefined => {
    const owner = owners.indexOf(sq);
    if (owner >= 0) return { seat: owner, mark: 'cross', says: 'safe' };
    if (STARTS.includes(sq)) return { mark: 'cross', says: 'safe' };
    const k = route.indexOf(sq);
    if (isInner(sq))
      return {
        fill: 'var(--z-accent)',
        faint: shut,
        says: shut ? 'inner ring, shut' : 'inner ring',
        mark: k === OUTER || k === OUTER + 4 ? 'arrow' : undefined,
        turn: k === OUTER ? angle(route[OUTER - 1], route[OUTER]) : angle(sq, route[k + 1] ?? sq),
      };
    if (k === 2 || k === 6 || k === 10 || k === 14)
      return { mark: 'arrow', turn: angle(sq, route[k + 1]) };
    return undefined;
  };

  return (
    <CourseBoard
      race={race}
      state={s}
      move={move}
      layout={LAYOUT}
      turn="face"
      accent="sand"
      material="wood"
      maxCell={96}
      verb="throw"
      dice={{ count: SHELLS, cowries: true }}
      spot={spot}
      cell={(i, cell) =>
        shut && i === route[OUTER] && !cell.content
          ? { ...cell, content: <Figure name="lock" still className="cb-lock" /> }
          : undefined
      }
      path={(m) => (m === s.last ? lastPath(s) : undefined)}
      news={(m, table) => {
        if (s.opened)
          return race.again(s)
            ? 'Captured! The inner ring is open.'
            : `${table.say(m.seat, 'opened', 'opened')} the inner ring.`;
        if (race.again(s) && !m.hit.length && earnsThrow(m.by))
          return m.by === 8 ? 'Ashta!' : 'Chamma!';
        return undefined;
      }}
      prompt={([n]) =>
        shut && s.plies < s.seats * 3 ? `Move ${n}. Capture to open the middle.` : undefined
      }
      over={`All ${s.pieces} pieces are home.`}
    >
      <Seats
        compact
        scores={race.scores(s)}
        goal={s.pieces}
        notes={s.shut.map((x) => (x ? 'Locked' : 'Open'))}
      />
    </CourseBoard>
  );
}
