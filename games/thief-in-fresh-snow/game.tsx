import { useMemo } from 'react';
import {
  type Beat,
  Board,
  Button,
  type Cell,
  Controls,
  defineGame,
  Grid,
  Seats,
  type SoundCue,
  TableBar,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Egg, EggCount, Field, Fox, Print } from './art';
import { choose } from './bot';
import {
  BOLT,
  lastChance,
  look,
  type News,
  outcome,
  printAt,
  printDir,
  printsOf,
  REACH,
  ROUNDS,
  replan,
  sneak,
  start,
  turnOf,
  ways,
} from './rules';
import { g } from './terrain';
import './style.css';

export const game = defineGame({
  name: 'Thief in Fresh Snow',
  description: 'Two hidden foxes hunt for eggs and track each other by their prints in the snow.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: turnOf,
  moves: {
    sneak(s, path: number[], { seat, random }) {
      sneak(s, seat, path, random);
    },
  },
  view: look,
  end: outcome,
  bot: (v, { strength, random }) => ['sneak', choose(v, strength, random)],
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

const NONE: number[] = [];
const GROUND = ['snow', 'rock', 'stream'];
const HEADING = ['up', 'right', 'down', 'left'];
const STEP_MS = 220;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Mark {
  seat: number;
  dir: number;
  fresh: boolean;
  n: number;
}

export default function View({ state: v, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const me = v.me;
  const foe = 1 - me;
  const flip = table.bottom === 1;
  const screen = (d: number) => (flip ? (d + 2) % 4 : d);
  const news = v.news;
  const chance = !v.over && lastChance(v);

  const told = (e: News) => {
    const say = (plain: string, third: string) => table.say(e.by, plain, third);
    if (e.kind === 'egg') return `${say('took', 'took')} an egg.`;
    if (e.kind === 'steal') return `${say('stole', 'stole')} an egg from ${table.them(1 - e.by)}.`;
    return e.prints
      ? `${say('left', 'left')} ${plural(e.prints, 'print')}.`
      : `${say('left', 'left')} no prints.`;
  };
  const after = (e: News) => {
    const who = e.kind === 'steal' ? 1 - e.by : e.by;
    const them = table.them(who);
    if (e.kind === 'steal')
      return `${them === 'you' ? 'You bolt' : them === 'them' ? 'They bolt' : 'The robbed fox bolts'} ${BOLT} squares away.`;
    if (e.kind === 'egg')
      return them === 'you'
        ? 'Everyone can see you.'
        : them === 'them'
          ? 'Now you can see them.'
          : '';
    return '';
  };

  // Prints appear one step after another.
  const shown = useReveal(news?.prints ?? 0, v.n, STEP_MS);
  const walking = shown < (news?.prints ?? 0);

  const beat = useBeat(
    v,
    (was, now): Beat | null => {
      const e = now.news;
      if (!e || now.n <= was.n || e.kind === 'move') return null;
      const mine = !table.shared && e.by === now.me;
      const robbed = !table.shared && e.kind === 'steal' && e.by !== now.me && now.me >= 0;
      return {
        by: e.by,
        at: e.kind === 'steal' ? 1 - e.by : null,
        text: told(e),
        detail: now.over ? undefined : after(e),
        mark: e.kind === 'egg' ? '+1 egg' : 'Steals',
        hit: e.kind === 'steal' ? 'Robbed' : undefined,
        tone: mine ? 'good' : robbed ? 'bad' : undefined,
        sound: e.kind === 'egg' ? 'collect' : robbed ? 'oops' : 'take',
        hold: !mine,
        long: e.kind === 'steal',
      };
    },
    v.n,
  );
  useSound(v.n, (was, now) => {
    if (!news || now <= was) return null;
    // Your own fox sounds as it hops.
    if (news.by === me && !table.shared) return null;
    if (!news.prints) return news.kind === 'move' ? { sound: 'brush', force: 0.5 } : null;
    return Array.from(
      { length: news.prints },
      (_, k): SoundCue => ({ sound: 'step', delay: (k + 1) * STEP_MS, pitch: k }),
    );
  });

  const active = table.active && me >= 0 && !v.over && !beat.busy && !walking;
  const from = me >= 0 ? v.at[me] : -1;
  const [draft, setDraft] = useDraft(NONE, v.n);
  const plan = active ? draft : NONE;
  const to = plan.length ? plan[plan.length - 1] : -1;
  const reach = useMemo(
    () => (from >= 0 ? ways(v.ground, from) : new Map<number, number[]>()),
    [v.ground, from],
  );
  const ahead = plan.length ? printsOf(v.ground, from, plan) : NONE;
  const go = (path: number[]) => {
    if (active) send(() => move('sneak', path));
  };
  const press = (i: number) => {
    if (!active) return;
    if (i === to) go(plan);
    else setDraft(replan(from, plan, i, reach));
  };
  useKeys(
    plan.length
      ? (k) => {
          if (k === 'Escape') setDraft(NONE);
          else if (k === 'Backspace') setDraft(plan.slice(0, -1));
          else if (k === 'Enter') go(plan);
          else return;
          return true;
        }
      : undefined,
  );
  useKeepFocus(active && `${v.n}:${plan.length > 0}`);

  // The newest print on each square, with the rival's on top of your own.
  const marks = new Map<number, Mark>();
  const order = me >= 0 ? [me, foe] : [turnOf(v), 1 - turnOf(v)];
  for (const seat of order)
    for (const t of v.trails[seat]) {
      const fresh = v.n - t.n <= 2;
      const list = t.n === v.n - 1 ? t.prints.slice(0, shown) : t.prints;
      for (const p of list) marks.set(printAt(p), { seat, dir: printDir(p), fresh, n: t.n });
    }

  const spotted = news && news.at >= 0 && !walking && v.at[news.by] < 0 ? news.by : -1;
  const spot = spotted >= 0 ? news!.at : -1;
  const corner = flip ? g.size - 1 : 0;
  const moodOf = (seat: number) => {
    if (result)
      return !result.winners.length ? 'calm' : result.winners.includes(seat) ? 'happy' : 'sad';
    if (!news || walking || news.kind === 'move') return 'calm';
    if (news.by === seat) return 'happy';
    return news.kind === 'steal' ? 'sad' : 'calm';
  };

  const cell = (i: number): Cell => {
    const kind = v.ground[i];
    const egg = v.eggs.includes(i);
    const here = [0, 1].filter((s) => v.at[s] === i);
    const ghost = i === spot ? spotted : -1;
    const end = i === to;
    const planned = ahead.find((p) => printAt(p) === i);
    const mark = marks.get(i);
    const full = here.length > 0 || ghost >= 0 || end;
    const words = [g.name(i), GROUND[kind]];
    if (egg) words.push('egg');
    for (const s of here) words.push(`${table.whose(s)} fox`);
    if (ghost >= 0) words.push(`${table.whose(ghost)} fox seen here`);
    if (mark)
      words.push(
        `${table.whose(mark.seat)} ${mark.fresh ? 'fresh' : 'fading'} print heading ${HEADING[screen(mark.dir)]}`,
      );
    if (end) words.push('destination');
    else if (plan.includes(i)) words.push('on your route');
    const open = active && (reach.has(i) || (i === from && plan.length > 0));
    return {
      label: words.join(', '),
      piece: here.length ? `fox${here[here.length - 1]}` : egg ? 'egg' : false,
      count: here.length ? 1 : undefined,
      won: here.length === 1 && !!result?.winners.includes(here[0]),
      selected: end || undefined,
      disabled: !open,
      mark:
        !open || end || i === from || plan.includes(i)
          ? undefined
          : egg || ghost >= 0
            ? 'ring'
            : plan.length || mark
              ? undefined
              : 'dot',
      className: here.length > 1 ? 'tf-cell tf-pair' : end ? 'tf-cell tf-end' : 'tf-cell',
      content: (
        <>
          {i === corner && <Field ground={v.ground} stream={v.stream} flip={flip} />}
          {!full && planned !== undefined && (
            <Print seat={me} dir={screen(printDir(planned))} kind="plan" />
          )}
          {!full && planned === undefined && mark && (
            <Print
              key={`${mark.seat}:${mark.n}`}
              seat={mark.seat}
              dir={screen(mark.dir)}
              kind={!mark.fresh ? 'old' : mark.seat === me ? 'own' : 'fresh'}
            />
          )}
          {end && <Fox seat={me} ghost />}
          {egg && <Egg />}
          {ghost >= 0 && !here.length && <Fox seat={ghost} mood={moodOf(ghost)} />}
          {here.map((s) => (
            <Fox key={s} seat={s} mood={moodOf(s)} />
          ))}
        </>
      ),
    };
  };

  const left = ROUNDS * 2 - v.n;
  let hint: string;
  if (v.over) hint = 'Both foxes come out of hiding.';
  else if (result) hint = 'The match ended early.';
  else if (me < 0) hint = news ? `${told(news)} ${after(news)}`.trim() : 'Both foxes are hidden.';
  else if (!active) {
    const mine = news && news.by === me && news.kind !== 'move' ? `${told(news)} ` : '';
    hint = turnOf(v) === me ? (news ? told(news) : 'Get ready…') : `${mine}${table.waiting}`;
  } else if (plan.length) {
    const prints = ahead.length ? `Leaves ${plural(ahead.length, 'print')}.` : 'Leaves no prints.';
    if (v.eggs.includes(to)) hint = 'Takes the egg and shows where you are.';
    else if (to >= 0 && to === spot) hint = 'Steals an egg.';
    else if (chance) hint = 'Pounce here to steal an egg.';
    else hint = prints;
  } else if (chance) hint = `One turn left. Pounce on ${table.them(foe)} to steal an egg and win.`;
  else if (!news) hint = `Grab the most eggs. Move up to ${REACH} squares.`;
  else {
    const next =
      news.kind === 'egg'
        ? reach.has(news.at)
          ? 'Pounce on them to steal it!'
          : after(news)
        : news.kind === 'steal'
          ? after(news)
          : left <= 2
            ? 'This is your last turn.'
            : v.n < 4
              ? 'Rock and water hide your steps.'
              : '';
    hint = `${told(news)} ${next}`.trim();
  }

  const round = Math.min(ROUNDS, Math.floor(v.n / 2) + 1);
  const act = !plan.length
    ? 'Move'
    : v.eggs.includes(to)
      ? 'Take egg'
      : to >= 0 && to === spot
        ? 'Steal egg'
        : chance
          ? 'Pounce'
          : 'Move';

  return (
    <Board accent="sea" width={480} material="soft" className="thief-snow">
      <Seats beat={beat} scores={v.held.map((n, s) => <EggCount key={s} n={n} />)} />
      <TableBar>
        <span>{v.over ? 'Game over' : chance ? 'Last chance' : `Turn ${round} of ${ROUNDS}`}</span>
        <span>{v.eggs.length ? `${plural(v.eggs.length, 'egg')} left` : 'No eggs left'}</span>
      </TableBar>
      <Grid
        columns={g.cols}
        rows={g.rows}
        label="Snowy field"
        flip={flip}
        cell={cell}
        trail={
          plan.length
            ? [{ cells: [from, ...plan], width: 0.08, color: 'var(--z-muted)', dashed: true }]
            : undefined
        }
        paths={news?.by === me && v.walked.length > 1 ? [v.walked] : []}
        onCell={v.over || me < 0 ? undefined : press}
      />
      <Controls status={hint} beat={beat} height={me >= 0 ? 104 : undefined}>
        {me >= 0 && !v.over && (
          <>
            <Button primary disabled={!plan.length} onClick={() => go(plan)}>
              {act}
            </Button>
            {plan.length ? (
              <Button onClick={() => setDraft(NONE)}>Cancel</Button>
            ) : (
              <Button disabled={!active} onClick={() => go(NONE)}>
                {chance ? 'Give up' : 'Stay put'}
              </Button>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
