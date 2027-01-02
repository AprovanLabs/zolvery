import {
  CourseBoard,
  courseCount,
  courseCountSetting,
  defineGame,
  Seats,
  Tower,
  type ViewProps,
} from 'zolvery';
import { LAYOUT, PAD, race, SPACES, type State } from './race';
import './style.css';

const COUNTS = [5, 7, 9];

export const game = defineGame({
  name: 'Tibetan Sho',
  description:
    'Stack your coins into an army that flattens any stack its size or smaller. Every stack or capture earns another roll.',
  seats: [2, 4],
  teams: 2,
  settings: { coins: courseCountSetting('Coins each', COUNTS, 7) },
  setup: ({ random, seats, settings }) =>
    race.start(seats, { coins: courseCount(settings.coins, COUNTS, 7) }, random),
  ...race.game,
});

const WORDS = { one: 'coin', square: 'space' };
const LINKS = Array.from({ length: SPACES }, (_, i): [number, number] => [
  i,
  i + 1 < SPACES ? i + 1 : LAYOUT.homes[0],
]);

export default function View({ state, move }: ViewProps<typeof game>) {
  const s: State = state;
  const scores = race.scores(s);
  return (
    <CourseBoard
      race={race}
      state={s}
      move={move}
      layout={LAYOUT}
      look="dots"
      links={LINKS}
      accent="clay"
      material="metal"
      className="sho"
      words={WORDS}
      ground={(l) => {
        const [x, y] = l.place(PAD[0], PAD[1]);
        return (
          <g transform={`translate(${x} ${y})`}>
            <circle className="sho-pad" r={1.45} />
            <circle className="sho-stitch" r={1.2} />
            <path className="sho-knot" d="M0-0.7 0.7 0 0 0.7-0.7 0zM0-0.35 0.35 0 0 0.35-0.35 0z" />
          </g>
        );
      }}
      spot={(sq) => (sq === 0 ? { big: true, mark: 'arrow', turn: 180, says: 'start' } : undefined)}
      piece={(p) =>
        p.where !== 'home' && p.pieces.length > 1 ? (
          <Tower layers={p.seats} marked count />
        ) : undefined
      }
      over={`All ${s.coins} coins are home.`}
    >
      {s.seats === 4 ? (
        <Seats compact sides={[0, 1, 0, 1]} scores={scores.slice(0, 2)} goal={s.coins} />
      ) : (
        <Seats compact scores={scores} goal={s.coins} />
      )}
    </CourseBoard>
  );
}
