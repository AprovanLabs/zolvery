import {
  Button,
  CourseBoard,
  courseLinks,
  defineGame,
  Figure,
  Seats,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  CASTLE,
  COLS,
  COURSE,
  choose,
  faceName,
  KING,
  LAYOUT,
  ROUTES,
  race,
  rethrow,
  type State,
  spareX,
  start,
} from './race';
import './style.css';

export const game = defineGame({
  name: 'Sáhkku',
  description:
    'Wake your soldiers with an X and chase down every rival. Land on the king to win him over.',
  seats: 2,
  setup: ({ random }) => start(random),
  ...race.game,
  moves: {
    ...race.game.moves,
    rethrow(s, _, { random }) {
      rethrow(s, random);
    },
  },
  bot: (s, { strength, random }) => choose(s, strength, random),
});

const WORDS = { one: 'soldier', face: faceName };
const LINKS = courseLinks(COURSE);

export default function View({ state, move }: ViewProps<typeof game>) {
  const s: State = state;
  const table = useTable();
  const send = useSend();
  const route = ROUTES[table.bottom];
  const angle = (a: number, b: number) =>
    Math.round(
      (Math.atan2((Math.floor(b / COLS) - Math.floor(a / COLS)) * 1.5, (b % COLS) - (a % COLS)) *
        180) /
        Math.PI,
    );
  const canThrow = table.active && spareX(s) >= 0;
  const king = <Figure art="king" seat={s.lord >= 0 ? s.lord : undefined} className="sk-king" />;

  return (
    <CourseBoard
      race={race}
      state={s}
      move={move}
      layout={LAYOUT}
      turn={table.bottom === 1 ? 2 : 0}
      accent="stone"
      material="wood"
      width={760}
      maxCell={80}
      className="sahkku"
      verb="throw"
      words={WORDS}
      links={LINKS}
      dice={{ long: true }}
      spot={(sq) => {
        if (sq === CASTLE) return { mark: 'cross', fill: 'var(--z-gold)', says: 'castle' };
        const k = route.indexOf(sq);
        if (k < 0 || (k % COLS !== 2 && k % COLS !== 6)) return undefined;
        return { mark: 'arrow', turn: angle(sq, route[k + 1]) };
      }}
      piece={(p) => {
        const i = p.pieces[0];
        return s.awake[i] ? (
          <Figure art="soldier" seat={p.seat} className="sk-piece" />
        ) : (
          <Figure art="asleep" seat={p.seat} className="sk-piece sk-asleep" />
        );
      }}
      cell={(i, cell) => {
        if (i === s.king) {
          const who = s.lord < 0 ? 'neutral king' : `${table.whose(s.lord)} king`;
          const label = (cell.label ?? '').replace(
            'move here',
            s.lord === s.turn ? 'move here' : 'recruit here',
          );
          return {
            ...cell,
            content: king,
            piece: 'king',
            count: 1,
            label: `${label}, ${who}`,
            mark: cell.mark && s.lord !== s.turn ? 'ring' : cell.mark,
          };
        }
        const j = COURSE.on(s.at, i)[0];
        if (j !== undefined && !s.awake[j]) return { ...cell, label: `${cell.label}, asleep` };
        return undefined;
      }}
      extra={
        <Button disabled={!canThrow} onClick={() => send(() => move('rethrow'))}>
          Throw X again
        </Button>
      }
      news={(m, t) => {
        if (s.royal === 1) return `${t.say(m.seat, 'recruited', 'recruited')} the king.`;
        if (m.piece === KING && m.hit.length) return 'The king captured a soldier.';
        return undefined;
      }}
      sound={() => (s.royal === 1 ? 'collect' : undefined)}
      prompt={(counts) =>
        s.plies < 6 && counts.includes(4) ? 'Play X to wake a soldier.' : undefined
      }
      over="The last soldier of one army has fallen."
    >
      <Seats
        compact
        scores={race.scores(s)}
        notes={[0, 1].map((k) => (s.lord === k ? 'Has the king' : 'Soldiers'))}
      />
    </CourseBoard>
  );
}
