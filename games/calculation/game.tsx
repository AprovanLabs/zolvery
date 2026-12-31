import { type CSSProperties, useState } from 'react';
import {
  AutoSwitch,
  aceLow,
  Board,
  Button,
  CardTable,
  Controls,
  defineGame,
  HintButton,
  Pile,
  Piles,
  refuse,
  useAuto,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  apply,
  built,
  DECK,
  legal,
  letter,
  outcome,
  SEQUENCES,
  type Step,
  see,
  start,
  stuck,
  suggest,
  top,
  undo,
  WASTE,
  wants,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Calculation',
  description: 'Build four piles that count by ones, twos, threes, and fours.',
  settings: {
    piles: {
      type: 'choice',
      label: 'Waste piles',
      description: "Piles that hold cards you can't build yet. Fewer piles make a harder game.",
      options: [
        { value: '4', label: 'Four' },
        { value: '3', label: 'Three (harder)' },
      ],
      default: '4',
    },
  },
  daily: { optional: true, attempts: 1 },
  setup: ({ settings, daily, random }) =>
    start(!daily && settings.piles === '3' ? 3 : 4, daily, random),
  moves: {
    play(s, step: Step) {
      apply(s, step);
    },
    undo(s) {
      undo(s);
    },
    finish(s) {
      if (!stuck(s)) refuse('You still have moves');
      s.done = true;
    },
  },
  view: see,
  end: outcome,
  bot: (v) => {
    const m = suggest(v, 3);
    return m ? ['play', m] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's deal",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => built(s),
    },
  },
});

const STEPS = ['ones', 'twos', 'threes', 'fours'];
const a = (r: number) => `${r === 1 || r === 8 ? 'an' : 'a'} ${letter(r)}`;

type Held = { from: number; drag?: boolean } | { to: number } | null;

export default function View({ state, move, myTurn, result, daily, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [held, setHeld] = useDraft<Held>(null);
  const [error, setError] = useDraft<string | null>(null);
  const [hint, setHint] = useDraft<Step | null>(null);
  const live = myTurn && !result;
  const moves = live ? legal(state) : [];
  const over = stuck(state);
  const count = built(state);
  useKeepFocus(live && seq);

  const from = (i: number) => moves.filter((m) => m.from === i);
  const into = (i: number) => moves.filter((m) => m.to === i);
  const go = (m: Step) => {
    setPaused(false);
    setHeld(null);
    setError(null);
    send(() => move('play', m));
  };
  const hold = (h: Held) => {
    setError(null);
    setHeld(h);
  };
  const source = held && 'from' in held ? held.from : null;
  const aim = held && 'to' in held ? held.to : null;

  // With the deck gone and every card bound for one place, the rest plays itself.
  const forced =
    live && !state.card && moves.length > 0 && moves.every((m) => from(m.from).length === 1);
  const [paused, setPaused] = useState(false);
  useAuto(forced && !paused && !held && (() => move('play', moves[0])), { auto: true });

  const pickHome = (f: number) => {
    if (source !== null) {
      const m = from(source).find((x) => x.to === f);
      if (m) return go(m);
      hold(null);
      return setError(`That foundation needs ${a(wants(state, f))}.`);
    }
    const all = into(f);
    if (all.length === 1) return go(all[0]);
    if (all.length > 1) return hold(aim === f ? null : { to: f });
    hold(null);
    setError(
      wants(state, f) ? `That foundation needs ${a(wants(state, f))}.` : 'That one is done.',
    );
  };

  const pickCard = (i: number) => {
    if (aim !== null) {
      const m = from(i).find((x) => x.to === aim);
      return m ? go(m) : hold(null);
    }
    if (source !== null) {
      const m = from(source).find((x) => x.to === i);
      if (m) return go(m);
      if (source === i) return hold(null);
    }
    if (i === DECK) return hold(state.card ? { from: DECK } : null);
    const up = from(i);
    if (up.length === 1) return go(up[0]);
    if (up.length > 1) return hold({ from: i });
    if (state.card) return go({ from: DECK, to: i });
    hold(null);
    const c = top(state, i);
    if (c) setError(`No foundation needs ${a(aceLow(c))} yet.`);
  };

  const grab = (i: number) => (index: number | null) =>
    hold(index === null ? null : { from: i, drag: true });

  const back = () => {
    if (!live || !state.undo.length) return;
    setPaused(true);
    send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else if (k === 'Escape' && held) hold(null);
    else if (/^[1-4]$/.test(k) && Number(k) <= state.waste.length) pickCard(WASTE + Number(k) - 1);
    else if (/^[qwer]$/.test(k)) pickHome('qwer'.indexOf(k));
    else return;
    return true;
  });

  const name = (i: number) => (i === DECK ? 'the deck' : `pile ${i - WASTE + 1}`);
  const where = (i: number) => (i < WASTE ? `the ${STEPS[i]} foundation` : `pile ${i - WASTE + 1}`);
  const ready = moves.some((m) => m.from !== DECK);
  const fits = from(DECK).some((m) => m.to < WASTE);
  let status: string;
  if (!live)
    status = result ? (count === 52 ? 'Every foundation ends on a king.' : 'No moves left.') : '';
  else if (over) status = 'No moves left. Undo or finish here.';
  else if (hint) {
    const c = letter(aceLow(top(state, hint.from)!));
    status = `Try the ${c} from ${name(hint.from)} on ${where(hint.to)}.`;
  } else if (aim !== null) status = `Pick which ${letter(wants(state, aim))} to build with.`;
  else if (source !== null)
    status =
      source === DECK
        ? 'Pick where this card goes.'
        : `Pick a foundation for this ${letter(aceLow(top(state, source)!))}.`;
  else if (!state.card) status = 'The deck is done. Build from your piles.';
  else if (ready) status = 'Tap an outlined card to build with it.';
  else if (fits) status = 'This card fits. Build with it or save it on a pile.';
  else if (seq === 0)
    status = daily
      ? "Today's deal. Put each card on a pile."
      : 'Put each card from the deck on a pile.';
  else status = 'Put this card on a pile.';

  const deepest = Math.max(...state.waste.map((w) => w.length - 1), 1);
  const dragging = !!held && 'from' in held && !!held.drag;
  const targetOf = (i: number) =>
    source !== null
      ? from(source).some((m) => m.to === i)
      : aim !== null
        ? into(aim).some((m) => m.from === i)
        : i < WASTE && into(i).length > 0;
  const cls = (i: number, more = '') =>
    [more, hint?.to === i && 'k-hint', hint?.from === i && 'k-hint'].filter(Boolean).join(' ');

  return (
    <Board accent="lilac" width={520} className="calculation">
      <CardTable className="k-table">
        <Piles columns={5} label="Cards">
          <div className="k-count" role="img" aria-label={`Built ${count} of 52`}>
            <span>Built</span>
            <b key={count} className="z-bump">
              {count}
            </b>
            <span>of 52</span>
          </div>
          {state.homes.map((h, f) => {
            const next = SEQUENCES[f].slice(h.length, h.length + 5);
            return (
              <Pile
                key={f}
                className={cls(f, 'k-home')}
                cards={h}
                label={`Foundation by ${STEPS[f]}, ${next.length ? `needs ${next.map(letter).join(' then ')}` : 'done'}`}
                selected={aim === f || undefined}
                target={targetOf(f)}
                movable={false}
                onPick={live ? () => pickHome(f) : undefined}
                note={
                  next.length ? (
                    <span className="k-next">
                      <b>{letter(next[0])}</b>
                      <span>
                        {next.slice(1).map((r) => (
                          <i key={r}>{letter(r)}</i>
                        ))}
                      </span>
                    </span>
                  ) : (
                    'Done'
                  )
                }
              />
            );
          })}
          <div
            className="k-waste"
            style={
              {
                '--k-step': Math.min(0.5, 3.6 / deepest),
              } as CSSProperties
            }
          >
            <Pile
              className={cls(DECK, 'k-turned')}
              cards={state.card ? (state.left ? [null, state.card] : [state.card]) : []}
              label="Turned card"
              note={`${state.left} left`}
              selected={source === DECK}
              target={aim !== null && targetOf(DECK)}
              movable={live}
              onPick={live && state.card ? () => pickCard(DECK) : undefined}
              onGrab={grab(DECK)}
            />
            {state.waste.map((w, i) => {
              const at = WASTE + i;
              const up = from(at).length > 0;
              return (
                <Pile
                  key={at}
                  className={cls(at, up && source === null && aim === null ? 'k-ready' : '')}
                  cards={w}
                  spread="down"
                  label={`Pile ${i + 1}${up ? ', can build' : ''}`}
                  selected={source === at}
                  target={targetOf(at)}
                  movable={up}
                  onPick={live ? () => pickCard(at) : undefined}
                  onGrab={grab(at)}
                />
              );
            })}
          </div>
        </Piles>
      </CardTable>
      <Controls status={status} error={dragging ? null : error}>
        {live && (
          <>
            <Button disabled={!state.undo.length} onClick={back}>
              Undo
            </Button>
            {!daily && !over && (
              <HintButton
                onClick={() => {
                  hold(null);
                  setHint(suggest(state));
                }}
              >
                Hint
              </HintButton>
            )}
            {over && (
              <Button primary onClick={() => send(() => move('finish'))}>
                Finish with {count}
              </Button>
            )}
          </>
        )}
      </Controls>
      {live && !state.card && !over && <AutoSwitch label="Auto-finish" auto />}
    </Board>
  );
}
