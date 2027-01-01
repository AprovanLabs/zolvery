import { useState } from 'react';
import {
  Board,
  Button,
  Choice,
  Controls,
  DIFFICULTY,
  defineGame,
  puzzleBank,
  refuse,
  Stat,
  Stats,
  type StepEdit,
  type Steps,
  type Strength,
  ToolButton,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { WalkMap } from './map';
import bank from './puzzles.txt';
import { between, type Day, FLAGS, greedy, open, problem, read, walk } from './walk';
import './style.css';

// `pnpm puzzles back-for-supper` makes these maps.
export const maps = puzzleBank(bank);

interface Seen extends Day, Steps<number> {
  best: number[] | null;
}
type State = Seen & { best: number[]; done: boolean };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const game = defineGame({
  name: 'Back for Supper',
  description: 'Pick the best flags to visit on a walk and get home before dark.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 400 },
  setup({ settings, random, daily, day }): State {
    const on = daily ? day : null;
    const level = daily ? null : (settings.level as Strength);
    const text = maps.pick(level ?? 'medium', random, on);
    return { ...read(text, turnOfDay(random, on)), steps: [], hints: 0, level, done: false };
  },
  moves: {
    step(s, edits: StepEdit<number>[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > 40) refuse('Pick a flag');
      for (const e of edits) {
        if (!Array.isArray(e) || e.length !== 2) refuse('Pick a flag');
        const [keep, more] = e;
        if (!Number.isInteger(keep) || keep < 0 || keep > s.steps.length)
          refuse('There is no such stop');
        if (!Array.isArray(more) || more.length > FLAGS) refuse('Pick a flag');
        s.steps = s.steps.slice(0, keep);
        for (const stop of more) {
          const why = problem(s, s.steps, stop);
          if (why) refuse(why);
          s.steps.push(stop);
        }
      }
    },
    finish(s) {
      if (!s.steps.length) refuse('Visit a flag first');
      s.done = true;
    },
  },
  view: ({ done, best, ...s }): Seen => ({ ...s, best: done ? best : null }),
  end(s) {
    if (!s.done) return null;
    const { score } = walk(s, s.steps);
    const top = walk(s, s.best).score;
    return {
      winners: score * 2 >= top ? [0] : [],
      label:
        score === top
          ? `${plural(score, 'point')}, a perfect walk`
          : `${plural(score, 'point')} from ${plural(s.steps.length, 'flag')}`,
    };
  },
  bot(v) {
    const more = greedy(v, v.steps).slice(v.steps.length);
    if (!more.length) return ['finish'];
    const edits: StepEdit<number>[] = [[v.steps.length, more]];
    return ['step', edits];
  },
  boards: {
    today: {
      title: "Today's walk",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => walk(s, s.steps).score,
    },
  },
});

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<Seen>(move);
  const { state: s, live } = play;
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const [aim, setAim] = useState<number | null>(null);

  const over = !!s.best;
  const mine = walk(s, s.steps).score;
  const top = s.best ? walk(s, s.best).score : 0;
  const perfect = over && mine >= top;
  const showBest = !!s.best && !perfect && look === 'best';
  const steps = showBest ? s.best! : s.steps;
  const w = walk(s, steps);
  const reach = live ? open(s, steps) : [];

  const trip = (stop: number) => {
    const there = between(s, w.at, stop);
    const home = between(s, stop, 0);
    return { there, home, spare: w.left - there - home };
  };

  const pick = (stop: number) => {
    const now = play.now();
    setAim(null);
    const at = now.indexOf(stop);
    if (at >= 0) {
      // Going back to an earlier stop, or taking back the last one.
      play.keep(at === now.length - 1 ? at : at + 1);
      return;
    }
    if (!problem(s, now, stop)) {
      play.add(stop);
      return;
    }
    const cur = walk(s, now);
    const short = between(s, cur.at, stop) + between(s, stop, 0) - cur.left;
    play.say(`Too far. You'd need ${plural(short, 'more minute')}.`);
  };

  let status = '';
  let tone: 'good' | undefined;
  if (over) {
    status = perfect ? 'Home for supper with a perfect walk!' : `The best walk scored ${top}.`;
    if (perfect) tone = 'good';
  } else if (live) {
    const seen = aim !== null && steps.includes(aim);
    if (aim !== null && seen) {
      status = aim === w.at ? 'Take back this stop.' : 'Go back to this stop.';
    } else if (aim !== null) {
      const t = trip(aim);
      status =
        t.spare >= 0
          ? `${t.there} min there, ${t.home} min home, ${t.spare} to spare`
          : `${t.there} min there and ${t.home} min home is too far`;
    } else if (!steps.length) status = 'Tap a flag to walk there. Bog is slow.';
    else if (!reach.length) status = 'Time to head home for supper.';
    else status = 'Pick another flag or head home.';
  }

  return (
    <Board accent="sea" width={440} className="supper">
      <Stats>
        <Stat label={showBest ? 'Best walk' : 'Points'} value={w.score} />
        <Stat
          label={over ? 'Minutes out' : 'Minutes left'}
          value={over ? w.spent + w.home : w.left}
          figure="sun"
        />
        <Stat
          label={over ? 'Flags' : 'Walk home'}
          value={over ? steps.length : w.home}
          figure={over ? 'flag' : 'house'}
        />
      </Stats>
      <WalkMap
        day={s}
        steps={steps}
        over={over}
        live={live}
        aim={aim}
        onAim={setAim}
        onPick={pick}
      />
      {over && !perfect && (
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
      <Controls status={status} tone={tone} error={live ? play.error : null}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!play.canUndo} onClick={play.undo} />
            <Button
              primary
              disabled={!steps.length}
              onClick={() => {
                setAim(null);
                play.finish();
              }}
            >
              {steps.length ? `Go home with ${w.score}` : 'Go home'}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
