import { useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  Controls,
  DIFFICULTY,
  defineGame,
  Figure,
  Grid,
  ORTHO,
  puzzleBank,
  refuse,
  Stat,
  Stats,
  type Strength,
  ToolButton,
  turnOfDay,
  useEdits,
  useKeepFocus,
  useKeys,
  useSound,
  type ViewProps,
} from 'zolvery';
import { Brambles, Pond, Seed, Shoots, Stone, Tuft } from './art';
import {
  BED,
  BED_WORTH,
  BEDS,
  COLS,
  type Garden,
  GRASS,
  g,
  LOST,
  POND,
  pave,
  problem,
  quick,
  ROWS,
  read,
  replay,
  STONE,
  type Stored,
  seeded,
  tally,
  thorny,
  waitOf,
} from './garden';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles thornstop` grows these gardens and plays them through.
export const gardens = puzzleBank(bank);

interface State extends Stored {
  steps: number[];
  done: boolean;
}
type Seen = Omit<State, 'best'> & { best: number[] | null };

const UNDO = -1;
const RESET = -2;

/** The steps after one edit, or why it can't be made. */
function edit(cells: readonly number[], steps: number[], e: number): number[] | string {
  if (e === UNDO || e === RESET) {
    if (!steps.length) return 'Nothing to undo';
    return e === UNDO ? steps.slice(0, -1) : [];
  }
  return problem(replay(cells, steps), e) || [...steps, e];
}

const apply = (s: Seen, e: number): Seen => {
  const next = edit(s.cells, s.steps, e);
  return typeof next === 'string' ? s : { ...s, steps: next };
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const scoreOf = (s: State) => replay(s.cells, s.steps).safe;

export const game = defineGame({
  name: 'Thornstop',
  description: 'Lay one paving stone a turn to keep spreading brambles off your flower beds.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: gardens.count('medium') },
  setup({ settings, random, daily, day }): State {
    const on = daily ? day : null;
    const text = gardens.pick(daily ? 'medium' : (settings.level as Strength), random, on);
    return { ...read(text, turnOfDay(random, on)), steps: [], done: false };
  },
  moves: {
    pave(s, edits: number[]) {
      if (!Array.isArray(edits) || edits.length === 0 || edits.length > 60) refuse('Pick a square');
      for (const e of edits) {
        const next = edit(s.cells, s.steps, e);
        if (typeof next === 'string') refuse(next);
        s.steps = next;
      }
    },
    finish(s) {
      if (replay(s.cells, s.steps).reach.length) refuse('Stop the brambles first');
      s.done = true;
    },
  },
  view: (s): Seen => ({ ...s, best: s.done ? s.best : null }),
  end(s) {
    if (!s.done) return null;
    const { beds, score } = tally(replay(s.cells, s.steps).cells);
    return {
      winners: score >= s.target ? [0] : [],
      label: `Saved ${beds} of ${BEDS} flower beds for ${plural(score, 'point')}`,
    };
  },
  bot(v) {
    let now = replay(v.cells, v.steps);
    if (!now.reach.length) return ['finish'];
    const more: number[] = [];
    while (now.reach.length && more.length < 4) {
      const i = quick(now);
      more.push(i);
      now = pave(now, i);
    }
    return ['pave', more];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: scoreOf,
    },
  },
});

const sides = (i: number, is: (j: number) => boolean) =>
  ORTHO.map((d) => {
    const j = g.step(i, d);
    return j >= 0 && is(j);
  });

const NAMES = ['grass', 'pond', 'flower bed', 'brambles', 'paving stone', 'overgrown flower bed'];

/** What the latest stone did. */
function news(before: Garden, now: Garden): { text: string; tone?: 'good' | 'bad' } | null {
  const gained = now.safe - before.safe;
  const lost = now.grown.filter((i) => now.cells[i] === LOST).length;
  if (gained > 0) return { text: `That stone saved ${plural(gained, 'point')}.`, tone: 'good' };
  if (lost) {
    return {
      text:
        lost === 1 ? 'The brambles took a flower bed.' : `The brambles took ${lost} flower beds.`,
      tone: 'bad',
    };
  }
  if (now.grown.some((i) => seeded(before.cells[i]))) return { text: 'A bramble seed sprouted.' };
  return null;
}

export default function View({ move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const edits = useEdits<Seen, number>(apply, (list) => move('pave', list));
  const s = edits.state;
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const [note, setNote] = useState('');
  const [aim, setAim] = useState(-1);
  // Several presses can arrive before the next render.
  const latest = useRef(s.steps);
  latest.current = s.steps;

  const key = s.cells.join();
  const shown = s.best && look === 'best' ? s.best : s.steps;
  const line = shown.join();
  const { now, before } = useMemo(() => {
    const before = replay(s.cells, shown.slice(0, -1));
    return { before, now: shown.length ? pave(before, shown[shown.length - 1]) : before };
  }, [key, line]);
  const over = !now.reach.length;
  const { beds, score } = tally(now.cells);
  const top = useMemo(() => (s.best ? replay(s.cells, s.best).safe : 0), [key, !!s.best]);
  const mine = s.best ? replay(s.cells, s.steps).safe : score;

  useSound(s.steps.length, (was, n) => {
    if (n < was) return { sound: 'erase', force: 0.6 };
    if (!now.grown.length) return 'place';
    return ['place', { sound: 'crack', force: 0.35, delay: 160 }];
  });
  useKeepFocus(live && s.steps.length);

  const act = (e: number) => {
    const next = edit(s.cells, latest.current, e);
    if (typeof next === 'string') return setNote(`${next}.`);
    latest.current = next;
    setNote('');
    setAim(-1);
    edits.add(e);
  };
  const press = (i: number) => {
    const steps = latest.current;
    // Tapping the latest stone lifts it again.
    act(steps.length && steps[steps.length - 1] === i ? UNDO : i);
  };
  const finish = () => {
    if (!replay(s.cells, latest.current).reach.length) void edits.after(() => move('finish'));
  };
  useKeys(
    live
      ? (k) => {
          if (/^([uUzZ]|Backspace)$/.test(k)) {
            if (latest.current.length) act(UNDO);
            return true;
          }
          if (k === 'Enter' && over) {
            finish();
            return true;
          }
        }
      : undefined,
  );

  const reach = new Set(now.reach);
  const next = new Set(now.next);
  const last = shown[shown.length - 1];
  const preview = live && aim >= 0 && !problem(now, aim) ? pave(now, aim).safe - now.safe : 0;

  const cell = (i: number): Cell => {
    const v = now.cells[i];
    const seed = (i * 7 + (i >> 3)) % 8;
    const soon = next.has(i);
    const can = live && v === GRASS && reach.has(i);
    const saved = (v === GRASS || v === BED) && !reach.has(i);
    const order = shown.indexOf(i) + 1;
    const said = [
      g.name(i),
      seeded(v) ? `bramble seed, sprouts in ${plural(waitOf(v), 'turn')}` : NAMES[v],
    ];
    if (v === STONE) said.push(`number ${order}`);
    if (v === BED) said.push(plural(BED_WORTH, 'point'));
    if (soon) said.push('brambles next turn');
    if (saved && !over) said.push('safe');
    if (can) said.push('pave here');
    if (live && i === last) said.push('lift it');
    const kind = thorny(v) ? 'thorn' : v === POND ? 'pond' : saved ? 'safe' : 'grass';
    return {
      label: said.join(', '),
      className: `ts-cell ts-${kind}${soon ? ' ts-soon' : ''}${can ? ' ts-open' : ''}${
        live && i === last ? ' ts-last' : ''
      }`,
      piece: false,
      content: (
        <span className="ts-spot">
          {v === POND && <Pond joins={sides(i, (j) => now.cells[j] === POND)} seed={seed} />}
          {thorny(v) && (
            <span key="thorn" className="ts-grow z-appear">
              <Brambles
                joins={sides(i, (j) => thorny(now.cells[j]))}
                seed={seed}
                bare={v === LOST}
              />
              {v === LOST && (
                <span className="ts-bed ts-lost">
                  <Figure name="flower" color="var(--z-used)" turn={28} className="ts-flower" />
                </span>
              )}
            </span>
          )}
          {seeded(v) && <Seed wait={waitOf(v)} />}
          {v === GRASS && !soon && seed % 3 === 0 && <Tuft seed={i} />}
          {soon && <Shoots from={sides(i, (j) => thorny(now.cells[j]))} bare={v === GRASS} />}
          {v === BED && (
            <span className="ts-bed">
              <Figure name="flower" className="ts-flower" />
            </span>
          )}
          {v === STONE && (
            <span key="stone" className="ts-grow z-appear">
              <Stone order={s.best ? order : undefined} />
            </span>
          )}
          {can && <i className="ts-ghost" />}
        </span>
      ),
    };
  };

  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (s.best) {
    if (look === 'best') status = 'Numbers show the order the stones went down.';
    else if (mine >= top) {
      status = 'As good as any garden we found!';
      tone = 'good';
    } else
      status =
        mine >= s.target
          ? `Target reached. A strong defense scored ${top}.`
          : `${plural(s.target - mine, 'point')} short. A strong defense scored ${top}.`;
  } else if (live) {
    if (note) status = note;
    else if (over) {
      status =
        score >= s.target
          ? 'Brambles stopped and target reached!'
          : 'Brambles stopped. Finish, or undo and try again.';
      if (score >= s.target) tone = 'good';
    } else if (preview > 0) status = `A stone here saves ${plural(preview, 'point')}.`;
    else if (!shown.length) status = 'Pave one square. Seeds sprout when their count ends.';
    else if (!now.next.length && !now.cells.some((v, i) => seeded(v) && now.when[i] === 1)) {
      status = 'Held for now. Get ready for the next seed.';
    } else {
      const told = news(before, now);
      if (told) ({ text: status, tone } = told);
      else if (now.next.some((i) => now.cells[i] === BED))
        status = 'The brambles take a flower bed next turn.';
      else status = 'Pave one more square to hold the brambles back.';
    }
  }

  return (
    <Board accent="rose" material="stone" width={480} className="thornstop">
      <Stats>
        <Stat
          label="Points saved"
          value={now.safe}
          tone={now.safe >= s.target ? 'good' : undefined}
        />
        <Stat label="Flowers" value={`${beds}/${BEDS}`} figure="flower" />
        <Stat label="Target" value={s.target} />
      </Stats>
      <Grid
        columns={COLS}
        rows={ROWS}
        label="Garden"
        maxCell={52}
        motion={false}
        className="ts-garden"
        cell={cell}
        onCell={live ? press : undefined}
        onAim={live && !over ? (i) => setAim(i ?? -1) : undefined}
      />
      {s.best && (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your garden' },
            { value: 'best', label: 'Strong defense' },
          ]}
        />
      )}
      <Controls status={status} tone={tone}>
        {live && (
          <>
            <ToolButton
              tool="undo"
              disabled={!shown.length}
              aria-keyshortcuts="U"
              onClick={() => act(UNDO)}
            />
            <ToolButton tool="reset" disabled={!shown.length} onClick={() => act(RESET)} />
            <Button primary disabled={!over} onClick={finish}>
              {over ? `Finish with ${score}` : 'Finish'}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
