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
  type Strength,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { Face, Gift } from './art';
import {
  after,
  cheer,
  eager,
  hand,
  KINDS,
  LIKE,
  LOVE,
  LOVES,
  NAMES,
  type Party,
  read,
  worth,
} from './party';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles regift-parade` makes these parties.
export const parties = puzzleBank(bank);

interface State extends Party {
  best: number[];
  picks: number[];
  done: boolean;
}
type Seen = Omit<State, 'best'> & { best: number[] | null };

export const game = defineGame({
  name: 'Regift Parade',
  description: 'Hand out presents to guests too polite to refuse, who pass their old one along.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 400 },
  setup({ settings, random, daily, day }): State {
    const p = read(
      parties.pick(daily ? 'medium' : (settings.level as Strength), random, daily ? day : null),
    );
    const kinds = random.shuffle(KINDS.map((_, i) => i));
    const names = random.shuffle(NAMES.map((_, i) => i));
    return {
      guests: p.guests.map((x, i) => ({
        name: names[i],
        love: kinds[x.love],
        like: kinds[x.like],
      })),
      gifts: p.gifts.map((k) => kinds[k]),
      best: p.best,
      picks: [],
      done: false,
    };
  },
  moves: {
    give(s, seat: number) {
      if (!Number.isInteger(seat) || seat < 0 || seat >= s.guests.length) refuse('Pick a guest');
      if (s.picks.length >= s.gifts.length) refuse('Every present is given');
      s.picks.push(seat);
    },
    undo(s) {
      if (!s.picks.length) refuse('Nothing to undo');
      s.picks.pop();
    },
    clear(s) {
      if (!s.picks.length) refuse('Nothing to undo');
      s.picks = [];
    },
    finish(s) {
      if (s.picks.length < s.gifts.length) refuse('Hand out every present first');
      s.done = true;
    },
  },
  view: (s): Seen => ({ ...s, best: s.done ? s.best : null }),
  end(s) {
    if (!s.done) return null;
    const { held, score } = after(s, s.picks);
    const top = after(s, s.best).score;
    const marks = held
      .map((x, i) => (worth(s, i, x) === LOVE ? '♥' : worth(s, i, x) === LIKE ? '♡' : '·'))
      .join('');
    return {
      winners: score >= top * 0.7 ? [0] : [],
      label: `${score} cheer ${marks}${score === top ? ' a perfect party' : ''}`,
    };
  },
  bot(v) {
    if (v.picks.length >= v.gifts.length) return ['finish'];
    return ['give', eager(v, after(v, v.picks).held, v.picks.length)];
  },
  boards: {
    today: {
      title: "Today's cheer",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => after(s, s.picks).score,
    },
  },
});

const feel = (n: number) => (n === LOVE ? 'love' : n === LIKE ? 'like' : n ? 'meh' : 'none');
const FEELS: Record<string, string> = { love: 'loves it', like: 'likes it', meh: 'shrugs' };

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [held, setHeld] = useDraft(-1);
  const [aim, setAim] = useState(-1);
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  useKeepFocus(live && seq);

  const picks = s.best && look === 'best' ? s.best : s.picks;
  const now = after(s, picks);
  const t = picks.length;
  const over = t >= s.gifts.length;
  const giving = live && !over;
  const focus = giving ? (held >= 0 ? held : aim) : -1;
  const next = focus >= 0 ? hand(now.held, t, focus) : null;
  const shown = next ? next.held : now.held;
  const name = (i: number) => NAMES[s.guests[i].name];
  const what = (gift: number) => KINDS[s.gifts[gift]].toLowerCase();

  const give = (i: number) => {
    setAim(-1);
    send(() => move('give', i));
  };
  const undo = () => live && t > 0 && send(() => move('undo'));
  const finish = () => send(() => move('finish'));
  useKeys(
    live
      ? (k) => {
          const i = Number(k) - 1;
          if (k === 'Backspace' || k === 'u' || k === 'z') undo();
          else if (k === 'Escape' && held >= 0) setHeld(-1);
          else if (giving && /^[1-9]$/.test(k) && i < s.guests.length)
            i === held ? give(i) : setHeld(i);
          else if (k === 'Enter' && giving && held >= 0) give(held);
          else if (k === 'Enter' && over) finish();
          else return;
          return true;
        }
      : undefined,
  );

  let status = '';
  let tone: 'good' | undefined;
  if (s.best) {
    const mine = after(s, s.picks).score;
    const top = after(s, s.best).score;
    status = mine === top ? 'The happiest party possible!' : `The best party reached ${top} cheer.`;
    if (mine === top) tone = 'good';
  } else if (live) {
    if (over) status = 'All presents given. Finish or undo.';
    else if (next) {
      const d = cheer(s, next.held) - now.score;
      status = `${d >= 0 ? '+' : '−'}${Math.abs(d)} cheer${next.out >= 0 ? `, and the ${what(next.out)} ${what(next.out) === 'socks' ? 'land' : 'lands'} in the spare box` : ''}.`;
    } else if (!t) status = 'Pick a guest. Later presents push this one down the row.';
    else status = `Pick someone for the ${what(t)}.`;
  }

  const gain = next ? cheer(s, next.held) : now.score;
  const last = now.gone[now.gone.length - 1];

  return (
    <Board accent="rose" width={460} className="regift">
      <Stats>
        <Stat
          label={look === 'best' && s.best ? 'Best cheer' : 'Cheer'}
          value={gain}
          figure="heart"
        />
        <Stat label="Presents left" value={s.gifts.length - t} />
      </Stats>
      {!s.best && (
        <ol className="r-queue" aria-label="Presents to give">
          {over && <li className="r-empty">No presents left</li>}
          {s.gifts.slice(t).map((k, i) => (
            <li
              key={t + i}
              data-now={i === 0 || undefined}
              aria-label={`${i ? 'Later' : 'Now'}: ${KINDS[k]}`}
            >
              <Gift kind={k} />
              {i === 0 && <b>{KINDS[k]}</b>}
            </li>
          ))}
        </ol>
      )}
      <ol className="r-row" aria-label="Guests">
        {s.guests.map((x, i) => {
          const gift = shown[i];
          const n = worth(s, i, gift);
          const moved = next ? gift !== now.held[i] : false;
          const body = (
            <>
              <Face who={x.name} mood={n} />
              <span className="r-who">
                <b>{name(i)}</b>
                <span className="r-taste">
                  {[x.love, x.like].map((k, j) => (
                    <span
                      key={k}
                      data-feel={j ? 'like' : 'love'}
                      data-match={(giving && s.gifts[t] === k) || undefined}
                    >
                      <Gift kind={k} />
                      <i>{j ? '♡' : '♥'}</i>
                      {j ? LIKE : LOVE}
                    </span>
                  ))}
                </span>
              </span>
              <span
                className="r-held"
                data-feel={feel(n)}
                data-moved={moved || undefined}
                key={`${gift}`}
              >
                {gift >= 0 ? (
                  <>
                    <Gift kind={s.gifts[gift]} />
                    <b>{n}</b>
                  </>
                ) : null}
              </span>
            </>
          );
          const label = `${name(i)} loves ${LOVES[x.love]}, likes ${LOVES[x.like]}. ${gift >= 0 ? `Holds ${what(gift)}, ${FEELS[feel(n)]}, ${n}` : 'Empty hands'}`;
          return (
            <li key={i} data-pass={(next && i > focus && moved) || undefined}>
              {giving ? (
                <button
                  type="button"
                  className="r-guest"
                  aria-label={label}
                  aria-pressed={held === i}
                  onClick={() => (held === i ? give(i) : setHeld(i))}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setAim(i)}
                  onPointerLeave={() => setAim(-1)}
                >
                  {body}
                </button>
              ) : (
                <div className="r-guest" role="img" aria-label={label}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="r-spare">
        <span>↓ Spare box</span>
        {now.gone.map((x) => (
          <Gift key={x} kind={s.gifts[x]} />
        ))}
        {next && next.out >= 0 && (
          <span className="r-falling">
            <Gift kind={s.gifts[next.out]} />
          </span>
        )}
        {last === undefined && !(next && next.out >= 0) && (
          <small>for presents pushed off the end</small>
        )}
      </div>
      {s.best && (
        <Choice
          label="Show"
          value={look}
          onChange={setLook}
          options={[
            { value: 'mine', label: 'Your party' },
            { value: 'best', label: 'Best party' },
          ]}
        />
      )}
      <Controls status={status} tone={tone}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!t} onClick={undo} />
            <ToolButton tool="reset" disabled={!t} onClick={() => send(() => move('clear'))} />
            {over ? (
              <Button primary onClick={finish}>
                Finish with {now.score}
              </Button>
            ) : (
              <Button primary disabled={held < 0} onClick={() => give(held)}>
                {held >= 0 ? `Give to ${name(held)}` : 'Give'}
              </Button>
            )}
          </>
        )}
      </Controls>
    </Board>
  );
}
