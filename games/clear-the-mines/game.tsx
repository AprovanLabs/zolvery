import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  Choice,
  Controls,
  defineGame,
  Figure,
  Grid,
  HintButton,
  Meter,
  SheetHeader,
  useEdits,
  useKeepFocus,
  type ViewProps,
} from 'zolvery';
import { COVERED, type Flag, MINE, type Seen, STRIKES, setFlag, shapeOf } from './field';
import { mines } from './rules';
import './style.css';

export const game = defineGame(mines());

const none = () => {};

export default function View({ state, move, myTurn, result, seq, daily }: ViewProps<typeof game>) {
  const edits = useEdits<Seen, Flag>(setFlag, (list) => move('flag', list), 40);
  const s = edits.state;
  const live = myTurn && !result;
  useKeepFocus(live && seq);
  const [flagging, setFlagging] = useState(false);
  const [error, say] = useState<string | null>(null);
  const busy = useRef(new Set<number>());
  const g = shapeOf(s.rows, s.cols);
  const won = !!result?.winners.length;

  const flag = (i: number) => {
    say(null);
    if (s.seen[i] === COVERED) edits.add([i, s.flags[i] ? 0 : 1]);
  };
  const dig = (i: number) => {
    say(null);
    const v = s.seen[i];
    if (s.flags[i]) return say('That square is flagged. Take the flag off to uncover it.');
    if (v === 0 || v === MINE) return;
    if (v > 0) {
      const near = g.around[i];
      const marked = near.filter((j) => s.flags[j] || s.seen[j] === MINE).length;
      if (!near.some((j) => s.seen[j] === COVERED && !s.flags[j])) return;
      if (marked !== v)
        return say(`Flag ${v} ${v === 1 ? 'mine' : 'mines'} here first, then tap the number.`);
    }
    if (busy.current.has(i)) return;
    busy.current.add(i);
    void edits.after(() => move('dig', [i])).then(() => busy.current.delete(i));
  };
  const press = (i: number) => (flagging && s.seen[i] === COVERED ? flag(i) : dig(i));
  const key = (k: string, i: number) => {
    const c = k.toLowerCase();
    if (c === 'f') flag(i);
    else if (c === 'd') dig(i);
    else return false;
    return true;
  };

  const cell = (i: number): Cell => {
    const v = s.seen[i];
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    if (v === MINE) {
      return {
        label: `${where}, mine`,
        content: <Figure name="bomb" />,
        tone: s.flags[i] ? undefined : 'bad',
        className: 'm-open',
      };
    }
    if (v === COVERED) {
      const on = !!s.flags[i] || won;
      return {
        label: `${where}, ${on ? 'flagged' : 'covered'}`,
        content: on ? <Figure name="flag" color="var(--z-bad)" /> : undefined,
        className: 'm-cover',
      };
    }
    return {
      label: `${where}, ${v || 'clear'}`,
      content: v ? <span className={`m-n m-n${Math.min(v, 4)}`}>{v}</span> : undefined,
      className: 'm-open',
      last: live && i === s.last,
      piece: false,
    };
  };

  const safe = s.seen.length - s.total;
  const found = s.seen.filter((v) => v >= 0 && v !== MINE).length;
  const bar = {
    state: { hints: s.hints || s.hits, level: s.level },
    live,
    undo: none,
    clear: none,
    hint: none,
    canUndo: false,
    started: true,
    error: null,
    news: null,
  };
  const struck = live && s.last >= 0 && state.seen[s.last] === MINE;
  let status = flagging
    ? 'Tap a covered square to flag it.'
    : 'Tap to uncover. Each number counts the mines touching it.';
  if (struck) {
    const left = STRIKES - s.hits;
    status = `That was a mine. ${left === 1 ? 'One more ends the game.' : `${left} more end the game.`}${daily && s.hits === 1 && !s.hints ? " This run is off today's leaderboard." : ''}`;
  }

  return (
    <Board accent="sand" width={480} className="mines">
      <SheetHeader sheet={bar} label="Cleared" value={found} max={safe} />
      <Grid
        columns={s.cols}
        rows={s.rows}
        label="Field"
        maxCell={Math.round(440 / s.rows)}
        motion="place"
        cell={cell}
        {...(live ? { onCell: press, onKey: key, onAlt: flag } : {})}
      />
      <Controls
        status={live ? status : null}
        tone={struck ? 'bad' : undefined}
        error={live ? error : null}
        hints={bar.state.hints}
      >
        {live && (
          <>
            <Choice
              label="Tapping"
              value={flagging ? 'flag' : 'dig'}
              onChange={(v) => {
                say(null);
                setFlagging(v === 'flag');
              }}
              options={[
                { value: 'dig', label: 'Uncover' },
                { value: 'flag', label: 'Flag' },
              ]}
            />
            <Meter
              label="Chances"
              value={STRIKES - s.hits}
              max={STRIKES}
              figure="heart"
              hideLabel
            />
            <HintButton
              tool="hint"
              onClick={() => {
                say(null);
                void edits.after(() => move('hint'));
              }}
            />
          </>
        )}
      </Controls>
    </Board>
  );
}
