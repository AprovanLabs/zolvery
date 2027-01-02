import { type CSSProperties, type ReactNode, useMemo, useRef } from 'react';
import {
  type Beat,
  Beside,
  Board,
  Button,
  Controls,
  defineGame,
  Figure,
  playSound,
  Reference,
  type Seat,
  Seats,
  SeatTag,
  seatColor,
  seatOrder,
  Token,
  useBeat,
  useBoardMotion,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { bit, holder, maybe, type Notes, notesOf, pairs } from './notes';
import {
  answerOf,
  asking,
  canPick,
  lastOf,
  type Plan,
  pick,
  readPlan,
  ready,
  solving,
} from './plan';
import {
  type Ask,
  artOf,
  ask,
  type Card,
  CELLS,
  GUESS,
  type Guess,
  guess,
  lastRound,
  NONE,
  nameOf,
  outcome,
  pathOf,
  RING,
  ROUNDS,
  see,
  start,
  type Turn,
  UNSEEN,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'The Missing Marrow',
  description: 'Ask around the village show to find who took the prize marrow, and from where.',
  seats: [3, 6],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => (s.over ? [] : s.turn),
  moves: {
    ask(s, q: Ask, { seat, random }) {
      ask(s, seat, q, random);
    },
    guess(s, g: Guess, { seat }) {
      guess(s, seat, g);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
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

const tint = (seat: Seat) => ({ '--mm-seat': seatColor(seat) }) as CSSProperties;
const turns = (n: number) => (n === 1 ? '1 turn' : `${n} turns`);
const pairName = (stall: Card, who: Card) => `${nameOf(who)} at ${nameOf(stall)}`;

function Glyph({ d }: { d: string }) {
  return (
    <svg className="mm-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ARROW = 'M5 12h14M13 6l6 6-6 6';
const CROSS = 'M7 7l10 10M17 7 7 17';
const CHECK = 'M5 12.5l4.5 4.5L19 7.5';

/** A seat's mark on a card, for who holds it. */
function Held({ seat }: { seat: Seat }) {
  return <Token seat={seat} marked shape="square" className="mm-held" />;
}

function Art({ c }: { c: Card }) {
  return <Figure art={artOf(c)} still className="mm-art" />;
}

/** What the notes say about one card, in the strip under its name. */
function Note({ k, c, rivals }: { k: Notes; c: Card; rivals: Seat[] }) {
  const h = holder(k, c);
  let body: ReactNode;
  if (h === k.n)
    body = (
      <span className="mm-found">
        <Figure art="marrow" still />
        <span>Hidden</span>
      </span>
    );
  else if (h >= 0) body = <Held seat={h} />;
  else
    body = (
      <span className="mm-pips" data-many={rivals.length > 3 || undefined}>
        {rivals.map((p) => (
          <i key={p} style={tint(p)} data-off={!(k.can[c] & bit(p)) || undefined} />
        ))}
      </span>
    );
  return (
    <span key={k.can[c]} className="mm-note z-bump">
      {body}
    </span>
  );
}

/** One card of a question in the middle of the green. */
function Slot({ c, state }: { c: Card; state?: 'shown' | 'none' | 'other' }) {
  return (
    <span className="mm-slot" data-state={state} data-empty={c < 0 || undefined}>
      {c >= 0 ? (
        <Art c={c} />
      ) : c === UNSEEN ? (
        <Figure name="question" still className="mm-art" />
      ) : null}
      {state === 'none' && (
        <span className="mm-flag">
          <Glyph d={CROSS} />
        </span>
      )}
      {state === 'shown' && (
        <span className="mm-flag">
          <Glyph d={CHECK} />
        </span>
      )}
    </span>
  );
}

function Middle({ t }: { t: Turn }) {
  const guessing = t.to === GUESS;
  const state = (c: Card) => {
    if (guessing) return t.shown ? 'shown' : 'none';
    if (t.shown === NONE) return 'none';
    if (t.shown === UNSEEN) return undefined;
    return t.shown === c ? 'shown' : 'other';
  };
  const word = guessing
    ? t.shown
      ? 'Found it'
      : 'Wrong guess'
    : t.shown === NONE
      ? 'Has neither'
      : t.shown === UNSEEN
        ? 'Showed one'
        : `Has ${nameOf(t.shown)}`;
  return (
    <span className="mm-told z-rise" aria-hidden="true">
      <span className="mm-who">
        <Token seat={t.by} marked />
        {!guessing && (
          <>
            <Glyph d={ARROW} />
            <Token seat={t.to} marked />
          </>
        )}
      </span>
      <span className="mm-pair">
        <Slot c={t.stall} state={state(t.stall)} />
        <Slot c={t.who} state={state(t.who)} />
      </span>
      <b>{word}</b>
    </span>
  );
}

export default function View({ state: v, me, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const n = v.at.length;
  const k = useMemo(() => notesOf(v, me), [v, me]);
  const [draft, setDraft] = useDraft<Plan | null>(null);
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const green = useRef<HTMLFieldSetElement>(null);
  const last: Turn | undefined = v.log[v.log.length - 1];
  useBoardMotion(
    green,
    last && last.from !== last.stall && last.to !== GUESS
      ? [pathOf(last.from, last.stall)]
      : undefined,
  );

  const tell = (t: Turn, again = false, lastly = false): Beat => {
    const stall = nameOf(t.stall);
    if (t.to === GUESS) {
      const text = `${table.say(t.by, 'guess', 'guesses')} ${pairName(t.stall, t.who)}.`;
      return t.shown
        ? {
            by: t.by,
            text,
            detail: 'The marrow is found!',
            tone: 'good',
            sound: 'reveal',
            long: true,
          }
        : {
            by: t.by,
            text,
            detail: lastly
              ? 'Wrong.'
              : `Wrong. ${t.by === me ? 'You sit' : 'They sit'} out two turns.`,
            tone: 'bad',
            long: true,
          };
    }
    const text = `${table.say(t.by, 'ask', 'asks')} ${table.them(t.to)} about ${t.who === UNSEEN ? stall : pairName(t.stall, t.who)}.`;
    if (t.shown === NONE)
      return {
        by: t.by,
        at: t.to,
        text,
        detail: again ? 'Neither. Ask again.' : 'Neither.',
        sound: 'knock',
      };
    if (t.shown === UNSEEN)
      return { by: t.by, at: t.to, text, detail: 'A card is shown.', sound: 'card' };
    return {
      by: t.by,
      at: t.to,
      text,
      detail: `${table.say(t.to, 'show', 'shows')} ${nameOf(t.shown)}.`,
      sound: 'flip',
    };
  };
  const beat = useBeat(v, (was, now) => {
    const fresh = now.log.slice(was.log.length);
    return fresh.map((t, i) =>
      tell(t, now.again && t.by === me && i === fresh.length - 1, lastRound(was)),
    );
  });

  const live = table.active && me !== null && !v.over && !beat.busy;
  const plan = readPlan(v, k, draft);
  const set = live && ready(plan);
  const touched = live && draft !== null;
  const rivals = me === null ? seatOrder(n) : seatOrder(n, me + 1).slice(0, n - 1);
  const left = pairs(k).length;
  const final = lastRound(v);
  const answer = answerOf(v);
  useKeepFocus(live && v.log.length + 1);

  const change = (p: Plan | null) => {
    setError('');
    setDraft(p);
  };
  const back = () => change(asking(v, plan.stall, plan.who));
  useKeys(
    live && plan.solve && !final
      ? (key) => {
          if (key !== 'Escape') return false;
          back();
          return true;
        }
      : undefined,
  );

  const fact = (c: Card) => {
    const h = holder(k, c);
    if (h === n) return 'surely hidden';
    if (h >= 0) return h === me ? 'in your hand' : `held by ${table.them(h)}`;
    const out = rivals.filter((p) => !(k.can[c] & bit(p)));
    const head = maybe(k, c) ? 'may be hidden' : 'not hidden';
    return out.length ? `${head}, not held by ${out.map(table.them).join(' or ')}` : head;
  };

  const card = (c: Card, extra?: ReactNode) => {
    const can = live && canPick(v, k, plan, c);
    const on = live && (plan.stall === c || plan.who === c);
    const h = holder(k, c);
    const state = h === n ? 'found' : maybe(k, c) ? 'open' : 'out';
    const here = c < RING ? v.at.flatMap((a, s) => (a === c ? [s] : [])) : [];
    const standing = here.length ? `. Here: ${here.map(table.name).join(', ')}` : '';
    const far = live && !can;
    return (
      <button
        key={c}
        type="button"
        className="mm-card"
        data-card={nameOf(c)}
        data-state={state}
        data-can={can || undefined}
        data-far={far || undefined}
        data-last={(!live && !result && last && (last.stall === c || last.who === c)) || undefined}
        aria-pressed={on}
        aria-disabled={!can}
        aria-label={`${nameOf(c)}, ${fact(c)}${far && c < RING && !plan.solve ? ', out of reach' : ''}${standing}`}
        onClick={() => {
          if (!can) return;
          playSound('tap');
          change(pick(k, plan, c));
        }}
      >
        {extra}
        <Art c={c} />
        <span className="mm-name">{nameOf(c)}</span>
        <Note k={k} c={c} rivals={rivals} />
      </button>
    );
  };

  // Motion follows the last piece at a place, and that piece lies on top.
  const walkers = seatOrder(n, me ?? 0);
  if (me !== null) walkers.push(walkers.shift()!);
  if (last && !live) walkers.push(...walkers.splice(walkers.indexOf(last.by), 1));
  const mine = lastOf(v, me);
  // On your own turn the middle keeps the latest exchange you took part in.
  const shown = live ? (mine ?? last) : last;
  const drafting = live && (touched || plan.solve) && (plan.stall >= 0 || plan.who >= 0);

  let middle: ReactNode;
  let middleLabel: string;
  if (answer) {
    middleLabel = `The ${nameOf(answer[1])} took the marrow from the ${nameOf(answer[0])} stall.`;
    middle = (
      <span className="mm-told z-rise" aria-hidden="true">
        <Figure art="marrow" still className="mm-prize" />
        <span className="mm-pair">
          <Slot c={answer[0]} state="shown" />
          <Slot c={answer[1]} state="shown" />
        </span>
        <b>The answer</b>
      </span>
    );
  } else if (drafting) {
    middleLabel = `Chosen: ${[plan.stall, plan.who]
      .filter((c) => c >= 0)
      .map(nameOf)
      .join(' and ')}`;
    middle = (
      <span className="mm-told" aria-hidden="true">
        <span className="mm-who">
          <Token seat={me!} marked />
        </span>
        <span className="mm-pair">
          <Slot key={`a${plan.stall}`} c={plan.stall} />
          <Slot key={`b${plan.who}`} c={plan.who} />
        </span>
        <b>{plan.solve ? 'Your guess' : 'Your question'}</b>
      </span>
    );
  } else if (shown) {
    const b = tell(shown);
    middleLabel = `${b.text} ${b.detail}`;
    middle = <Middle key={v.log.indexOf(shown)} t={shown} />;
  } else {
    middleLabel = 'The village green.';
    middle = (
      <span className="mm-told" aria-hidden="true">
        <Figure art="marrow" still className="mm-big" />
        <b>Who took it?</b>
      </span>
    );
  }

  let status: string;
  let tone: 'good' | 'hold' | undefined;
  if (result) {
    status = answer
      ? `The ${nameOf(answer[1])} took the marrow from the ${nameOf(answer[0])} stall.`
      : 'The match ended early.';
  } else if (!live) {
    const news = last ? tell(last, false, !v.rest[last.by]) : null;
    const rest = me !== null && v.rest[me] ? `You sit out ${turns(v.rest[me])}.` : '';
    status = [
      news && !(rest && last?.by === me) ? `${news.text} ${news.detail}` : '',
      rest || table.waiting,
    ]
      .filter(Boolean)
      .join(' ');
  } else if (plan.solve) {
    const cost = final ? 'Last chance.' : 'A wrong guess costs two turns.';
    if (left === 1) {
      status = 'Only one answer is left.';
      tone = 'good';
    } else {
      status = set ? cost : `${final ? 'Last guess. ' : ''}Name the stall and the villager.`;
      tone = 'hold';
    }
  } else if (set)
    status = v.again ? 'Neither. Ask someone else, or change villager.' : 'Who will you ask?';
  else if (left === 1) {
    status = 'Only one answer is left. Solve it!';
    tone = 'good';
  } else if (plan.stall >= 0) status = 'Now pick a villager.';
  else if (plan.who >= 0) status = 'Now pick a stall within two steps.';
  else status = 'Pick a stall within two steps and a villager.';
  if (live && v.again && !plan.solve && set && touched) status = 'Who will you ask this time?';

  const crowd = v.known.length - RING;
  const named = rivals.length <= 3;

  const controls = (
    <Controls
      className="mm-controls"
      status={status}
      tone={tone}
      error={error || null}
      beat={beat}
      height={me === null ? undefined : 100}
    >
      {live &&
        (plan.solve ? (
          <>
            {!final && <Button onClick={back}>Back</Button>}
            <Button
              primary
              disabled={!set}
              onClick={() => send(() => move('guess', [plan.stall, plan.who]))}
            >
              {set ? `Guess ${pairName(plan.stall, plan.who)}` : 'Guess'}
            </Button>
          </>
        ) : (
          <>
            <fieldset className="mm-ask" data-count={rivals.length} aria-label="Ask a player">
              {rivals.map((p) => {
                const lacks = set && !(k.can[plan.stall] & bit(p)) && !(k.can[plan.who] & bit(p));
                return (
                  <Button
                    key={p}
                    className="mm-rival"
                    data-lacks={lacks || undefined}
                    disabled={!set}
                    aria-label={`Ask ${table.name(p)}${lacks ? ', who has neither' : ''}`}
                    title={table.name(p)}
                    onClick={() => send(() => move('ask', [plan.stall, plan.who, p]))}
                  >
                    <Token seat={p} marked />
                    {named && <span className="mm-rival-name">{table.name(p)}</span>}
                    {lacks && <Glyph d={CROSS} />}
                  </Button>
                );
              })}
            </fieldset>
            <Button
              className="mm-solve"
              primary={left === 1}
              onClick={() => change(solving(k, plan.stall, plan.who))}
            >
              Solve
            </Button>
          </>
        ))}
    </Controls>
  );

  const split = k.can.findIndex((_, c) => c >= RING && holder(k, c) !== me);
  const notes = me !== null && !result && (
    <Reference title="All notes">
      <p className="mm-key">
        On the board, small squares show who may still hold a card and a larger mark shows who does.
      </p>
      <table className="mm-sheet">
        <thead>
          <tr>
            <th scope="col">
              <span className="z-hidden">Card</span>
            </th>
            {rivals.map((p) => (
              <th key={p} scope="col">
                <Token seat={p} marked label={table.name(p)} />
              </th>
            ))}
            <th scope="col">
              <Figure art="marrow" still label="Hidden" />
            </th>
          </tr>
        </thead>
        <tbody>
          {k.can.map((m, c) => {
            if (holder(k, c) === me) return null;
            const cell = (p: Seat) => {
              const h = holder(k, c);
              const is = h === p ? 'yes' : m & bit(p) ? 'maybe' : 'no';
              return (
                <td key={p} data-is={is} aria-label={is} style={p < n ? tint(p) : undefined}>
                  {is === 'yes' ? <Glyph d={CHECK} /> : is === 'no' ? <Glyph d={CROSS} /> : null}
                </td>
              );
            };
            return (
              <tr
                key={c}
                data-first={c === split || undefined}
                data-out={!maybe(k, c) || undefined}
              >
                <th scope="row">{nameOf(c)}</th>
                {rivals.map(cell)}
                {cell(n)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {k.never.length > 0 && (
        <p className="mm-tried">
          Wrong guesses: {k.never.map(([a, b]) => pairName(a, b)).join(', ')}.
        </p>
      )}
    </Reference>
  );

  return (
    <Board accent="stone" width={1060} className="marrow">
      <Seats
        compact
        beat={beat}
        notes={v.rest.map((r, s) =>
          result ? '' : r && !final ? `Out ${r}` : n > 4 ? '\u00a0' : nameOf(v.at[s]),
        )}
      />
      <Beside
        width={440}
        side={
          <>
            <fieldset className="mm-crowd" aria-label="Villagers" data-count={crowd}>
              {Array.from({ length: crowd }, (_, i) => card(RING + i))}
            </fieldset>
            {controls}
            {notes}
          </>
        }
      >
        <fieldset className="mm-green" ref={green} aria-label="Stalls around the green">
          {Array.from({ length: 9 }, (_, cell) => {
            const c = CELLS.indexOf(cell);
            if (c < 0)
              return (
                <div
                  key="mid"
                  className="mm-mid"
                  role="img"
                  aria-label={
                    result ? middleLabel : `${middleLabel} Round ${v.round + 1} of ${ROUNDS}.`
                  }
                >
                  {middle}
                  <span className="z-hidden">
                    <SeatTag seat={0} />
                  </span>
                  {!result && (
                    <small className="mm-round" aria-hidden="true">
                      {final ? 'Last round' : `Round ${v.round + 1}/${ROUNDS}`}
                    </small>
                  )}
                </div>
              );
            return card(
              c,
              <span className="mm-spot" data-place={c}>
                {walkers.map(
                  (s) =>
                    v.at[s] === c && (
                      <span
                        key={s}
                        className="mm-walker"
                        data-piece={`w${s}`}
                        data-me={s === me || undefined}
                        data-rest={v.rest[s] > 0 || undefined}
                      >
                        <Token seat={s} marked />
                      </span>
                    ),
                )}
              </span>,
            );
          })}
        </fieldset>
      </Beside>
    </Board>
  );
}
