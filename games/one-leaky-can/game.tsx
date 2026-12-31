import { useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  Controls,
  DIFFICULTY,
  type Dir,
  defineGame,
  Figure,
  Grid,
  puzzleBank,
  refuse,
  Stat,
  Stats,
  type Strength,
  ToolButton,
  turnOfDay,
  useEdits,
  useKeys,
  type ViewProps,
} from 'zolvery';
import { ahead, type Garden, g, greedy, N, ROCK, read, WORTH, walk } from './garden';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles one-leaky-can` makes these gardens.
export const gardens = puzzleBank(bank);

interface State extends Garden {
  best: number[];
  steps: number[];
  done: boolean;
}
type Seen = Omit<State, 'best'> & { best: number[] | null };

const UNDO = -1;
const RESET = -2;

/** The steps after one edit, or why it can't be made. */
function edit(gd: Garden, steps: number[], e: number): number[] | string {
  if (e === UNDO || e === RESET) {
    if (!steps.length) return 'Nothing to undo';
    return e === UNDO ? steps.slice(0, -1) : [];
  }
  if (!g.isCell(e)) return 'Pick a square';
  if (steps.length >= gd.drops) return 'The can is empty';
  if (!ahead(gd, steps).includes(e)) return "You can't step there";
  return [...steps, e];
}

const apply = (s: Seen, e: number): Seen => {
  const next = edit(s, s.steps, e);
  return typeof next === 'string' ? s : { ...s, steps: next };
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'One Leaky Can',
  description: 'Walk a leaky watering can around the garden so each flower gets just enough.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 400 },
  setup({ settings, random, daily, day }): State {
    const on = daily ? day : null;
    const text = gardens.pick(daily ? 'medium' : (settings.level as Strength), random, on);
    return { ...read(text, turnOfDay(random, on)), steps: [], done: false };
  },
  moves: {
    walk(s, edits: number[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > 50) refuse('Pick a square');
      for (const e of edits) {
        const next = edit(s, s.steps, e);
        if (typeof next === 'string') refuse(next);
        s.steps = next;
      }
    },
    finish(s) {
      if (!s.steps.length) refuse('Take a step first');
      s.done = true;
    },
  },
  view: (s): Seen => ({ ...s, best: s.done ? s.best : null }),
  end(s) {
    if (!s.done) return null;
    const w = walk(s, s.steps);
    const top = walk(s, s.best).score;
    return {
      winners: w.score * 2 >= top ? [0] : [],
      label: `Grew ${plural(w.blooms, 'flower')} for ${plural(w.score, 'point')}${w.score === top ? ', a perfect garden' : ''}`,
    };
  },
  bot(v) {
    const more = greedy(v, v.steps).slice(v.steps.length);
    if (more.length) return ['walk', more];
    return v.steps.length ? ['finish'] : ['walk', [ahead(v, [])[0]]];
  },
  boards: {
    today: {
      title: "Today's garden",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => walk(s, s.steps).score,
    },
  },
});

const Can = () => (
  <svg className="c-can" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M14 20c0-12 16-12 16 0" />
    <path className="body" d="M30 28l11-12 3 3-12 17z" />
    <path d="M39 13l7 8" />
    <path className="body" d="M10 19h22l2 22H8z" />
    <path d="M10 25c-8 0-8 11-1 11" />
    <path className="drop" d="M44 30c3 4 4 6 4 7a4 4 0 0 1-8 0c0-1 1-3 4-7z" />
  </svg>
);

const Tap = () => (
  <svg className="c-tap" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M22 8v10M14 8h16" />
    <path className="body" d="M6 18h24a10 10 0 0 1 10 10v6H30v-5H6z" />
  </svg>
);

const KEYS: Record<string, Dir> = {
  ArrowUp: [-1, 0],
  ArrowRight: [0, 1],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  w: [-1, 0],
  d: [0, 1],
  s: [1, 0],
  a: [0, -1],
};

export default function View({ move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const edits = useEdits<Seen, number>(apply, (list) => move('walk', list));
  const s = edits.state;
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const [note, setNote] = useState('');
  // Several steps of one drag can arrive before the next render.
  const now = useRef(s.steps);
  now.current = s.steps;

  const steps = s.best && look === 'best' ? s.best : s.steps;
  const w = walk(s, steps);
  const open = live ? ahead(s, steps) : [];

  const act = (e: number) => {
    const next = edit(s, now.current, e);
    if (typeof next === 'string') return false;
    now.current = next;
    setNote('');
    edits.add(e);
    return true;
  };
  const steer = (k: string) => {
    const d = KEYS[k];
    if (!d) return false;
    const at = walk(s, now.current).at;
    const to = g.step(at, d);
    if (!act(to) && now.current.length < s.drops)
      setNote(
        to >= 0 && g.neighbors(at).includes(to) && s.bed[to] !== ROCK
          ? 'No stepping straight back. Undo instead.'
          : 'Something is in the way.',
      );
    return true;
  };
  const finish = () => edits.after(() => move('finish'));
  useKeys(
    live
      ? (k) => {
          if (k === 'Backspace' || k === 'u' || k === 'z') act(UNDO);
          else if (k === 'Enter' && !open.length && steps.length) finish();
          else return steer(k);
          return true;
        }
      : undefined,
  );

  const cell = (i: number): Cell => {
    const need = s.bed[i];
    const wet = w.wet[i];
    const here = i === w.at;
    const can = open.includes(i);
    const where = g.name(i);
    if (need === ROCK)
      return {
        content: <Figure name="rock" className="c-rock" />,
        label: `${where}, rock`,
        className: 'c-stone',
        disabled: true,
        selected: false,
        piece: false,
      };
    const mood = need <= 0 ? '' : wet > need ? 'sunk' : wet === need ? 'bloom' : 'dry';
    const said =
      need > 0
        ? mood === 'bloom'
          ? `flower in bloom, ${plural(WORTH[need], 'point')}`
          : mood === 'sunk'
            ? 'flooded flower'
            : `flower worth ${plural(WORTH[need], 'point')}, needs ${plural(need - wet, 'more drop')}`
        : i === s.tap
          ? 'tap'
          : 'soil';
    return {
      content: (
        <span className={`c-spot ${mood}`} data-here={here || undefined}>
          {need > 0 && (
            <>
              <Figure
                name={mood === 'bloom' ? 'flower' : mood === 'sunk' ? 'wave' : 'sprout'}
                color={mood === 'bloom' ? 'var(--z-seat-4)' : undefined}
                className="c-plant"
              />
              <span className="c-pips">
                {Array.from({ length: need }, (_, k) => (
                  <i key={k} data-on={k < wet || undefined} />
                ))}
              </span>
              <b className="c-worth">{WORTH[need]}</b>
            </>
          )}
          {i === s.tap && !here && <Tap />}
          {here && <Can />}
          {can && <i className="c-go" />}
        </span>
      ),
      label: `${where}, ${said}${here ? ', your can' : ''}${can ? ', step here' : ''}`,
      className: `c-cell ${mood}${can ? ' c-open' : ''}`,
      disabled: !can,
      selected: false,
      piece: false,
    };
  };

  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (s.best) {
    const mine = walk(s, s.steps).score;
    const top = walk(s, s.best).score;
    status = mine === top ? 'Nobody could grow a finer garden!' : `The best walk scored ${top}.`;
    if (mine === top) tone = 'good';
  } else if (live) {
    const need = s.bed[w.at];
    const wet = w.wet[w.at];
    if (note) status = note;
    else if (!w.left) status = 'The can is empty. Finish or undo.';
    else if (!steps.length) status = 'Every step drips once. Loop back for thirstier flowers.';
    else if (need > 0 && wet > need) {
      status = 'Too much water! That flower is flooded.';
      tone = 'bad';
    } else if (need > 0 && wet === need) {
      status = `In bloom for ${plural(WORTH[need], 'point')}.`;
      tone = 'good';
    } else if (need > 0) status = `This one needs ${plural(need - wet, 'more drop')}.`;
    else status = 'Keep walking. The can never steps straight back.';
  }

  return (
    <Board accent="sky" width={440} className="can">
      <Stats>
        <Stat label={look === 'best' && s.best ? 'Best walk' : 'Points'} value={w.score} />
        <Stat label="Drops left" value={w.left} figure="drop" />
      </Stats>
      <Grid
        columns={N}
        label="Garden"
        maxCell={76}
        motion={false}
        className="c-bed"
        cell={cell}
        trail={steps.length ? [{ cells: [s.tap, ...steps], width: 0.12, offset: 0.08 }] : undefined}
        cursor={live ? w.at : undefined}
        onKey={live ? (k) => steer(k) : undefined}
        onCell={live ? (i) => act(i) : undefined}
        onPaint={
          live
            ? (i) => {
                act(i);
              }
            : undefined
        }
      />
      {s.best && (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your walk' },
            { value: 'best', label: 'Best walk' },
          ]}
        />
      )}
      <Controls status={status} tone={tone}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!steps.length} onClick={() => act(UNDO)} />
            <ToolButton tool="reset" disabled={!steps.length} onClick={() => act(RESET)} />
            <Button primary={!open.length} disabled={!steps.length} onClick={finish}>
              {steps.length ? `Finish with ${w.score}` : 'Finish'}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
