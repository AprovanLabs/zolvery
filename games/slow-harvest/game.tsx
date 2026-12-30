import { useEffect, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Controls,
  defineGame,
  Grid,
  refuse,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  canGo,
  type Field,
  finished,
  g,
  grow,
  MOVES,
  plan,
  plant,
  RIPE,
  SIZE,
  walk,
  way,
} from './field';
import './style.css';

interface State extends Field {
  path: number[];
  par: number;
  done: boolean;
}

/** Routes the planner keeps at each step. Par comes from a narrower search. */
const WIDTH = 16;
const PAR_WIDTH = 2;

export const game = defineGame({
  name: 'Slow Harvest',
  description: 'Pick one crop a move. Every crop you pass doubles.',
  daily: { optional: true, attempts: 1 },
  setup: ({ random }): State => {
    const f = plant(random);
    return { ...f, path: [], par: plan(f, MOVES, PAR_WIDTH).score, done: false };
  },
  moves: {
    go(s, to: number) {
      if (!g.isCell(to)) refuse('Pick a crop');
      const w = walk(s, s.path);
      if (w.picked.length >= MOVES) refuse('No moves left');
      if (!w.crops[to]) refuse('Nothing grows there');
      if (!canGo(w, to)) refuse('Move in a straight line');
      s.path = [...s.path, to];
    },
    undo(s) {
      if (!s.path.length) refuse('Nothing to undo');
      s.path = s.path.slice(0, -1);
    },
    clear(s) {
      if (!s.path.length) refuse('Nothing to undo');
      s.path = [];
    },
    bank(s) {
      if (!finished(walk(s, s.path))) refuse('Use all your moves first');
      s.done = true;
    },
  },
  end: (s) =>
    s.done ? { winners: [0], label: `Harvested ${walk(s, s.path).score} points` } : null,
  bot: (s, { strength }) => {
    const w = walk(s, s.path);
    if (finished(w)) return ['bank'];
    const width = strength === 'hard' ? WIDTH : strength === 'medium' ? 4 : 1;
    return ['go', plan(w, MOVES - w.picked.length, width).first];
  },
  boards: {
    today: {
      title: "Today's harvest",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => walk(s, s.path).score,
    },
  },
});

/** The crop under the pointer or the keyboard focus. */
function useAim() {
  const [aim, setAim] = useState(-1);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!box) return;
    const cellAt = (t: EventTarget | null) =>
      Number((t as HTMLElement).closest?.('[data-cell]')?.getAttribute('data-cell') ?? -1);
    const on = new AbortController();
    const o = { signal: on.signal };
    box.addEventListener(
      'pointermove',
      (e) => e.pointerType === 'mouse' && setAim(cellAt(e.target)),
      o,
    );
    box.addEventListener('pointerleave', () => setAim(-1), o);
    box.addEventListener(
      'focusin',
      (e) => (e.target as HTMLElement).matches(':focus-visible') && setAim(cellAt(e.target)),
      o,
    );
    box.addEventListener('focusout', () => setAim(-1), o);
    return () => on.abort();
  }, [box]);
  return [aim, setAim, setBox] as const;
}

const stage = (v: number) => (v >= RIPE ? 4 : v >= 8 ? 3 : v >= 4 ? 2 : 1);

export default function View({ state, move, myTurn, result, daily }: ViewProps<typeof game>) {
  const send = useSend();
  const [aim, setAim, box] = useAim();
  const { path, par } = state;
  const w = walk(state, path);
  const live = myTurn && !result;
  const over = finished(w);
  const moving = live && !over;

  const target = moving && aim >= 0 && canGo(w, aim) ? aim : -1;
  const ahead = target >= 0 ? way(w.at, target)! : [];
  const from = path.length > 1 ? path[path.length - 2] : state.at;
  const behind = path.length ? way(from, w.at)! : [];
  const before = path.length ? walk(state, path.slice(0, -1)).crops : w.crops;

  const go = (i: number) => {
    setAim(-1);
    send(() => move('go', i));
  };
  const undo = () => {
    if (live && path.length) send(() => move('undo'));
  };
  useKeys((k) => {
    if (live && (k === 'Backspace' || k === 'u' || k === 'z')) {
      undo();
      return true;
    }
  });

  const cell = (i: number): Cell => {
    const where = `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const v = w.crops[i];
    if (i === w.at)
      return {
        content: (
          <svg className="s-picker" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M11 17c0-13 18-13 18 0" />
            <path className="s-basket" d="M5 17h30l-4 17H9z" />
            <path d="M15 23l1 6M25 23l-1 6" />
          </svg>
        ),
        label: `Your basket, ${where}`,
        className: 's-here',
        disabled: true,
      };
    if (!v) {
      const order = path.indexOf(i);
      return {
        content: order >= 0 ? <span className="s-order">{order + 1}</span> : null,
        label: order >= 0 ? `Picked on move ${order + 1}, ${where}` : `Bare soil, ${where}`,
        className: ahead.includes(i) ? 's-soil s-ahead' : 's-soil',
        disabled: true,
      };
    }
    const reach = moving && canGo(w, i);
    const grows = ahead.includes(i) && v < RIPE;
    const grew = target < 0 && behind.includes(i) && before[i] < v;
    return {
      content: (
        <span key={v} className="s-crop" data-stage={stage(grows ? grow(v) : v)}>
          {grows ? grow(v) : v}
          {grows && <em>{v * 2 > RIPE ? `+${RIPE - v}` : '×2'}</em>}
          {grew && <em>{before[i] * 2 > RIPE ? `+${RIPE - before[i]}` : '×2'}</em>}
        </span>
      ),
      label: `Crop worth ${v}${v >= RIPE ? ', fully ripe' : ''}, ${where}${reach ? ', in reach' : ''}`,
      className: `${reach ? 's-reach' : 's-far'}${i === target ? ' s-target' : ''}${grows || grew ? ' s-grow' : ''}`,
      tone: i === target ? 'hold' : reach ? 'soft' : undefined,
      disabled: !reach,
    };
  };

  let status: string;
  const gap = w.score - par;
  if (!live) {
    status = !state.done
      ? ''
      : gap > 0
        ? `${gap} over par. Fine picking!`
        : gap === 0
          ? 'Right on par.'
          : `${-gap} short of par.`;
  } else if (over) {
    status =
      path.length < MOVES
        ? 'No crops in reach. Bank this or undo.'
        : 'Out of moves. Bank this or undo to try again.';
  } else if (target >= 0) {
    const n = ahead.filter((i) => w.crops[i] > 0 && w.crops[i] < RIPE).length;
    status = n
      ? `Pick ${w.crops[target]} and double ${n} crop${n === 1 ? '' : 's'}.`
      : `Pick ${w.crops[target]}.`;
  } else if (!path.length) {
    status = daily
      ? "Today's field. Pass crops to double them."
      : 'Move straight to a crop. Crops you pass double.';
  } else {
    const left = MOVES - path.length;
    status = `Picked ${w.picked[w.picked.length - 1]}. ${left} move${left === 1 ? '' : 's'} left.`;
  }

  return (
    <Board className="harvest" width={420}>
      <div className="s-head">
        <div className="s-score" role="img" aria-label={`Score ${w.score}`}>
          <span>Harvest</span>
          <b>{w.score}</b>
        </div>
        <div className="s-score s-par" role="img" aria-label={`Par ${par}`}>
          <span>Par</span>
          <b>{par}</b>
        </div>
      </div>
      <ol className="s-moves" aria-label="Moves">
        {Array.from({ length: MOVES }, (_, i) => (
          <li
            key={i}
            data-used={i < path.length || undefined}
            aria-label={i < path.length ? `Move ${i + 1}: ${w.picked[i]}` : `Move ${i + 1}: unused`}
          >
            {w.picked[i] ?? ''}
          </li>
        ))}
      </ol>
      <div className="s-field" ref={box} data-still={!moving || undefined}>
        <Grid
          columns={SIZE}
          look="tiles"
          label="Field"
          maxCell={72}
          gap={8}
          cell={cell}
          onCell={live ? go : undefined}
        />
      </div>
      <Controls status={status} className="s-controls">
        {live && (
          <>
            <Button disabled={!path.length} onClick={undo}>
              Undo
            </Button>
            <Button disabled={!path.length} onClick={() => send(() => move('clear'))}>
              Start over
            </Button>
            {over && (
              <Button primary onClick={() => send(() => move('bank'))}>
                Bank {w.score}
              </Button>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
