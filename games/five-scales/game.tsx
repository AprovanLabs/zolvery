import type { CSSProperties, KeyboardEvent } from 'react';
import {
  Board,
  defineGame,
  Seats,
  SeatTag,
  Status,
  seatColor,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { leader, outcome, PRIZES, SCALES, type Scale, scores, settled, start, take } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Five Scales',
  description: 'Add the next weight to your side of a scale. The heavier side wins its prize.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    take(s, at: number, { seat }) {
      take(s, seat, at);
    },
  },
  end: outcome,
  bot: (s, { seat, strength, random }) => ['take', choose(s, seat, strength, random)],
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

const tint = (seat: number | null) =>
  (seat === null ? {} : { '--seat': seatColor(seat) }) as CSSProperties;
const pts = (n: number) => (n === 1 ? '1 point' : `${n} points`);

function Balance({
  pans,
  prize,
  left,
  done,
}: {
  pans: number[];
  prize: number;
  left: number;
  done: boolean;
}) {
  const right = 1 - left;
  const gap = pans[right] - pans[left];
  const tilt = Math.max(-1, Math.min(1, gap / 8));
  const lead = leader(pans);
  const pan = (seat: number, side: number) => (
    <span
      className="f-pan"
      data-lead={lead === seat || undefined}
      style={{ ...tint(seat), '--drop': tilt * side } as CSSProperties}
    >
      <b key={pans[seat]} className={pans[seat] ? 'z-bump' : undefined}>
        {pans[seat]}
      </b>
    </span>
  );
  return (
    <span className="f-balance" style={{ ...tint(lead), '--tilt': tilt } as CSSProperties}>
      <i className="f-beam" />
      <i className="f-post" />
      {pan(left, -1)}
      <span
        className="f-prize"
        data-won={(done && lead !== null) || undefined}
        data-void={(done && lead === null) || undefined}
      >
        {prize}
      </span>
      {pan(right, 1)}
    </span>
  );
}

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useDraft<number | null>(null);
  const { scales, turn, last } = state;
  const left = table.bottom;
  const right = 1 - left;
  const can = (i: number) => table.active && scales[i].queue.length > 0;
  const waiting = scales.reduce((n, sc) => n + sc.queue.length, 0);
  useKeepFocus(table.active && waiting);

  const play = (i: number) => {
    if (can(i)) send(() => move('take', i));
  };
  useKeys((k, e) => {
    const i = Number(k) - 1;
    if (!e.repeat && /^[1-5]$/.test(k) && i < SCALES && can(i)) {
      play(i);
      return true;
    }
  });
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const list = [...e.currentTarget.querySelectorAll('button')];
    list[list.indexOf(e.target as HTMLButtonElement) + by]?.focus();
  };

  const standing = (pans: number[], seat: number) => {
    const gap = pans[seat] - pans[1 - seat];
    if (!gap) return 'level';
    return gap > 0 ? `ahead by ${gap}` : `behind by ${-gap}`;
  };
  const verdict = (sc: Scale, i: number) => {
    const w = leader(sc.pans);
    return w === null ? 'Nobody scores.' : `${table.say(w, 'win', 'wins')} ${pts(PRIZES[i])}.`;
  };

  let news = '';
  if (last) {
    const sc = scales[last.at];
    const before = {
      queue: [last.weight, ...sc.queue],
      pans: sc.pans.map((p, s) => (s === last.seat ? p - last.weight : p)),
    };
    news = `${table.name(last.seat)} took ${last.weight}.`;
    if (settled(sc) && !settled(before)) news += ` ${verdict(sc, last.at)}`;
  }

  let hint: string;
  if (result)
    hint = result.forfeit !== undefined ? 'The match ended early.' : 'Every scale is decided.';
  else if (!table.active) hint = news ? `${news} ${table.waiting}` : table.waiting;
  else if (aim !== null && can(aim)) {
    const sc = scales[aim];
    const w = sc.queue[0];
    const after = {
      queue: sc.queue.slice(1),
      pans: sc.pans.map((p, s) => (s === turn ? p + w : p)),
    };
    const then = after.queue.length ? ` Leaves ${after.queue[0]} next.` : '';
    if (settled(sc)) hint = `Already decided.${then}`;
    else if (settled(after)) hint = `Take ${w}. ${verdict(after, aim)}`;
    else hint = `Take ${w} to be ${standing(after.pans, turn)}.${then}`;
  } else if (!last) hint = `${table.turnOf(turn)} Take the first weight at any scale.`;
  else hint = `${news} ${table.turnOf(turn)}`;

  return (
    <Board accent="sand" width={560} className="scales">
      <Seats scores={scores(state)} />
      <div className="f-board">
        <div className="f-head" aria-hidden="true">
          <div>
            <span>
              <SeatTag seat={left} />
            </span>
            <span>Prize</span>
            <span>
              <SeatTag seat={right} />
            </span>
          </div>
          <span>Weights</span>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div className="f-rows" role="group" aria-label="Scales" onKeyDown={onKey}>
          {scales.map((sc, i) => {
            const live = can(i);
            const done = settled(sc);
            const [next, ...rest] = sc.queue;
            const w = leader(sc.pans);
            const label =
              `Scale worth ${pts(PRIZES[i])}. ${table.name(left)} ${sc.pans[left]}, ${table.name(right)} ${sc.pans[right]}.` +
              (done
                ? ` ${w === null ? 'Nobody scores.' : `${table.say(w, 'win', 'wins')} it.`}`
                : '') +
              (next ? ` Take ${next}.${rest.length ? ` Then ${rest.join(', ')}.` : ''}` : '');
            const recent = last?.at === i && !result;
            return (
              <button
                key={i}
                type="button"
                className="f-row"
                data-at={i}
                data-live={live || undefined}
                data-done={done || undefined}
                data-last={recent || undefined}
                style={recent ? tint(last.seat) : undefined}
                aria-disabled={!live}
                aria-label={label}
                onClick={() => play(i)}
                onPointerMove={(e) => e.pointerType === 'mouse' && aim !== i && setAim(i)}
                onPointerLeave={() => setAim(null)}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAim(i)}
                onBlur={() => setAim(null)}
              >
                <Balance pans={sc.pans} prize={PRIZES[i]} left={left} done={done} />
                <span className="f-queue">
                  {next ? (
                    <>
                      <b key={sc.queue.length} className="f-next">
                        {next}
                      </b>
                      {rest.map((x, j) => (
                        <span key={rest.length - j}>{x}</span>
                      ))}
                    </>
                  ) : (
                    <em>
                      {w === null ? (
                        'Level'
                      ) : (
                        <>
                          <SeatTag seat={w} /> +{PRIZES[i]}
                        </>
                      )}
                    </em>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <Status className="f-hint" turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}
