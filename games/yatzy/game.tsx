import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Die,
  defineGame,
  type Random,
  refuse,
  type SeatInfo,
  Seats,
  seatColor,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  BONUS,
  BONUS_AT,
  bonus,
  CATEGORIES,
  type Category,
  categoryIndex,
  DICE,
  emptySheet,
  filled,
  isFull,
  ROLLS,
  type Sheet,
  scores,
  total,
  UPPER,
  upper,
  YATZY,
} from './sheet';
import './style.css';

interface Scored {
  seat: number;
  category: number;
  points: number;
  dice: number[];
}

interface State {
  sheets: Sheet[];
  turn: number;
  /** Empty until the first roll of a turn. */
  dice: number[];
  /** Dice kept on the latest roll. */
  kept: boolean[];
  rolls: number;
  last: Scored | null;
}

const SLOTS = [0, 1, 2, 3, 4];
const none = () => SLOTS.map(() => false);

// Every roll draws a face for each die, kept or not, and skipped rolls are
// drawn too. With the same seed, the same die on the same roll of the same
// round always shows the same face.
const draw = (random: Random) => SLOTS.map(() => random.die());

export const game = defineGame({
  name: 'Yatzy',
  description: 'Five dice, three rolls, fifteen boxes to fill.',
  seats: [1, 4],
  daily: { optional: true, attempts: 1, content: () => null },
  setup: ({ seats }): State => ({
    sheets: Array.from({ length: seats }, emptySheet),
    turn: 0,
    dice: [],
    kept: none(),
    rolls: 0,
    last: null,
  }),
  turn: (s) => s.turn,
  moves: {
    roll(s, keep: number[], { random }) {
      if (s.rolls >= ROLLS) refuse('No rolls left. Pick a box to score.');
      if (!Array.isArray(keep) || keep.length > DICE) refuse('Choose which dice to keep');
      const kept = none();
      for (const i of keep) {
        if (!Number.isInteger(i) || i < 0 || i >= DICE) refuse('There is no such die');
        kept[i] = true;
      }
      if (s.rolls === 0 && keep.length) refuse('Roll before keeping dice');
      if (kept.every(Boolean)) refuse('Let go of a die to roll again');
      const faces = draw(random);
      s.dice = faces.map((f, i) => (kept[i] ? s.dice[i] : f));
      s.kept = kept;
      s.rolls++;
    },
    score(s, id: Category, { seat, random }) {
      if (s.rolls === 0) refuse('Roll first');
      const c = categoryIndex(id);
      if (c < 0) refuse('There is no such box');
      const sheet = s.sheets[seat];
      if (sheet[c] !== null) refuse(`${CATEGORIES[c].name} is already filled`);
      const points = scores(s.dice)[c];
      sheet[c] = points;
      s.last = { seat, category: c, points, dice: s.dice };
      for (let r = s.rolls; r < ROLLS; r++) draw(random);
      s.dice = [];
      s.kept = none();
      s.rolls = 0;
      if (!s.sheets.every(isFull)) s.turn = (seat + 1) % s.sheets.length;
    },
  },
  end: (s) => {
    if (!s.sheets.every(isFull)) return null;
    const totals = s.sheets.map(total);
    const top = Math.max(...totals);
    if (totals.length === 1) return { winners: [0], label: `Scored ${top} points` };
    const winners = totals.flatMap((t, i) => (t === top ? [i] : []));
    return winners.length > 1 ? { winners, label: "It's a draw" } : { winners };
  },
  bot: (s, { seat, strength, random }) => {
    const choice = choose(s.dice, s.rolls, s.sheets[seat], strength, random);
    return 'keep' in choice ? ['roll', choice.keep] : ['score', CATEGORIES[choice.score].id];
  },
  boards: {
    today: {
      title: 'Today',
      period: 'day',
      keep: 'first',
      when: (_, f) => f.daily,
      score: (s, f) => total(s.sheets[f.seat]),
    },
    best: {
      title: 'All time',
      period: 'all',
      score: (s, f) => total(s.sheets[f.seat]),
    },
    wins: {
      title: 'Wins this week',
      period: 'week',
      keep: 'sum',
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const TILT = [-5, 4, -3, 5, -4];
const REST = [0, 0, 1.5, 2.5, -2];

function RollIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" className="y-icon">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

/** Tracks choices made within one position, and forgets them when it changes. */
function useDraft<T>(seq: number, empty: T): [T, (v: T) => void] {
  const [draft, set] = useState<{ seq: number; v: T }>({ seq, v: empty });
  return [draft.seq === seq ? draft.v : empty, (v) => set({ seq, v })];
}

/** Every seat's sheet side by side, shown when the match ends. */
function Final({
  sheets,
  seats,
  winners,
}: {
  sheets: Sheet[];
  seats: SeatInfo[];
  winners: number[];
}) {
  const line = (label: string, values: number[], kind?: string) => {
    const top = Math.max(...values);
    return (
      <tr key={label} data-kind={kind}>
        <th scope="row">{label}</th>
        {values.map((v, i) => (
          <td key={i} data-top={(v === top && v > 0 && values.some((o) => o < top)) || undefined}>
            {v}
          </td>
        ))}
      </tr>
    );
  };
  const rows = (from: number, to: number) =>
    CATEGORIES.slice(from, to).map((c, i) =>
      line(
        c.name,
        sheets.map((s) => s[from + i] ?? 0),
      ),
    );
  return (
    <table className="y-table" aria-label="Final sheets">
      <thead>
        <tr>
          <td />
          {seats.map((s) => (
            <th
              key={s.seat}
              scope="col"
              style={{ '--seat': seatColor(s.seat) } as CSSProperties}
              data-won={winners.includes(s.seat) || undefined}
            >
              <span>{s.name}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows(0, UPPER)}
        {line('Bonus', sheets.map(bonus), 'sum')}
        {rows(UPPER, CATEGORIES.length)}
      </tbody>
      <tfoot>{line('Total', sheets.map(total), 'sum')}</tfoot>
    </table>
  );
}

export default function View({
  state,
  me,
  seats,
  result,
  move,
  myTurn,
  seq,
  daily,
}: ViewProps<typeof game>) {
  const { sheets, turn, dice, rolls, last } = state;
  const active = myTurn && !result;
  const canKeep = active && rolls > 0 && rolls < ROLLS;
  const [kept, setKept] = useDraft(seq, rolls > 0 && rolls < ROLLS ? state.kept : none());
  const [picked, setPicked] = useDraft<number | null>(seq, null);
  const [error, setError] = useDraft<string | null>(seq, null);
  const busy = useRef(false);

  const shown = result ? (me ?? result.winners[0] ?? 0) : (me ?? turn);
  const mine = active && shown === me;
  const sheet = sheets[shown];
  const offer = dice.length && shown === turn ? scores(dice) : null;
  const keepCount = kept.filter(Boolean).length;
  const canRoll = active && rolls < ROLLS && keepCount < DICE;
  const yatzy = dice.length > 0 && dice.every((d) => d === dice[0]);
  const left = ROLLS - rolls;

  const send = async (go: () => ReturnType<typeof move>) => {
    if (busy.current) return;
    busy.current = true;
    const out = await go();
    busy.current = false;
    if (!out.ok) setError(out.reason);
  };
  const roll = () =>
    canRoll &&
    send(() =>
      move(
        'roll',
        SLOTS.filter((i) => kept[i]),
      ),
    );
  const score = () => mine && picked !== null && send(() => move('score', CATEGORIES[picked].id));
  const toggle = (i: number) => {
    if (!canKeep) return;
    setKept(kept.map((k, j) => (j === i ? !k : k)));
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key === 'r' || e.key === 'R') roll();
    else if (e.key >= '1' && e.key <= '5') toggle(Number(e.key) - 1);
    else if (e.key === 'Escape') setPicked(null);
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, []);

  const name = (seat: number) => seats[seat].name;
  const others = seats.length > 1;
  const shared = seats.filter((s) => s.local).length > 1;
  const news = last
    ? `${name(last.seat)} scored ${last.points} in ${CATEGORIES[last.category].name}.`
    : null;
  const whose = (seat: number) => (name(seat) === 'You' ? 'Your' : `${name(seat)}'s`);

  let hint: string;
  if (error) hint = error;
  else if (result) hint = `${whose(shown)} final sheet`;
  else if (!active) hint = rolls === 0 && news ? news : `${name(turn)} is playing…`;
  else if (rolls === 0) {
    if (news && others) hint = news;
    else if (last && last.category === YATZY && last.points)
      hint = 'Yatzy! Roll for the next round.';
    else if (shared) hint = `${name(turn)}, roll the dice.`;
    else if (daily && !last) hint = "Today's dice are the same for everyone.";
    else hint = others ? 'Your turn. Roll the dice.' : 'Roll the dice to start the round.';
  } else if (yatzy && sheet[YATZY] === null) hint = 'Yatzy! Five of a kind.';
  else if (keepCount === DICE) hint = 'All dice kept. Pick a box to score.';
  else if (rolls === ROLLS) hint = 'No rolls left. Pick a box to score.';
  else hint = `${whose(turn)} turn. Tap dice to keep them.`;

  // Between turns, show the hand that was just scored, faded.
  const ghost = !dice.length && last && others && !result ? last.dice : null;

  const row = (c: number) => {
    const { name: label, short } = CATEGORIES[c];
    const done = sheet[c];
    const fresh = last && last.seat === shown && last.category === c;
    if (done !== null) {
      return (
        <div key={c} className="y-row" data-kind="done" data-fresh={fresh || undefined}>
          <span>{short}</span>
          <b>{done}</b>
        </div>
      );
    }
    const v = offer?.[c];
    if (v === undefined) {
      return (
        <div key={c} className="y-row" data-kind="idle">
          <span>{short}</span>
          <b aria-hidden="true">–</b>
        </div>
      );
    }
    if (!mine) {
      return (
        <div key={c} className="y-row" data-kind={v ? 'watch' : 'zero'}>
          <span>{short}</span>
          <b>{v ? `+${v}` : 0}</b>
        </div>
      );
    }
    return (
      <button
        key={c}
        type="button"
        className="y-row"
        data-kind={v ? 'open' : 'zero'}
        aria-pressed={picked === c}
        aria-label={`${label}, ${v} points`}
        onClick={() => setPicked(picked === c ? null : c)}
      >
        <span>{short}</span>
        <b>{v ? `+${v}` : 0}</b>
      </button>
    );
  };

  const have = upper(sheet);
  const preview = mine && picked !== null && picked < UPPER && offer ? offer[picked] : 0;
  const earned = bonus(sheet) > 0;
  const most = sheet.slice(0, UPPER).reduce<number>((a, v, c) => a + (v ?? (c + 1) * DICE), 0);
  const lost = most < BONUS_AT;
  const pct = (v: number) => `${Math.min(100, (v / BONUS_AT) * 100)}%`;

  return (
    <Board className="yatzy" style={{ '--seat': seatColor(shown) } as CSSProperties}>
      <Seats scores={sheets.map(total)} />

      <section className="y-tray" aria-label="Dice">
        {result ? (
          !others && (
            <div className="y-final">
              <b>{total(sheet)}</b>
              <span>points</span>
            </div>
          )
        ) : (
          <div className="y-dice" data-yatzy={yatzy || undefined}>
            {SLOTS.map((i) => {
              const up = canKeep ? kept[i] : !active && rolls > 1 && state.kept[i];
              const style = {
                '--i': i,
                '--tilt': `${up ? TILT[i] : dice.length ? REST[i] : 0}deg`,
              } as CSSProperties;
              if (!dice.length) {
                return ghost ? (
                  <span key={i} className="y-slot" data-ghost style={style}>
                    <Die value={ghost[i]} />
                  </span>
                ) : (
                  <span key={i} className="y-slot" style={style}>
                    <span className="y-empty" />
                  </span>
                );
              }
              const thrown = !state.kept[i];
              return (
                <span key={i} className="y-slot" data-up={up || undefined} style={style}>
                  <span
                    key={thrown ? seq : 'kept'}
                    className="y-tumble"
                    data-thrown={thrown || undefined}
                  >
                    <Die
                      value={dice[i]}
                      selected={canKeep ? kept[i] : undefined}
                      onClick={canKeep ? () => toggle(i) : undefined}
                    />
                  </span>
                </span>
              );
            })}
          </div>
        )}
        {!(result && others) && (
          <p className="y-hint" role="status" data-error={error ? true : undefined}>
            {hint}
          </p>
        )}
        {!result && (
          <div className="y-actions">
            <Button
              primary={mine && picked === null && canRoll}
              disabled={!canRoll}
              onClick={roll}
              aria-keyshortcuts="R"
            >
              <RollIcon />
              Roll <em>{left} left</em>
            </Button>
            {rolls > 0 && (
              <Button primary={picked !== null} disabled={!mine || picked === null} onClick={score}>
                {picked !== null && offer
                  ? `Score ${offer[picked]} in ${CATEGORIES[picked].short}`
                  : 'Pick a box'}
              </Button>
            )}
          </div>
        )}
      </section>

      {result && others ? (
        <Final sheets={sheets} seats={seats} winners={result.winners} />
      ) : (
        <section
          className="y-sheet"
          aria-label="Score sheet"
          data-final={result ? true : undefined}
        >
          <div>
            {CATEGORIES.slice(0, UPPER).map((_, c) => row(c))}
            <div
              className="y-bonus"
              data-earned={earned || undefined}
              data-lost={lost || undefined}
            >
              <div>
                <span>Bonus</span>
                <b>{earned ? `+${BONUS}` : lost ? 'Missed' : `${have} / ${BONUS_AT}`}</b>
              </div>
              <div
                className="y-bar"
                role="progressbar"
                aria-label={`Progress toward the ${BONUS} point bonus`}
                aria-valuemin={0}
                aria-valuemax={BONUS_AT}
                aria-valuenow={Math.min(have, BONUS_AT)}
              >
                {preview > 0 && <i data-preview style={{ width: pct(have + preview) }} />}
                {have > 0 && <i style={{ width: pct(have) }} />}
              </div>
              {!result && (
                <small>
                  Round {Math.min(filled(sheets[turn]) + 1, CATEGORIES.length)} of{' '}
                  {CATEGORIES.length}
                </small>
              )}
            </div>
          </div>
          <div>{CATEGORIES.slice(UPPER).map((_, c) => row(c + UPPER))}</div>
        </section>
      )}
    </Board>
  );
}
