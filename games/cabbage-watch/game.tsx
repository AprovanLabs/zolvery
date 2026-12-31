import { useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  type Trail,
  useKeys,
  useReplay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Cabbage, Gardener, Goat } from './art';
import {
  type Charge,
  charge,
  eaten,
  finished,
  type Garden,
  g,
  help,
  NEXT,
  nudgeable,
  nudged,
  problem,
  reach,
  route,
  SIZE,
  type Step,
  solver,
  stand,
  toward,
  WALK,
  WAYS,
  went,
} from './garden';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles cabbage-watch` generates these.
const puzzles = puzzleBank(bank);
const { read, solve } = solver(bank);

export const game = defineGame(
  stepPuzzle<Garden, Step>({
    name: 'Cabbage Watch',
    description: 'Goats are loose in the garden. Block their charge or nudge them off course.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read,
    distinct: 400,
    solve,
    problem,
    done: finished,
    help,
  }),
);

const cabbages = (n: number) => `${n} ${n === 1 ? 'cabbage' : 'cabbages'}`;
const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;

/** The gardener in hand. `walk` shows where they can go. */
interface Held {
  who: number;
  walk: boolean;
  key: string;
}

/** What the gardener in hand may do, measured from before their latest walk. */
function hand(p: Garden, steps: readonly Step[], who: number) {
  const now = stand(p, steps);
  const again = now.open === who;
  const before = again ? steps.slice(0, -1) : steps.slice();
  const base = again ? stand(p, before) : now;
  const back = reach(p, base, who);
  return { who, again, before, base, back, at: now.gardeners[who], nudges: nudgeable(p, now, who) };
}
type Hand = ReturnType<typeof hand>;

/** The steps after the gardener in hand acts on square `i`, or null. */
function act(h: Hand, steps: readonly Step[], i: number, walk: boolean): Step[] | null {
  const goat = h.base.goats.indexOf(i);
  if (goat >= 0) return h.nudges.includes(goat) ? [...steps, [h.who, h.at, goat]] : null;
  if (!walk || i === h.at || !h.back.has(i)) return null;
  return i === h.base.gardeners[h.who] ? h.before : [...h.before, [h.who, i, -1]];
}

/** Sideways shifts that keep paths along the same line apart. */
function lanes(run: readonly Charge[], faces: readonly number[]): number[] {
  const lines = run.map((c) => g.line(c.from, c.to)!);
  return run.map((c, k) => {
    const shared = run.some(
      (o, j) =>
        j !== k &&
        o.from !== o.to &&
        c.from !== c.to &&
        faces[j] % 2 === faces[k] % 2 &&
        lines[j].filter((x) => lines[k].includes(x)).length > 1,
    );
    if (!shared) return 0;
    const side = k % 2 ? 0.13 : -0.13;
    return faces[k] < 2 ? side : -side;
  });
}

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { steps, faces } = s;
  const key = JSON.stringify(steps);
  const now = stand(s, steps);
  const run = charge(s, now);
  const charged = went(steps);
  const won = charged && !eaten(run);

  // The charge plays out one goat at a time whenever it happens in view.
  const [runs, setRuns] = useState({ count: 0, on: charged });
  const count = runs.count + (charged && !runs.on ? 1 : 0);
  if (runs.on !== charged) setRuns({ count, on: charged });
  const show = useReplay<{ seat: number; k: number }, { time: number }>(
    {
      count: count * run.length,
      recent: count ? run.map((c) => ({ seat: 0, k: c.goat })) : [],
    },
    ({ k }) => ({ time: run[k].from === run[k].to ? 0.25 : 0.42 }),
    { lead: 0, rest: 0.08 },
  );
  const busy = charged && show.busy;
  const shown = !charged ? 0 : busy ? show.play!.k + 1 : run.length;

  const [held, hold] = useState<Held | null>(null);
  const [aim, setAim] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ who: number; to: number; walk: boolean } | null>(null);
  const paths = useRef<{ key: string; list: number[][] }>({ key, list: [] });
  const planning = live && !charged;

  const mine = planning && held?.key === key ? held : null;
  const who = planning && drag ? drag.who : (mine?.who ?? -1);
  const walking = drag ? drag.walk : !!mine?.walk;
  const h = who >= 0 ? hand(s, steps, who) : null;

  const target = drag ? drag.to : aim;
  const tried = h && target !== null ? act(h, steps, target, walking) : null;
  const ahead = tried ? stand(s, tried) : now;
  const forecast = tried ? charge(s, ahead) : run;
  const lost = eaten(forecast);

  const canHold = (w: number) => w >= 0 && (!now.acted[w] || now.open === w);

  const helpers = (goat: number) =>
    now.gardeners.flatMap((_, j) => (canHold(j) && nudgeable(s, now, j).includes(goat) ? [j] : []));

  const commit = (hd: Hand, next: Step[], i: number) => {
    const goat = hd.base.goats.indexOf(i);
    const list: number[][] = [];
    if (goat >= 0) list.push([i, nudged(s, now, hd.at, goat)]);
    else {
      const way = route(hd.back, i);
      list.push(hd.again ? [hd.at, i] : way);
    }
    const k2 = JSON.stringify(next);
    paths.current = { key: k2, list };
    play.set(next);
    const after = stand(s, next);
    if (goat < 0 && after.open === hd.who && nudgeable(s, after, hd.who).length) {
      hold({ who: hd.who, walk: false, key: k2 });
    } else if (goat < 0 && !after.acted[hd.who]) hold({ who: hd.who, walk: true, key: k2 });
    else hold(null);
  };

  const go = () => {
    if (!planning || went(play.now())) return;
    hold(null);
    play.add('go');
  };
  const back = () => {
    if (busy) show.skip();
    if (went(play.now())) play.undo();
  };

  const press = (i: number) => {
    if (charged) {
      if (busy) show.skip();
      else if (!won) back();
      return;
    }
    play.say(null);
    const next = h && act(h, steps, i, walking);
    if (h && next) return commit(h, next, i);
    const w = now.gardeners.indexOf(i);
    if (w >= 0) {
      if (w === who && walking) return hold(null);
      if (canHold(w)) return hold({ who: w, walk: true, key });
      hold(null);
      return play.say('That gardener has moved. Undo to change it.');
    }
    const goat = now.goats.indexOf(i);
    if (goat >= 0) {
      if (h && toward(h.at, i) >= 0) return play.say("There's no room to nudge that goat.");
      // A goat beside a free gardener picks that gardener up.
      const near = h ? [] : helpers(goat);
      if (near.length) return hold({ who: near[0], walk: true, key });
      return play.say(
        h
          ? 'Walk beside that goat to nudge it.'
          : 'Pick a gardener, then walk beside a goat to nudge it.',
      );
    }
    if (h && walking) {
      return play.say(
        s.cabbages.includes(i)
          ? 'Gardeners keep off the cabbages.'
          : `A gardener walks up to ${WALK} squares.`,
      );
    }
    hold(null);
  };

  const onDrag = (from: number, to: number, done: boolean) => {
    if (!planning) return;
    const w = now.gardeners.indexOf(from);
    if (w < 0) {
      // Dragging a goat away from the gardener beside it nudges it.
      const goat = now.goats.indexOf(from);
      if (goat < 0) return;
      const onward = (x: Hand) => {
        const next = NEXT[toward(x.at, from)];
        for (let j = next[from]; j >= 0; j = next[j]) if (j === to) return true;
        return false;
      };
      const hd = (h ? [h] : helpers(goat).map((j) => hand(s, steps, j))).find(
        (x) => x.nudges.includes(goat) && onward(x),
      );
      if (!done) return setDrag(hd ? { who: hd.who, to: from, walk: false } : null);
      setDrag(null);
      setAim(null);
      if (hd) commit(hd, act(hd, steps, from, false)!, from);
      return;
    }
    if (!canHold(w)) {
      if (done) play.say('That gardener has moved. Undo to change it.');
      return;
    }
    if (!done) {
      play.say(null);
      setDrag({ who: w, to, walk: true });
      return;
    }
    setDrag(null);
    setAim(null);
    const hd = hand(s, steps, w);
    const next = act(hd, steps, to, true);
    if (next) commit(hd, next, to);
    else hold({ who: w, walk: true, key });
  };

  useKeys(
    live
      ? (k, e) => {
          if (k === 'Escape') {
            if (charged) back();
            else if (mine) hold(null);
            else return;
            return true;
          }
          if ((k === 'g' || k === 'G') && !e.repeat && planning) {
            go();
            return true;
          }
        }
      : undefined,
  );

  // Where each goat is drawn now.
  const goats = run.map((c, k) => (k < shown ? c.to : c.from));
  const pending = forecast.filter((c) => c.goat >= shown);
  const shift = lanes(forecast, faces);
  const trail: Trail[] = [];
  if (charged) {
    for (const c of run.slice(0, shown)) {
      trail.push({ cells: [c.from, c.to], width: 0.3, color: 'var(--cb-track)' });
    }
  }
  for (const c of pending) {
    if (c.from === c.to) continue;
    const danger = c.ate >= 0;
    trail.push({
      cells: [c.from, c.to],
      width: danger ? 0.1 : 0.07,
      color: danger ? 'var(--z-red)' : 'var(--cb-calm)',
      dashed: !danger,
      arrow: danger,
      inset: danger ? 0.3 : 0,
      offset: shift[c.goat],
    });
  }

  const moved = tried ? (ahead.gardeners[who] !== now.gardeners[who] ? who : -1) : -1;
  const pushed = tried ? ahead.goats.findIndex((c, k) => c !== now.goats[k]) : -1;

  const cell = (i: number): Cell => {
    const at = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const stops = pending.find((c) => c.to === i && c.from !== i);
    const w = now.gardeners.indexOf(i);
    const goat = goats.indexOf(i);
    const ghost =
      moved >= 0 && ahead.gardeners[moved] === i ? (
        <span className="cb-ghost">
          <Gardener />
        </span>
      ) : pushed >= 0 && ahead.goats[pushed] === i ? (
        <span className="cb-ghost">
          <Goat n={pushed + 1} face={faces[pushed]} />
        </span>
      ) : null;

    if (w >= 0) {
      const spent = planning && now.acted[w] && who !== w;
      const blocks = pending.filter((c) => c.wall === i).map((c) => c.goat + 1);
      return {
        label: `${at}, gardener, ${now.acted[w] ? 'moved' : 'ready'}${blocks.length ? `, stops goat ${blocks.join(' and ')}` : ''}`,
        content: (
          <span
            className="cb-piece"
            data-spent={spent || undefined}
            data-away={moved === w || undefined}
          >
            <Gardener />
          </span>
        ),
        piece: `g${w}`,
        selected: who === w || undefined,
        won: won && !busy,
      };
    }
    if (goat >= 0) {
      const c = forecast[goat];
      const can = !!h?.nudges.includes(goat);
      const fate =
        goat < shown
          ? c.ate >= 0
            ? ', ate a cabbage'
            : ', stopped'
          : c.ate >= 0
            ? `, will eat the cabbage at ${where(c.ate)}`
            : c.from === c.to
              ? ', stays put'
              : `, will stop at ${where(c.to)}`;
      return {
        label: `${at}, goat ${goat + 1} facing ${WAYS[faces[goat]]}${fate}${can ? ', can nudge' : ''}`,
        content: (
          <span className="cb-piece" data-away={pushed === goat || undefined}>
            <Goat n={goat + 1} face={faces[goat]} />
          </span>
        ),
        piece: `o${goat}`,
        className: can ? 'cb-can' : undefined,
        tone: goat < shown && c.ate >= 0 ? 'bad' : undefined,
      };
    }
    if (s.cabbages.includes(i)) {
      const threat = stops && stops.ate === i ? stops.goat + 1 : 0;
      return {
        label: `${at}, cabbage, ${threat ? `in danger from goat ${threat}` : 'safe'}`,
        content: (
          <span className="cb-piece cb-patch" data-danger={threat ? true : undefined}>
            <Cabbage />
            {threat > 0 && <b className="cb-tag">{threat}</b>}
          </span>
        ),
        piece: false,
        tone: threat ? 'bad' : undefined,
        won: won && !busy,
      };
    }
    const open = !!h && walking && h.back.has(i);
    const into = h ? h.nudges.find((k) => nudged(s, now, h.at, k) === i) : undefined;
    const stop = stops ? `, goat ${stops.goat + 1} stops here` : '';
    return {
      label: `${at}, grass${stop}${open ? ', can walk here' : ''}`,
      content:
        ghost ??
        (stops || into !== undefined ? (
          <>
            {stops && (
              <span className="cb-stop" aria-hidden="true">
                {stops.goat + 1}
              </span>
            )}
            {into !== undefined && (
              <i className="cb-push" data-nudge={toward(now.goats[into], i)} />
            )}
          </>
        ) : null),
      piece: false,
      mark: open && !ghost && !stops && into === undefined ? 'dot' : undefined,
      className: open ? 'cb-open' : undefined,
    };
  };

  const left = now.acted.filter((a) => !a).length;
  const real = eaten(run);
  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (charged) {
    if (busy) status = `Goat ${shown} charges…`;
    else {
      status = `The goats ate ${cabbages(real)}. Go back and try again.`;
      tone = 'bad';
    }
  } else if (tried) {
    status = lost ? `From here, ${cabbages(lost)} would be eaten.` : 'This saves every cabbage.';
    if (!lost) tone = 'good';
  } else if (h && !walking && !real) {
    status = 'Every cabbage is safe. Press Go.';
    tone = 'good';
  } else if (h) {
    if (!walking) status = 'Tap the goat to nudge it, or carry on.';
    else if (h.nudges.length) status = 'Pick a square, or tap the goat beside you to nudge it.';
    else status = `Walk up to ${WALK} squares. Stand in a path or beside a goat.`;
  } else if (!real) {
    status = 'Every cabbage is safe. Press Go.';
    tone = 'good';
  } else if (!left) {
    status = `${cabbages(real)} still in danger. Undo a move.`;
    tone = 'bad';
  } else if (!steps.length)
    status = 'Goats charge in number order. Move gardeners to save the cabbages.';
  else status = `${cabbages(real)} still in danger. Pick another gardener.`;

  const bar = tone ? { ...play, news: status, tone } : play;
  const current = busy && shown ? run[shown - 1] : null;
  const moving = current
    ? current.from === current.to
      ? []
      : [[current.from, current.to]]
    : paths.current.key === key
      ? paths.current.list
      : [];

  return (
    <Board width={440} accent="leaf" className="cabbage">
      <SheetHeader
        sheet={play}
        label="Safe"
        value={s.cabbages.length - lost}
        max={s.cabbages.length}
      />
      <Grid
        columns={SIZE}
        label="Garden"
        maxCell={72}
        cell={cell}
        trail={trail}
        paths={moving}
        {...(live ? { onCell: press, onDrag, onAim: setAim } : {})}
      />
      <SheetControls sheet={bar} status={status}>
        {charged ? (
          <Button primary onClick={back}>
            Go back
          </Button>
        ) : (
          <Button primary onClick={go} aria-keyshortcuts="G">
            Go
          </Button>
        )}
      </SheetControls>
    </Board>
  );
}
