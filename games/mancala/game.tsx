import { type CSSProperties, type KeyboardEvent, useRef, useState } from 'react';
import {
  Board,
  defineGame,
  refuse,
  Seats,
  Status,
  seatColor,
  useBoardMotion,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { across, isOver, opening, ownerOf, PITS, pitOf, problem, sow, storeOf } from './pits';
import './style.css';

interface Last {
  seat: number;
  from: number;
  end: number;
  again: boolean;
  captured: number;
}

interface State {
  ring: number[];
  turn: number;
  last: Last | null;
}

export const game = defineGame({
  name: 'Mancala',
  description: 'Sow stones around the board. The fuller store at the end wins.',
  seats: 2,
  setup: (): State => ({ ring: opening(), turn: 0, last: null }),
  turn: (s) => s.turn,
  moves: {
    sow(s, at: number, { seat }) {
      const why = problem(s.ring, seat, at);
      if (why) refuse(why);
      const { end, again, captured, over } = sow(s.ring, seat, at);
      s.last = { seat, from: at, end, again, captured };
      if (!again && !over) s.turn = 1 - seat;
    },
  },
  end: ({ ring }) => {
    if (!isOver(ring)) return null;
    const [a, b] = [ring[storeOf(0)], ring[storeOf(1)]];
    return { winners: a === b ? [] : [a > b ? 0 : 1] };
  },
  bot: (s, { seat, strength, random }) => ['sow', choose(s.ring, seat, strength, random)],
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

const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;

function Stones({ n, most }: { n: number; most: number }) {
  return (
    <span className="m-stones" data-many={n > 6 || undefined} aria-hidden="true">
      {Array.from({ length: Math.min(n, most) }, (_, i) => (
        <i key={i} data-piece="stone" />
      ))}
    </span>
  );
}

/** Where the stones of the latest sow went, one by one. */
function sown(last: Last | null) {
  if (!last) return [];
  const mine = storeOf(last.seat);
  const paths: number[][] = [];
  for (let at = last.from; at !== last.end || !paths.length; ) {
    at = (at + 1) % 14;
    if (at === storeOf(1 - last.seat)) at = (at + 1) % 14;
    paths.push([last.from, at]);
  }
  if (last.captured) {
    paths.push([last.end, mine]);
    for (let k = 1; k < Math.min(last.captured, 6); k++) paths.push([across(last.end), mine]);
  }
  return paths;
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const { ring, turn, last } = state;
  const table = useTable();
  const send = useSend();
  const [hover, setHover] = useState<number | null>(null);
  const board = useRef<HTMLDivElement>(null);
  useBoardMotion(board, sown(last));
  const bottom = table.bottom;
  const top = 1 - bottom;
  const can = (at: number) => table.active && problem(ring, turn, at) === null;
  const play = (at: number) => {
    if (!can(at)) return;
    setHover(null);
    send(() => move('sow', at));
  };

  useKeys((k, e) => {
    const i = Number(k) - 1;
    if (!e.repeat && /^[1-9]$/.test(k) && i < PITS && table.active) {
      play(pitOf(turn, i));
      return true;
    }
  });

  let aim: ReturnType<typeof sow> | null = null;
  if (hover !== null && can(hover)) aim = sow(ring.slice(), turn, hover);

  // Visual order: the top row runs right to left, the bottom row left to right.
  const upper = Array.from({ length: PITS }, (_, i) => pitOf(top, PITS - 1 - i));
  const lower = Array.from({ length: PITS }, (_, i) => pitOf(bottom, i));

  const onKey = (e: KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
    if (!el) return;
    const at = Number(el.dataset.at);
    const rows = [upper, lower];
    const r = upper.includes(at) ? 0 : 1;
    const c = rows[r].indexOf(at);
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[
      e.key
    ];
    if (!d) return;
    e.preventDefault();
    const to = rows[r + d[0]]?.[c + d[1]];
    if (to !== undefined) board.current?.querySelector<HTMLElement>(`[data-at="${to}"]`)?.focus();
  };

  const mark = (at: number) => {
    if (aim) {
      if (at === aim.end) return 'aim';
      if (aim.captured && at === across(aim.end)) return 'take';
      return undefined;
    }
    if (last && !result) {
      if (at === last.end) return 'end';
      if (last.captured && at === across(last.end)) return 'end';
    }
    return undefined;
  };

  const pit = (at: number) => {
    const n = ring[at];
    const live = can(at);
    return (
      <button
        key={at}
        type="button"
        className="m-pit"
        data-at={at}
        data-place={at}
        data-count={n}
        data-live={live || undefined}
        data-mark={mark(at)}
        aria-disabled={!live}
        aria-label={`${table.whose(ownerOf(at))} pit ${(at % 7) + 1}, ${stones(n)}`}
        style={{ '--seat': seatColor(ownerOf(at)) } as CSSProperties}
        onClick={() => play(at)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(at)}
        onPointerLeave={() => setHover(null)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHover(at)}
        onBlur={() => setHover(null)}
      >
        <Stones n={n} most={12} />
        <b>{n}</b>
      </button>
    );
  };

  const store = (seat: number) => {
    const at = storeOf(seat);
    return (
      <div
        className="m-store"
        role="img"
        aria-label={`${table.whose(seat)} store, ${stones(ring[at])}`}
        data-mark={mark(at)}
        data-place={at}
        data-count={ring[at]}
        data-won={(result?.winners.length === 1 && result.winners[0] === seat) || undefined}
        style={{ '--seat': seatColor(seat) } as CSSProperties}
      >
        <b>{ring[at]}</b>
        <Stones n={ring[at]} most={30} />
      </div>
    );
  };

  let hint: string;
  const news = last?.captured ? `${table.name(last.seat)} captured ${stones(last.captured)}.` : '';
  if (result) hint = '';
  else if (aim?.over) hint = 'This sow ends the game.';
  else if (aim?.again) hint = 'Lands in your store for another turn.';
  else if (aim?.captured) hint = `Captures ${stones(aim.captured)}.`;
  else if (!table.active)
    hint = last?.again ? `${table.say(turn, 'go', 'goes')} again…` : table.waiting;
  else if (last?.again) hint = `${table.shared ? `${table.name(turn)}, go` : 'Go'} again.`;
  else if (news) hint = `${news} ${table.turnOf(turn)}`;
  else hint = `${table.turnOf(turn)} Pick a pit to sow.`;

  return (
    <Board fill className="mancala">
      <Seats scores={[ring[storeOf(0)], ring[storeOf(1)]]} />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div
        className="m-board"
        role="group"
        aria-label="Mancala board"
        ref={board}
        onKeyDown={onKey}
      >
        {store(top)}
        <div className="m-rows">
          {upper.map(pit)}
          <svg className="m-flow" viewBox="0 0 240 16" aria-hidden="true">
            <path d="M146 4H94m5-3.5L94 4l5 3.5M94 12h52m-5-3.5 5 3.5-5 3.5" />
          </svg>
          {lower.map(pit)}
        </div>
        {store(bottom)}
      </div>
      <Status>{hint}</Status>
    </Board>
  );
}
