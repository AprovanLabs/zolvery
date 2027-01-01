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
  Grid,
  puzzleBank,
  refuse,
  Stat,
  Stats,
  type StepEdit,
  type Steps,
  type Strength,
  Text,
  ToolButton,
  turnOfDay,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Crab, Gauge, Ripple, Shell, Surf, sand } from './art';
import bank from './puzzles.txt';
import {
  ahead,
  EVERY,
  g,
  grab,
  N,
  problem,
  read,
  type Sandbar,
  stepsLeft,
  TOP,
  untilRise,
  walk,
} from './sandbar';
import './style.css';

// `pnpm puzzles cocklewalk` shapes these sandbars and finds the best walk over each.
export const sandbars = puzzleBank(bank);

interface State extends Sandbar, Steps<number> {
  par: number;
  best: number[];
}
type Seen = Omit<State, 'best'> & { best: number[] | null };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'Cocklewalk',
  description: 'Gather shells on a sandbar before the rising tide cuts you off.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: sandbars.count('medium'),
    content: ({ day, random }) => sandbars.pick('medium', random, day),
  },
  setup({ content, settings, random, daily, day }): State {
    const given = content !== null && content !== undefined;
    const level = given || daily ? null : (settings.level as Strength);
    const on = daily ? day : null;
    const text = given ? content : sandbars.pick(level ?? 'medium', random, on);
    return { ...read(text, turnOfDay(random, on)), steps: [], hints: 0, level };
  },
  moves: {
    step(s, edits: StepEdit<number>[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > 40) refuse('Pick a square');
      for (const e of edits) {
        if (!Array.isArray(e) || e.length !== 2) refuse('Pick a square');
        const [keep, more] = e;
        if (!Number.isInteger(keep) || keep < 0 || keep > s.steps.length)
          refuse('There is no such step');
        if (!Array.isArray(more) || more.length > 40) refuse('Pick a square');
        const steps = s.steps.slice(0, keep);
        for (const to of more) {
          const why = problem(s, steps, to);
          if (why) refuse(why);
          steps.push(to);
        }
        s.steps = steps;
      }
    },
    finish(s) {
      if (!s.steps.length) refuse('Pick a square to start on');
      s.settled = true;
    },
  },
  view: (s): Seen => ({ ...s, best: s.settled ? s.best : null }),
  end(s) {
    if (!s.settled) return null;
    const { score, found } = walk(s, s.steps);
    const perfect = score >= walk(s, s.best).score;
    return {
      winners: score >= s.par ? [0] : [],
      label: `Gathered ${plural(found, 'shell')} for ${plural(score, 'point')}${perfect ? ', a perfect walk' : ''}`,
    };
  },
  bot(v): ['finish'] | ['step', StepEdit<number>[]] {
    const more = grab(v, v.steps).slice(v.steps.length);
    if (!more.length) return ['finish'];
    return ['step', [[v.steps.length, more]]];
  },
  boards: {
    today: {
      title: "Today's shells",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => walk(s, s.steps).score,
    },
  },
});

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

const lasts = (n: number) => (n === 1 ? '1 step left' : `${n} steps left`);

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<Seen>(move);
  const { state: s, live } = play;
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const [aim, setAim] = useState<number | null>(null);
  const [peek, setPeek] = useState<{ at: number; key: string } | null>(null);

  const dragging = useRef(-1);

  const mine = walk(s, s.steps);
  useSound(mine.score, (was, now) => now > was && 'collect');
  useSound(mine.tide, (was, now) => now > was && { sound: 'splash', force: 0.6, delay: 120 });

  const shown = s.best && look === 'best' ? s.best : s.steps;
  const w = shown === s.steps ? mine : walk(s, shown);
  const started = shown.length > 0;
  const open = live && started ? ahead(s, shown) : [];
  const stuck = started && !ahead(s, shown).length;
  const rise = untilRise(w.taken);
  const key = s.steps.join();
  const aimed = aim === null || aim === w.at ? -1 : aim;
  const seen = !live || stuck ? -1 : peek?.key === key ? peek.at : aimed;

  // A finished walk is shown over the whole sandbar.
  const leftAt = (i: number) => stepsLeft(s.heights[i], s.best ? 0 : w.taken);
  const go = (i: number) => {
    if (problem(s, play.now(), i)) return false;
    play.add(i);
    setAim(null);
    return true;
  };
  const press = (i: number) => {
    if (go(i)) return;
    if (i === w.at) return setPeek(null);
    setPeek(peek?.key === key && peek.at === i ? null : { at: i, key });
  };
  const steer = (k: string) => {
    const now = play.now();
    if (!now.length) return false;
    if (k === 'Enter' && !ahead(s, now).length) {
      play.finish();
      return true;
    }
    const d = KEYS[k];
    if (!d) return false;
    const to = g.step(now[now.length - 1], d);
    if (!go(to))
      play.say(to < 0 ? 'That is the edge of the sandbar.' : 'The tide has that square.');
    return true;
  };

  const cell = (i: number): Cell => {
    const left = leftAt(i);
    const here = i === w.at;
    const worth = w.left[i];
    const can = open.includes(i);
    const wet = !left;
    const soon = !wet && left <= rise && !s.best;
    const cls = ['cw-cell'];
    if (wet) cls.push('cw-wet');
    if (s.best) cls.push('cw-done');
    if (soon) cls.push('cw-soon');
    if (can) cls.push('cw-open');
    if (seen >= 0 && !wet && leftAt(seen) === left) cls.push('cw-same');
    const what = [g.name(i)];
    if (here) what.push('your crab');
    if (worth) what.push(`${wet ? 'lost ' : ''}shell worth ${worth}`);
    if (i === shown[0] && !here) what.push('where you started');
    if (s.best) {
      if (!worth && !here && i !== shown[0]) what.push('sand');
    } else what.push(wet ? 'under water' : `${lasts(left)}${soon ? ', floods next' : ''}`);
    if (can) what.push('step here');
    else if (live && !started) what.push('start here');
    return {
      content: (
        <>
          {soon && <Surf />}
          <span className="cw-spot">
            {here ? (
              <Crab />
            ) : worth ? (
              <Shell worth={worth} />
            ) : i === shown[0] ? (
              <i className="cw-from" />
            ) : wet ? (
              <Ripple />
            ) : null}
          </span>
          {!wet && !s.best && <Gauge left={left} />}
        </>
      ),
      label: what.join(', '),
      className: cls.join(' '),
      color: wet ? 'var(--z-accent)' : sand(s.heights[i]),
      mark: can && !worth ? 'dot' : undefined,
      selected: false,
      piece: here ? 'crab' : false,
      won: here && !!s.best && w.score >= s.par,
    };
  };

  let status = '';
  let tone: 'good' | undefined;
  if (s.best) {
    const top = walk(s, s.best).score;
    if (mine.score >= top) {
      status = 'Nobody could gather more on this sandbar!';
      tone = 'good';
    } else status = `The best walk gathers ${top}.`;
  } else if (live) {
    if (seen >= 0 && leftAt(seen)) {
      const n = leftAt(seen);
      status = started
        ? `Sand like this floods in ${plural(n, 'step')}.`
        : `This sand floods in ${plural(n, 'step')}. Tap to start here.`;
    } else if (seen >= 0) status = 'The tide has covered that sand.';
    else if (!started) status = 'Pick any square to start. More marks last longer.';
    else if (stuck) status = 'Cut off by the tide. Finish or undo.';
    else if (rise === 1) status = 'Next step floods the sand with waves.';
    else status = 'Walk to a square beside you, or drag.';
  }

  return (
    <Board accent="sea" width={480} material="soft" className="cockle">
      <Stats>
        <Stat label={shown === s.steps ? 'Points' : 'Best walk'} value={w.score} />
        <Stat label="Par" value={s.par} tone={w.score >= s.par ? 'good' : undefined} />
        <Stat
          label="Tide rises in"
          value={stuck || s.best ? '–' : rise}
          figure="wave"
          tone={live && started && !stuck && rise === 1 ? 'accent' : undefined}
        />
      </Stats>
      <Grid
        columns={N}
        label="Sandbar"
        maxCell={80}
        className="cw-bar"
        regions={g.cells.map((i) => (leftAt(i) ? s.heights[i] : 0))}
        cell={cell}
        trail={
          shown.length > 1
            ? [
                {
                  cells: shown,
                  width: 0.09,
                  color: s.best ? 'rgb(22 22 22 / 0.6)' : 'rgb(22 22 22 / 0.3)',
                },
              ]
            : undefined
        }
        cursor={live && started ? w.at : undefined}
        onKey={live ? steer : undefined}
        onCell={live ? press : undefined}
        onAim={
          live
            ? (i) => {
                setAim(i);
                if (i !== null && i !== w.at) setPeek(null);
              }
            : undefined
        }
        onPaint={
          live
            ? (i, from, stroke) => {
                const now = play.now();
                if (i === from) {
                  const ok = !now.length || now[now.length - 1] === from || go(i);
                  dragging.current = ok ? stroke : -1;
                }
                if (dragging.current === stroke) go(i);
              }
            : undefined
        }
      />
      {s.best ? (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your walk' },
            { value: 'best', label: 'Best walk' },
          ]}
        />
      ) : (
        <div className="cw-key" aria-hidden="true">
          <Text look="quiet">Low</Text>
          <span className="cw-scale">
            {Array.from({ length: TOP }, (_, k) => (
              <i key={k} style={{ background: sand(k + 1) }} />
            ))}
          </span>
          <Text look="quiet">High</Text>
          <span className="cw-each">
            <Gauge left={EVERY} />
            <Text look="quiet">= {EVERY} steps</Text>
          </span>
        </div>
      )}
      <Controls status={status} tone={tone} error={live ? play.error : null}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!started} onClick={play.undo} />
            <ToolButton tool="reset" disabled={!started} onClick={play.clear} />
            <Button primary disabled={!started} onClick={play.finish}>
              {started ? `Finish with ${w.score}` : 'Finish'}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
