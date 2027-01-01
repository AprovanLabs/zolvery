import type { CSSProperties } from 'react';
import {
  Board,
  Button,
  CardTable,
  Controls,
  DIFFICULTY,
  defineGame,
  HintButton,
  Pile,
  Piles,
  puzzleBank,
  Stat,
  Stats,
  type Strength,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  advise,
  canPlay,
  DRAW,
  disguise,
  distinctDays,
  draw,
  face,
  forDay,
  GONE,
  HIDDEN,
  needs,
  outcome,
  play,
  playable,
  SIZE,
  SPOTS,
  scoreOf,
  see,
  seeded,
  start,
  stuck,
  tally,
  topOf,
  undo,
} from './rules';
import './style.css';

// `pnpm puzzles three-peaks` finds these winnable deals.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'Three Peaks',
  description: 'Clear three peaks of cards by chaining runs one rank up or down.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: distinctDays(puzzles) },
  setup: ({ settings, random, daily, day }) => {
    const level = daily ? null : (settings.level as Strength);
    const seed = daily ? forDay(puzzles, day) : puzzles.pick(level!, random);
    return start(disguise(seeded(seed), random), level, daily);
  },
  moves: {
    play: (s, i: number) => play(s, i),
    draw: (s) => draw(s),
    undo: (s) => undo(s),
    finish: (s) => {
      s.over = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    const i = advise(v);
    return i !== null ? ['play', i] : v.stock ? ['draw'] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's deal",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => scoreOf(s),
    },
  },
});

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [error, setError] = useDraft<string | null>(null);
  const [hint, setHint] = useDraft<number | null>(null, undefined, 'hint');
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const t = tally(v.steps, v.stock);
  const options = playable(v);
  const blocked = stuck(v, v.stock);
  const canUndo = v.steps.length > v.floor;
  const last = v.steps[v.steps.length - 1];

  const tap = (i: number) => {
    if (canPlay(v, i)) send(() => move('play', i));
    else setError(`${needs(topOf(v))}.`);
  };
  const turn = () => {
    if (v.stock) send(() => move('draw'));
  };
  const back = () => {
    if (live && canUndo) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'd' || k === ' ') turn();
    else return;
    return true;
  });

  let status = '';
  let tone: 'good' | 'bad' | undefined;
  if (t.cleared === SIZE) {
    status = t.bonus ? `All clear, with ${t.bonus} bonus points for unused cards.` : 'All clear.';
    tone = 'good';
  } else if (!live) status = result ? `Longest run: ${t.longest}.` : '';
  else if (blocked) {
    status = 'Out of moves. Undo or finish here.';
    tone = 'bad';
  } else if (hint !== null) status = hint === DRAW ? 'Try drawing a card.' : 'Try the marked card.';
  else if (!options.length) status = 'Nothing fits. Draw a card.';
  else if (last !== undefined && last >= 0 && last < 3) {
    status = 'Peak cleared. 10 bonus points.';
    tone = 'good';
  } else if (!v.steps.length) status = 'Play a card one rank higher or lower.';
  else if (t.run > 1) status = `Keep going. The next card is worth ${t.run + 1}.`;
  else status = 'Play a card one rank higher or lower.';

  return (
    <Board accent="clay" width={620} className="three-peaks">
      <Stats>
        <Stat label="Score" value={t.score} />
        <Stat label="Run" value={t.run} tone={t.run >= 5 && live ? 'accent' : undefined} />
        <Stat label="Cards left" value={SIZE - t.cleared} />
      </Stats>
      <CardTable className="tp-table">
        <Piles columns={10} label="Cards" className="tp-piles">
          <div className="tp-peaks">
            {v.cards.map((c, i) => {
              if (c === GONE) return null;
              const { x, row } = SPOTS[i];
              const up = c !== HIDDEN;
              const fits = live && up && canPlay(v, i);
              return (
                <div
                  key={i}
                  className="tp-spot"
                  data-fits={fits || undefined}
                  data-hint={hint === i || undefined}
                  data-idle={(live && up && !fits) || undefined}
                  style={{ '--x': x, '--row': row } as CSSProperties}
                >
                  <Pile
                    cards={[up ? face(c) : null]}
                    label={`${i < 3 ? 'Peak' : `Row ${row + 1}`}${up ? (fits ? ', playable' : '') : ', face down'}`}
                    movable={false}
                    onPick={live && up ? () => tap(i) : undefined}
                  />
                </div>
              );
            })}
          </div>
          <div className="tp-foot">
            <div
              data-hint={hint === DRAW || undefined}
              data-call={(live && !options.length && v.stock > 0) || undefined}
            >
              <Pile
                count={v.stock}
                label="Stock"
                note={`${v.stock} left`}
                movable={false}
                onPick={live && v.stock ? turn : undefined}
              />
            </div>
            <Pile cards={v.waste.slice(-2).map(face)} label="Your pile" note="Your pile" />
          </div>
        </Piles>
      </CardTable>
      <Controls status={status} tone={tone} error={error}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!canUndo} onClick={back} />
            {blocked ? (
              <Button primary onClick={() => send(() => move('finish'))}>
                Finish with {t.score}
              </Button>
            ) : (
              !v.strict && (
                <HintButton
                  onClick={() => {
                    setError(null);
                    setHint(advise(v) ?? DRAW);
                  }}
                >
                  Hint
                </HintButton>
              )
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
