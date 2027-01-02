import { type CSSProperties, useRef, useState } from 'react';
import {
  Board,
  Controls,
  DIFFICULTY,
  defineGame,
  FASTEST_SOLVE,
  Figure,
  HintButton,
  puzzleBank,
  refuse,
  type Strength,
  solved,
  ToolButton,
  useDragDrop,
  useEdits,
  useKeys,
  type ViewProps,
} from 'zolvery';
import { Critter, SNACK_NAMES, Treat } from './art';
import bank from './puzzles.txt';
import {
  complete,
  heightOf,
  holds,
  nameOf,
  type Puzzle,
  reaches,
  read,
  strained,
  tall,
} from './towers';
import './style.css';

// `pnpm puzzles hoist-me-up` makes these puzzles.
export const puzzles = puzzleBank(bank);

interface State extends Puzzle {
  answer: number[][];
  towers: number[][];
  hints: number;
  treat: number;
}
type Seen = Omit<State, 'answer'>;

/** [animal, tower] puts an animal on top of a tower; tower -1 takes it down; [-1, -1] clears. */
type Edit = [number, number];

function edit(p: Puzzle, towers: number[][], e: Edit): number[][] | string {
  if (!Array.isArray(e) || e.length !== 2) return 'Pick an animal';
  const [a, t] = e;
  if (a === -1 && t === -1) return towers.map(() => []);
  if (!p.cast.includes(a)) return 'Pick an animal';
  if (!Number.isInteger(t) || t < -1 || t >= towers.length) return 'Pick a tower';
  const next = towers.map((x) => x.filter((y) => y !== a));
  if (t >= 0) next[t].push(a);
  return next;
}
const apply = (s: Seen, e: Edit): Seen => {
  const next = edit(s, s.towers, e);
  return typeof next === 'string' ? s : { ...s, towers: next };
};

export const game = defineGame({
  name: 'Hoist Me Up',
  description: "Stack animals on each other's shoulders until every tower just reaches its snack.",
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 400 },
  setup({ settings, random, daily, day }): State {
    const p = read(
      puzzles.pick(daily ? 'medium' : (settings.level as Strength), random, daily ? day : null),
    );
    const order = random.shuffle(p.snacks.map((_, i) => i));
    return {
      cast: p.cast,
      snacks: order.map((i) => p.snacks[i]),
      answer: order.map((i) => p.answer[i]),
      towers: p.snacks.map(() => []),
      hints: 0,
      treat: random.int(0, 2),
    };
  },
  moves: {
    stack(s, edits: Edit[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > 30) refuse('Pick an animal');
      for (const e of edits) {
        const next = edit(s, s.towers, e);
        if (typeof next === 'string') refuse(next);
        s.towers = next;
      }
    },
    hint(s) {
      // Keep any finished tower that fits the answer; build the next one.
      const same = (i: number) =>
        reaches(s.snacks[i], s.towers[i]) &&
        s.towers[i].length === s.answer[i].length &&
        s.towers[i].every((a) => s.answer[i].includes(a));
      const i = s.snacks.findIndex((_, k) => !same(k));
      const want = s.answer[i];
      s.towers = s.towers.map((t, k) =>
        k === i ? want.slice() : t.filter((a) => !want.includes(a)),
      );
      s.hints++;
    },
  },
  view: ({ answer: _, ...s }): Seen => s,
  end: (s) => (complete(s, s.towers) ? solved(s.hints, 'Every snack reached') : null),
  bot: () => ['hint'],
  boards: { today: FASTEST_SOLVE },
});

const SIDES: Record<number, string[]> = {
  1: ['Only'],
  2: ['Left', 'Right'],
  3: ['Left', 'Middle', 'Right'],
};
const holdsText = (a: number) => (holds(a) ? `holds ${holds(a)}` : 'holds nobody');
const describe = (a: number) => `${nameOf(a)}, ${tall(a)} tall, ${holdsText(a)}`;

const Pips = ({ a, load = 0 }: { a: number; load?: number }) => (
  <span className="h-pips">
    {holds(a) ? (
      Array.from({ length: holds(a) }, (_, i) => <i key={i} data-on={i < load || undefined} />)
    ) : (
      <em>top only</em>
    )}
  </span>
);

export default function View({ move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const edits = useEdits<Seen, Edit>(apply, (list) => move('stack', list), 30);
  const s = edits.state;
  const [chosen, setChosen] = useState(0);
  const [past, setPast] = useState<number[][][]>([]);
  const root = useRef<HTMLDivElement>(null);

  const done = s.snacks.map((x, i) => reaches(x, s.towers[i]));
  const active = done[chosen] && live ? Math.max(0, done.indexOf(false)) : chosen;
  const used = s.towers.flat();
  const free = s.cast.filter((a) => !used.includes(a));
  const top = Math.max(...s.snacks.map((x) => x.height), ...s.towers.map(heightOf));

  const put = (a: number, t: number) => {
    if (!live) return;
    const next = edit(s, s.towers, [a, t]);
    if (typeof next === 'string') return;
    setPast([...past.slice(-40), s.towers]);
    edits.add([a, t]);
    if (t >= 0) setChosen(t);
    else setChosen(s.towers.findIndex((x) => x.includes(a)));
  };
  const restore = (to: number[][]) => {
    const list: Edit[] = [[-1, -1]];
    to.forEach((t, i) => {
      for (const a of t) list.push([a, i]);
    });
    edits.add(...list);
  };
  const undo = () => {
    if (!live || !past.length) return;
    restore(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const drag = useDragDrop(root, live ? (a, t) => put(Number(a), Number(t)) : undefined);
  useKeys(
    live
      ? (k) => {
          if (k === 'Backspace' || k === 'u' || k === 'z') undo();
          else if (/^[1-3]$/.test(k) && Number(k) <= s.snacks.length) setChosen(Number(k) - 1);
          else return;
          return true;
        }
      : undefined,
  );

  const snackName = (i: number) => SNACK_NAMES[(s.treat + i) % 3];
  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (result && done.every(Boolean)) {
    status = 'Snacks all round!';
    tone = 'good';
  } else if (live) {
    const weak = s.towers.map(strained).find((a) => a >= 0);
    const high = s.towers.findIndex((t, i) => heightOf(t) > s.snacks[i].height);
    const wrong = s.towers.findIndex(
      (t, i) => t.length && heightOf(t) === s.snacks[i].height && !done[i] && strained(t) < 0,
    );
    const t = s.towers[active];
    const sn = s.snacks[active];
    if (weak !== undefined) {
      status = holds(weak)
        ? `${nameOf(weak)} can only hold ${holds(weak)}.`
        : `Nobody can stand on ${nameOf(weak)}.`;
      tone = 'bad';
    } else if (high >= 0) {
      status = 'That tower is too tall. Tap an animal to take it down.';
      tone = 'bad';
    } else if (wrong >= 0) {
      status = `${nameOf(s.snacks[wrong].owner)} has to be on top of that tower.`;
      tone = 'bad';
    } else if (!used.length) status = 'Tap an animal to start a tower. Each dot holds one friend.';
    else if (!free.length) status = 'Everyone is stacked. Tap an animal to move it.';
    else
      status =
        sn.owner >= 0
          ? `${sn.height - heightOf(t)} more, with ${nameOf(sn.owner)} on top.`
          : `${sn.height - heightOf(t)} more to reach the ${snackName(active)}.`;
  }

  return (
    <Board accent="sand" width={480} className="hoist">
      <div
        className="h-all"
        ref={root}
        style={{ '--top': top, '--n': s.snacks.length } as CSSProperties}
      >
        <div className="h-stage">
          {s.snacks.map((sn, i) => {
            const t = s.towers[i];
            const h = heightOf(t);
            const weak = strained(t);
            const label = `${sn.owner >= 0 ? `Snack for ${nameOf(sn.owner)}` : snackName(i)} at height ${sn.height}. Tower is ${h} tall${done[i] ? ', reached' : ''}`;
            const side = SIDES[s.snacks.length]?.[i];
            return (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
              <div
                key={i}
                className="h-col"
                data-drop={i}
                role="group"
                aria-label={`${side ? `${side} tower` : `Tower ${i + 1}`}, ${h} of ${sn.height}`}
                data-active={(live && i === active) || undefined}
                data-done={done[i] || undefined}
                data-over={drag.over === String(i) || undefined}
              >
                <div className="h-snack" style={{ '--h': sn.height } as CSSProperties}>
                  {(sn.owner < 0 || done[i]) && <Treat kind={s.treat + i} />}
                  <b>{done[i] ? <Figure name="check" size={16} /> : sn.height}</b>
                  {sn.owner >= 0 && !done[i] && (
                    <span className="h-owner" title={`${nameOf(sn.owner)} on top`}>
                      <Critter who={sn.owner} />
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="h-gap"
                  style={{ '--h': sn.height } as CSSProperties}
                  aria-label={label}
                  aria-pressed={live ? i === active : undefined}
                  disabled={!live}
                  onClick={() => setChosen(i)}
                >
                  {live && !done[i] && h < sn.height && (
                    <span>
                      {sn.owner >= 0 && <span className="h-want">{nameOf(sn.owner)} on top</span>}
                      {(sn.owner < 0 || sn.height - h >= 2) && (
                        <span>
                          {h}/{sn.height}
                        </span>
                      )}
                    </span>
                  )}
                </button>
                <div className="h-tower">
                  {t.map((a, k) => (
                    <button
                      key={a}
                      type="button"
                      className="h-block"
                      data-grab={live ? a : undefined}
                      data-weak={weak === a || undefined}
                      style={{ '--h': tall(a) } as CSSProperties}
                      aria-label={`${describe(a)}. Take down`}
                      disabled={!live}
                      onClick={() => put(a, -1)}
                    >
                      <Critter who={a} />
                      <span className="h-info">
                        <b>{tall(a)}</b>
                        {holds(a) > 0 && <Pips a={a} load={t.length - 1 - k} />}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {live && (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
          <div className="h-tray" data-drop={-1} role="group" aria-label="Animals waiting">
            {free.map((a) => (
              <button
                key={a}
                type="button"
                className="h-pick"
                data-grab={a}
                aria-label={describe(a)}
                onClick={() => put(a, active)}
              >
                <Critter who={a} />
                <span className="h-info">
                  <b>{tall(a)}</b>
                  <Pips a={a} />
                </span>
              </button>
            ))}
            {!free.length && <span className="z-muted">Everyone is in a tower</span>}
          </div>
        )}
      </div>
      <Controls status={status} tone={tone} hints={s.hints}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!past.length} onClick={undo} />
            <ToolButton
              tool="clear"
              disabled={!used.length}
              onClick={() => {
                setPast([...past, s.towers]);
                edits.add([-1, -1]);
              }}
            />
            <HintButton
              onClick={() => {
                setPast([]);
                edits.after(() => move('hint'));
              }}
            />
          </>
        )}
      </Controls>
    </Board>
  );
}
