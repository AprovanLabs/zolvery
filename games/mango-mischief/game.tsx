import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  Controls,
  defineGame,
  Grid,
  refuse,
  Stat,
  Stats,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { COLS, cleared, front, g, ROWS, snatch, stock, tally } from './stall';
import './style.css';

interface State {
  stall: number[];
  best: number[];
  picks: number[];
  done: boolean;
}
type Seen = Omit<State, 'best'> & { best: number[] | null };

export const game = defineGame({
  name: 'Mango Mischief',
  description: 'Pick mangoes from the stall while a monkey snatches the best one beside each pick.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random }): State => ({ ...stock(random), picks: [], done: false }),
  moves: {
    take(s, i: number) {
      if (!g.isCell(i)) refuse('Pick a mango');
      const t = tally(s.stall, s.picks);
      if (!t.left[i]) refuse('That mango is gone');
      if (!front(t.left).includes(i)) refuse('Take the front mango of a column');
      s.picks.push(i);
    },
    undo(s) {
      if (!s.picks.length) refuse('Nothing to undo');
      s.picks.pop();
    },
    clear(s) {
      if (!s.picks.length) refuse('Nothing to undo');
      s.picks = [];
    },
    keep(s) {
      if (!cleared(tally(s.stall, s.picks))) refuse('Clear the stall first');
      s.done = true;
    },
  },
  view: (s): Seen => ({ ...s, best: s.done ? s.best : null }),
  end(s) {
    if (!s.done) return null;
    const t = tally(s.stall, s.picks);
    const top = tally(s.stall, s.best).score;
    const how =
      t.score > t.lost
        ? 'Beat the monkey'
        : t.score === t.lost
          ? 'Tied the monkey'
          : 'Lost to the monkey';
    return {
      winners: t.score >= t.lost ? [0] : [],
      label: `${how} ${t.score}–${t.lost}${t.score === top ? ', a perfect haul' : ''}`,
    };
  },
  bot(v, { random, strength }) {
    const t = tally(v.stall, v.picks);
    if (cleared(t)) return ['keep'];
    const open = front(t.left).filter((i) => i >= 0);
    if (strength === 'easy') return ['take', random.pick(open)];
    const worth = (i: number) => {
      const j = snatch(t.left, i);
      return t.left[i] - (j >= 0 ? t.left[j] : 0);
    };
    return ['take', open.reduce((a, b) => (worth(b) > worth(a) ? b : a))];
  },
  boards: {
    today: {
      title: "Today's haul",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => tally(s.stall, s.picks).score,
    },
  },
});

const Monkey = () => (
  <svg className="m-monkey" viewBox="0 0 48 48" aria-hidden="true">
    <circle className="fur" cx="8" cy="24" r="6" />
    <circle className="fur" cx="40" cy="24" r="6" />
    <circle className="fur" cx="24" cy="24" r="17" />
    <path
      className="face"
      d="M24 17c-4-6-13-3-12 5 0 3 2 4 2 6 0 6 5 9 10 9s10-3 10-9c0-2 2-3 2-6 1-8-8-11-12-5z"
    />
    <circle className="ink" cx="19" cy="22" r="1.6" />
    <circle className="ink" cx="29" cy="22" r="1.6" />
    <path d="M19 30c3 3 7 3 10-1" />
  </svg>
);

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [held, setHeld] = useDraft(-1);
  const [aim, setAim] = useState<number | null>(null);
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  useKeepFocus(live && seq);

  const picks = s.best && look === 'best' ? s.best : s.picks;
  const t = tally(s.stall, picks);
  const over = cleared(t);
  const reach = live ? front(t.left).filter((i) => i >= 0) : [];
  const focus = reach.includes(held) ? held : aim !== null && reach.includes(aim) ? aim : -1;
  const prey = focus >= 0 ? snatch(t.left, focus) : -1;

  const take = (i: number) => {
    setAim(null);
    send(() => move('take', i));
  };
  const undo = () => live && s.picks.length > 0 && send(() => move('undo'));
  const keep = () => send(() => move('keep'));
  useKeys(
    live
      ? (k) => {
          if (k === 'Backspace' || k === 'u' || k === 'z') undo();
          else if (k === 'Escape' && held >= 0) setHeld(-1);
          else if (/^[1-4]$/.test(k)) {
            const i = front(t.left)[Number(k) - 1];
            if (i >= 0) i === held ? take(i) : setHeld(i);
          } else if (k === 'Enter' && held >= 0) take(held);
          else if (k === 'Enter' && over) keep();
          else return;
          return true;
        }
      : undefined,
  );

  const cell = (i: number): Cell => {
    const v = s.stall[i];
    const mine = t.mine.indexOf(i);
    const theirs = t.theirs.indexOf(i);
    if (mine >= 0 || theirs >= 0) {
      const n = (mine >= 0 ? mine : theirs) + 1;
      return {
        content: (
          <span className="m-gone">
            {theirs >= 0 && <Monkey />}
            <b>{v}</b>
            <small>{n}</small>
          </span>
        ),
        label: `${v}, ${mine >= 0 ? 'yours' : "the monkey's"} on pick ${n}`,
        className: mine >= 0 ? 'm-mine' : 'm-theirs',
        disabled: true,
        piece: false,
      };
    }
    const can = reach.includes(i);
    return {
      content: (
        <span className="m-mango" style={{ scale: String(0.78 + (v / 16) * 0.22) }}>
          <b>{v}</b>
          {i === prey && <Monkey />}
        </span>
      ),
      label: `Mango worth ${v}${can ? ', in reach' : ''}${i === prey ? ', the monkey would take it' : ''}`,
      className: `${can ? 'm-reach' : 'm-back'}${i === prey ? ' m-prey' : ''}`,
      tone: i === held ? 'hold' : undefined,
      selected: can ? i === held : undefined,
      disabled: !can,
      piece: false,
    };
  };

  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (s.best) {
    const mine = tally(s.stall, s.picks).score;
    const top = tally(s.stall, s.best).score;
    status = mine === top ? 'Nobody could have done better!' : `The best haul was ${top}.`;
    if (mine === top) tone = 'good';
  } else if (live) {
    if (over) status = 'The stall is empty. Keep this haul or undo.';
    else if (focus >= 0)
      status =
        prey >= 0
          ? `You get ${t.left[focus]}. The monkey snatches ${t.left[prey]}.`
          : `You get ${t.left[focus]} and the monkey gets nothing.`;
    else if (!s.picks.length) status = 'Pick a front mango. The monkey grabs its best neighbor.';
    else {
      const k = s.picks.length - 1;
      const j = t.theirs[k];
      status = j >= 0 ? `The monkey snatched ${s.stall[j]}.` : 'The monkey came away empty-handed.';
    }
  }

  return (
    <Board accent="sand" width={420} className="mango">
      <Stats>
        <Stat
          label={look === 'best' && s.best ? 'Best haul' : 'You'}
          value={t.score}
          tone="accent"
        />
        <Stat
          label="Monkey"
          value={
            <span className="m-stat">
              <Monkey />
              {t.lost}
            </span>
          }
        />
      </Stats>
      <div className="m-stall">
        <Grid
          columns={COLS}
          rows={ROWS}
          look="tiles"
          label="Fruit stall"
          maxCell={84}
          gap={8}
          motion={false}
          cell={cell}
          onAim={live ? setAim : undefined}
          onCell={live ? (i) => (i === held ? take(i) : setHeld(i)) : undefined}
        />
        <p className="m-front">Front of the stall</p>
      </div>
      {s.best && (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your picks' },
            { value: 'best', label: 'Best picks' },
          ]}
        />
      )}
      <Controls status={status} tone={tone}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!s.picks.length} onClick={undo} />
            <ToolButton
              tool="reset"
              disabled={!s.picks.length}
              onClick={() => send(() => move('clear'))}
            />
            {over ? (
              <Button primary onClick={keep}>
                Keep {t.score}
              </Button>
            ) : (
              <Button primary disabled={held < 0} onClick={() => take(held)}>
                {held >= 0 ? `Take ${t.left[held]}` : 'Take'}
              </Button>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
