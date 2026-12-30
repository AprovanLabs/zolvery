import type { CSSProperties } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Seats,
  Status,
  Token,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { choices, claim, GOAL, g, gain, HOMES, outcome, over, SIZE, start } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Color Claim',
  description: 'Pick a color to spread your patch. Claim more than half the board.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    claim(s, color: number) {
      claim(s, color);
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
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

// Each color has a shape of its own.
const PAINTS = [
  {
    name: 'Red',
    fill: '#f2766b',
    shape: 'M12 20C5 15 3 12 3 8.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 9 1.5C21 12 19 15 12 20z',
  },
  { name: 'Orange', fill: '#f7a64a', shape: 'M12 4l9 15H3z' },
  {
    name: 'Yellow',
    fill: '#f6dc5a',
    shape: 'M12 3l2.6 5.8 6.4.7-4.8 4.3 1.4 6.2L12 16.8 6.4 20l1.4-6.2L3 9.5l6.4-.7z',
  },
  { name: 'Green', fill: '#6fcf8e', shape: 'M5 5h14v14H5z' },
  { name: 'Blue', fill: '#6aa8f2', shape: 'M12 4a8 8 0 1 0 .01 0z' },
  { name: 'Purple', fill: '#b48cf0', shape: 'M12 3l9 9-9 9-9-9z' },
];

function Mark({ color }: { color: number }) {
  return (
    <svg className="c-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PAINTS[color].shape} />
    </svg>
  );
}

const many = (n: number) => `${n} ${n === 1 ? 'tile' : 'tiles'}`;

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useDraft<number | null>(null);
  const { tiles, owner, held, counts, turn, last, moves } = state;
  useKeepFocus(table.active && moves + 1);

  const open = table.active ? choices(state) : [];
  const gains = PAINTS.map((_, c) => (open.includes(c) ? gain(state, turn, c) : null));
  const ahead = aim !== null ? gains[aim] : null;
  const coming = new Set(ahead ? [...ahead.took, ...ahead.fenced] : []);
  const fresh = new Map<number, number>();
  if (last) [...last.took, ...last.fenced].forEach((i, k) => void fresh.set(i, k));

  const play = (c: number) => {
    if (open.includes(c)) send(() => move('claim', c));
  };
  useKeys((k) => {
    const c = Number(k) - 1;
    if (!open.includes(c)) return;
    play(c);
    return true;
  });

  const cell = (i: number): Cell => {
    const who = owner[i];
    const home = HOMES.indexOf(i);
    const order = fresh.get(i);
    const paint = PAINTS[who >= 0 ? held[who] : tiles[i]];
    const what = who >= 0 ? `${table.whose(who)} patch` : paint.name.toLowerCase();
    return {
      label: `${g.name(i)}, ${what}`,
      color: paint.fill,
      disabled: who >= 0 || !open.includes(tiles[i]),
      className: [
        'c-cell',
        who >= 0 && 'c-held',
        coming.has(i) && 'c-coming',
        order !== undefined && 'c-fresh',
      ]
        .filter(Boolean)
        .join(' '),
      content:
        home >= 0 ? (
          <Token seat={home} marked />
        ) : who < 0 ? (
          <Mark color={tiles[i]} />
        ) : order !== undefined ? (
          <span
            key={moves}
            className="c-ripple"
            style={{ animationDelay: `${Math.min(order, 12) * 35}ms` }}
          />
        ) : null,
    };
  };

  const news = last
    ? !last.took.length
      ? `${table.say(last.seat, 'switched', 'switched')} to ${PAINTS[last.color].name.toLowerCase()}.`
      : `${table.say(last.seat, 'took', 'took')} ${many(last.took.length + last.fenced.length)}${
          last.fenced.length ? `, ${last.fenced.length} by fencing off` : ''
        }.`
    : '';
  let hint: string;
  if (over(state)) hint = `${news} ${GOAL} tiles win.`;
  else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = news ? `${news} ${table.waiting}` : table.waiting;
  else if (ahead && aim !== null) {
    const n = ahead.took.length + ahead.fenced.length;
    hint = `${PAINTS[aim].name} takes ${many(n)}${ahead.fenced.length ? `, ${ahead.fenced.length} by fencing off` : ''}.`;
  } else if (!last) hint = `${table.turnOf(turn)} Pick a color. ${GOAL} tiles win.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  return (
    <Board accent="stone" width={500} className="color-claim">
      <Seats scores={counts} />
      <Grid
        columns={SIZE}
        maxCell={54}
        motion={false}
        label="Board"
        flip={table.bottom === 1}
        regions={owner}
        cell={cell}
        onCell={(i) => play(tiles[i])}
        onAim={(i) => setAim(i === null ? null : tiles[i])}
      />
      <fieldset className="c-palette" aria-label="Colors">
        {PAINTS.map((p, c) => {
          const by = held.indexOf(c);
          const x = gains[c];
          const n = x ? x.took.length + x.fenced.length : 0;
          const label =
            by >= 0
              ? `${p.name}, held by ${table.name(by)}`
              : x
                ? `${p.name}, takes ${many(n)}`
                : p.name;
          return (
            <button
              key={p.name}
              type="button"
              className="c-swatch"
              style={{ '--paint': p.fill } as CSSProperties}
              aria-label={label}
              disabled={!x}
              data-held={by >= 0 || undefined}
              onClick={() => play(c)}
              onPointerMove={(e) => e.pointerType === 'mouse' && x && aim !== c && setAim(c)}
              onPointerLeave={() => setAim(null)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && x && setAim(c)}
              onBlur={() => setAim(null)}
            >
              <span className="c-chip">
                {by >= 0 ? <Token seat={by} marked size={28} /> : <Mark color={c} />}
              </span>
              <b>{by >= 0 ? '' : x ? `+${n}` : ''}</b>
            </button>
          );
        })}
      </fieldset>
      <Status className="c-hint" turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
