import { useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  Choice,
  defineGame,
  Grid,
  type Places,
  playSound,
  puzzleBank,
  SheetControls,
  Stat,
  Stats,
  stepPuzzle,
  type Trail,
  useDraft,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { ANIMALS, Animal, Home, Land } from './art';
import { Field, gridOf, hint, type Meadow, solver, walk } from './meadow';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles tramplewise` grows these meadows and tries every order in each.
export const meadows = puzzleBank(bank);
const { read, solve } = solver(bank);

const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export const game = defineGame(
  stepPuzzle<Meadow, number>({
    name: 'Tramplewise',
    description:
      'Choose who walks home first. Later animals follow the paths earlier ones wore in the grass.',
    make: (level, random, day) => meadows.pick(level, random, day),
    read,
    solve,
    distinct: meadows.count('medium'),
    problem(s, a) {
      if (!Number.isInteger(a) || a < 0 || a >= s.starts.length) return 'Choose an animal';
      return s.steps.includes(a) ? 'That one is already home' : '';
    },
    done: (s) => s.steps.length === s.starts.length,
    help: (s) => hint(s, s.steps, s.solution),
    ranked: { title: 'Most grass left', score: (s) => walk(s, s.steps).left, reveal: true },
    label(s) {
      const { left } = walk(s, s.steps);
      const what = `Left ${squares(left)} of grass`;
      return left >= s.best && !s.hints ? `${what}, the most possible` : what;
    },
  }),
);

const boards = new Map<number, Places>();
function placesOf(rows: number, cols: number): Places {
  const key = rows * 100 + cols;
  let p = boards.get(key);
  if (!p) {
    const g = gridOf({ rows, cols });
    p = {
      width: cols,
      height: rows,
      at: g.cells.map((i) => [g.col(i) + 0.5, g.row(i) + 0.5] as const),
    };
    boards.set(key, p);
  }
  return p;
}

const WORN = '#f1dcb4';

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { rows, cols, land, starts, homes, best } = s;
  const g = gridOf(s);
  const id = `${land}|${starts}|${homes}`;
  const held = useRef<{ id: string; field: Field } | null>(null);
  if (held.current?.id !== id) held.current = { id, field: new Field(s) };
  const { field } = held.current;

  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const mine = useMemo(() => walk(field.m, s.steps, field), [field, s.steps]);
  const perfect = mine.left >= best && s.steps.length === starts.length;
  const order = !live && s.answer && look === 'best' ? s.answer : s.steps;
  const shown = useMemo(
    () => (order === s.steps ? mine : walk(field.m, order, field)),
    [field, order, mine, s.steps],
  );
  const key = order.join();
  const all = order.length === starts.length;

  const [chosen, choose] = useDraft(-1, key);
  const [hover, setHover] = useState(-1);
  const picked = live && !order.includes(chosen) ? chosen : -1;
  const aimed = picked >= 0 ? picked : live && !order.includes(hover) ? hover : -1;
  const way = aimed >= 0 ? field.way(shown.worn, aimed) : null;
  const ahead = new Set(way?.filter((i) => !shown.worn.cells[i]));

  // Only a step forward is walked out. Going back puts animals straight in place.
  const seen = useRef({ key, order, look, from: -1 });
  if (seen.current.key !== key || seen.current.look !== look) {
    const was = seen.current;
    const forward =
      was.look === look &&
      order.length > was.order.length &&
      was.order.every((a, k) => order[k] === a);
    seen.current = { key, order, look, from: forward ? was.order.length : -1 };
  }
  const { from } = seen.current;

  const owner = (i: number) => {
    const a = starts.indexOf(i);
    return a >= 0 ? a : homes.indexOf(i);
  };
  const waiting = (i: number) => {
    const a = owner(i);
    return a >= 0 && !order.includes(a) ? a : -1;
  };

  const send = (a: number) => {
    if (play.now().includes(a)) return;
    for (let k = 0; k < 3; k++) playSound('step', { force: 0.6, delay: k * 130, pitch: k });
    choose(-1);
    setHover(-1);
    play.add(a);
  };
  const press = (i: number) => {
    const a = waiting(i);
    if (a < 0) return choose(-1);
    if (a === picked) send(a);
    else choose(a);
  };

  const trail: Trail[] = shown.ways.map((cells) => ({ cells, width: 0.62, color: WORN }));
  if (live && shown.ways.length && !way)
    trail.push({
      cells: shown.ways[shown.ways.length - 1],
      width: 0.09,
      color: '#c49a5e',
      dashed: true,
    });
  if (way) {
    trail.push({ cells: way, width: 0.3, color: 'var(--z-ink)', inset: 0.3 });
    trail.push({ cells: way, width: 0.18, color: ANIMALS[aimed].color, inset: 0.3 });
  }

  const cell = (i: number): Cell => {
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const a = owner(i);
    if (a < 0) {
      const what =
        land[i] === '~'
          ? 'pond'
          : land[i] === '#'
            ? 'rock'
            : shown.worn.cells[i]
              ? 'path'
              : ahead.has(i)
                ? 'grass on the way'
                : 'grass';
      return { label: `${where}, ${what}`, piece: false, disabled: picked < 0 };
    }
    const name = ANIMALS[a].name;
    const turn = order.indexOf(a);
    const home = homes[a] === i;
    if (!home && turn >= 0)
      return {
        label: `${where}, where the ${name.toLowerCase()} set off`,
        piece: false,
        disabled: picked < 0,
      };
    return {
      label:
        turn >= 0
          ? `${name}, home ${turn + 1} of ${starts.length}`
          : home
            ? `${name}'s home`
            : `${name}, waiting`,
      className: `tw-cell${a === aimed ? ' tw-aimed' : ''}`,
      selected: turn < 0 ? a === picked : undefined,
      disabled: turn >= 0,
      piece: home && turn < 0 ? false : name,
      won: !!result && perfect,
      content: (
        <>
          {home && <Home who={a} full={turn >= 0} />}
          {home && turn < 0 ? (
            <span className="tw-sign">
              <Animal who={a} pale />
            </span>
          ) : (
            <span className="tw-walker" data-piece={name} data-home={home || undefined}>
              <Animal who={a} home={home} />
              {turn >= 0 && !live && <b className="tw-turn">{turn + 1}</b>}
            </span>
          )}
        </>
      ),
    };
  };

  let status = '';
  if (all) status = `${best - mine.left} short of the best. Finish, or undo and try again.`;
  else if (picked >= 0)
    status = ahead.size
      ? `Flattens ${squares(ahead.size)}. Tap again to send.`
      : 'Flattens no grass. Tap again to send.';
  else if (!order.length) status = 'Tap an animal to see its way home.';
  else status = 'Who goes next? Later animals follow worn paths.';

  return (
    <Board accent="leaf" width={480} className="trample">
      <Stats className="tw-stats">
        <Stat label="Grass left" value={shown.left} tone="accent" />
        <Stat label="Best" value={best} />
        <Stat label="Home" value={`${order.length}/${starts.length}`} />
      </Stats>
      <Grid
        label="Meadow"
        className="tw-meadow"
        places={placesOf(rows, cols)}
        ground={<Land m={field.m} worn={shown.worn.cells} ahead={ahead} />}
        maxCell={56}
        cell={cell}
        trail={trail}
        motion={from >= 0 ? 'glide' : 'place'}
        paths={from >= 0 ? shown.ways.slice(from) : undefined}
        onCell={live ? press : undefined}
        onAim={live ? (i) => setHover(i === null ? -1 : waiting(i)) : undefined}
        onKey={
          live
            ? (k) => {
                if (k !== 'Escape' || picked < 0) return false;
                choose(-1);
                return true;
              }
            : undefined
        }
      />
      <SheetControls sheet={play} status={status}>
        {all && (
          <Button primary onClick={play.finish}>
            Finish
          </Button>
        )}
        {picked >= 0 && (
          <Button primary onClick={() => send(picked)}>
            Send home
          </Button>
        )}
      </SheetControls>
      {!live && result && s.answer && !perfect && (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your order' },
            { value: 'best', label: 'Best order' },
          ]}
        />
      )}
    </Board>
  );
}
