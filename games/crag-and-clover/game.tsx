import { useState } from 'react';
import {
  Board,
  type Cell,
  choiceSetting,
  defineGame,
  Grid,
  type LandShape,
  type Lesson,
  Seats,
  Status,
  Token,
  type Trail,
  useCoach,
  useConfirm,
  useKeepFocus,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { CRAG, LEVELS, makeLand } from './land';
import { claim, groundOf, left, open, outcome, over, scores, start, takes, WORTH } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Crag and Clover',
  description: 'Claim rich meadows and take them back from the high ground above.',
  seats: 2,
  settings: {
    land: choiceSetting(
      'Map',
      [
        { value: 'any', label: 'Any' },
        { value: 'mainland', label: 'Mainland' },
        { value: 'isthmus', label: 'Isthmus' },
        { value: 'ring', label: 'Inner sea' },
      ],
      'any',
      'The shape of the land. Both players get matching halves.',
    ),
  },
  setup: ({ random, settings }) =>
    start(makeLand(random, settings.land === 'any' ? undefined : (settings.land as LandShape))),
  turn: (s) => s.turn,
  moves: {
    claim(s, at: number, { seat }) {
      claim(s, seat, at);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['claim', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

/** Meadow, hill, and crag, set in `style.css`. */
const SHADES = ['var(--cc-meadow)', 'var(--cc-hill)', 'var(--cc-crag)'];
const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
const lands = (n: number) => `${n} ${n === 1 ? 'territory' : 'territories'}`;

interface Moment {
  live: boolean;
  made: number;
  /** Whether a claim could take land from above, or at the same height. */
  above: boolean;
  beside: boolean;
  took: boolean;
}

const LESSONS: Lesson<Moment>[] = [
  {
    id: 'claim',
    when: (m) => m.live && m.made < 2,
    done: (m) => m.made >= 2,
    text: 'Claim land within two steps. Numbers are points.',
  },
  {
    id: 'above',
    when: (m) => m.live && m.above,
    done: (m) => m.took,
    text: 'Claim high ground to take rival land below it.',
  },
  {
    id: 'beside',
    when: (m) => m.live && m.beside,
    done: (m) => m.took,
    text: 'Touch rival land twice to take it at the same height.',
  },
];

function Piece({ seat, worth, className }: { seat: number; worth: number; className?: string }) {
  return <Token seat={seat} shape={seat ? 'square' : 'disc'} count={worth} className={className} />;
}

export default function View({ state: s, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useState<number | null>(null);
  const g = groundOf(s);
  const ts = s.map.territories;
  const done = over(s);
  const live = table.active && !done;
  const seat = s.turn;
  const choices = live ? open(g, s.owner, seat) : [];
  const { held, press } = useConfirm<number>((at) => {
    setAim(null);
    send(() => move('claim', at));
  });
  useKeepFocus(live && seq + 1);
  const coach = useCoach(LESSONS, {
    live,
    made: s.made,
    above: choices.some((i) => takes(g, s.owner, seat, i).some((j) => g.height[j] < g.height[i])),
    beside: choices.some((i) =>
      takes(g, s.owner, seat, i).some((j) => g.height[j] === g.height[i]),
    ),
    took: s.last?.seat === table.bottom && s.last.took.length > 0,
  });

  const pick = held ?? aim;
  const aimed = pick !== null && choices.includes(pick) ? pick : -1;
  const taken = aimed >= 0 ? takes(g, s.owner, seat, aimed) : [];
  const gain = aimed >= 0 ? taken.reduce((n, j) => n + g.worth[j], g.worth[aimed]) : 0;
  const last = s.last;
  const all = scores(s);

  const cell = (i: number): Cell => {
    const o = s.owner[i];
    const h = g.height[i];
    const worth = WORTH[h];
    const can = choices.includes(i);
    const words = [ts[i].name, LEVELS[h].toLowerCase(), points(worth)];
    words.push(o < 0 ? 'free' : table.whose(o));
    if (can) {
      const n = takes(g, s.owner, seat, i).length;
      words.push(n ? `claim and take ${n}` : 'claim');
      if (held === i) words.push('tap again to claim');
    }
    const fresh = !done && aimed < 0 && last?.at === i;
    if (fresh) words.push('last move');
    const base = {
      label: words.join(', '),
      color: SHADES[h],
      className: h === CRAG ? 'cc-crag' : undefined,
    };
    if (o >= 0) {
      const prey = taken.includes(i);
      return {
        ...base,
        disabled: true,
        piece: o,
        mark: prey ? 'ring' : undefined,
        content: (
          <Piece
            seat={o}
            worth={worth}
            className={prey ? 'cc-prey' : fresh ? 'cc-last' : undefined}
          />
        ),
      };
    }
    if (i === aimed)
      return {
        ...base,
        piece: false,
        mark: 'ring',
        content: <Piece seat={seat} worth={worth} className="cc-ghost" />,
      };
    return {
      ...base,
      disabled: !can,
      piece: false,
      content: (
        <span className="cc-worth" data-can={can || undefined}>
          {worth}
        </span>
      ),
    };
  };

  const from = aimed >= 0 ? aimed : !done && last ? last.at : -1;
  const trail: Trail[] = (aimed >= 0 ? taken : (last?.took ?? [])).flatMap((j) =>
    from < 0
      ? []
      : [
          {
            cells: [from, j],
            arrow: aimed >= 0,
            width: aimed >= 0 ? 0.07 : 0.06,
            inset: 0.26,
            color:
              aimed >= 0 ? 'var(--z-ink)' : 'color-mix(in srgb, var(--z-ink) 45%, transparent)',
          },
        ],
  );

  const news = last?.took.length
    ? `${table.say(last.seat, 'took', 'took')} ${lands(last.took.length)}. `
    : '';
  let hint: string;
  if (done)
    hint =
      all[0] === all[1]
        ? `Tied ${all[0]} to ${all[1]}. The first player wins ties.`
        : `${Math.max(...all)} to ${Math.min(...all)}.`;
  else if (result) hint = 'The game is over.';
  else if (!live) hint = `${news}${table.waiting}`;
  else if (aimed >= 0) {
    const what = taken.length
      ? `Take ${taken.length}, gain ${points(gain)}.`
      : `${LEVELS[g.height[aimed]]}, ${points(gain)}.`;
    hint = held !== null ? `${what} Tap again.` : what;
  } else if (last && last.passed >= 0)
    hint = `${table.say(last.passed, 'have', 'has')} no move. ${table.say(seat, 'go', 'goes')} again.`;
  else if (left(s, seat) === 1) hint = `${news}${table.whose(seat)} last turn.`;
  else hint = `${news}${table.turnOf(seat)}`;

  return (
    <Board accent="stone" width={640} material="stone" className="crag">
      <Seats
        scores={all}
        notes={[0, 1].map((p) => {
          const n = left(s, p);
          return `${n} ${n === 1 ? 'turn' : 'turns'} left`;
        })}
      />
      <Grid
        map={s.map}
        label="Map"
        flip={table.bottom === 1}
        motion="place"
        cell={cell}
        onCell={press}
        onAim={setAim}
        trail={trail}
      />
      <Status
        turn={live && seat}
        done={!!result}
        tone={held !== null && live ? 'hold' : undefined}
        coach={aimed < 0 && !news && !(last && last.passed >= 0) ? coach : undefined}
      >
        {hint}
      </Status>
    </Board>
  );
}
