import type { CSSProperties } from 'react';
import {
  Badge,
  Board,
  Button,
  Die,
  defineGame,
  Panel,
  Private,
  Row,
  Seats,
  SeatTag,
  Status,
  seatColor,
  TableBar,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import * as r from './rules';
import './style.css';

export const game = defineGame({
  name: "Liar's Dice",
  description: 'Bid on how many dice of one face are hidden at the table, or call a bluff.',
  seats: [1, 5],
  settings: {
    dice: {
      type: 'choice',
      label: 'Dice each',
      options: [
        { value: '5', label: '5 dice' },
        { value: '3', label: '3 dice, a quick game' },
      ],
      default: '5',
    },
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ seats, settings, random, daily }) =>
    r.start(seats, daily ? r.DAILY_DICE : Number(settings.dice), random),
  turn: r.acting,
  moves: {
    bid: (s, b: [number, number], { seat, random }) => r.bid(s, seat, b, random),
    call: (s, _, { seat, random }) => r.call(s, seat, random),
    next: (s, _, { seat, random }) => r.next(s, seat, random),
  },
  view: r.see,
  end: r.outcome,
  bot: (v, { seat, strength, random }) => {
    if (v.shown) return ['next'];
    const c = r.choose(v, seat, strength, random);
    return c ? ['bid', c] : ['call'];
  },
  boards: {
    today: {
      title: "Today's table",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => r.soloScore(s),
    },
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

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
const say = (count: number, face: number) =>
  `${count} ${count === 1 ? WORDS[face] : face === 6 ? 'sixes' : `${WORDS[face]}s`}`;
const RIVALS = ['You', 'Ada', 'Bo'];

function Cup() {
  return (
    <svg
      className="l-cup"
      viewBox="0 0 48 48"
      aria-hidden="true"
      fill="var(--z-soft)"
      stroke="var(--z-ink)"
      strokeWidth={2.8}
      strokeLinejoin="round"
    >
      <path d="M14 8h20l7 32H7z" />
      <path d="M11 28h26" fill="none" />
    </svg>
  );
}

export default function View({ state: v, me, result, move, myTurn, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const name = (i: number) => (v.solo ? RIVALS[i] : table.name(i));
  const verb = (i: number, one: string, other: string) =>
    `${name(i)} ${name(i) === 'You' ? one : other}`;

  // In a game alone the rivals answer at once, so their moves are shown one by one.
  const steps = v.solo ? [...v.bids, ...(v.shown ? [{ seat: v.shown.caller }] : [])] : [];
  const pace = usePace(steps, v.round, 800);
  const busy = pace.busy;
  const bids = v.solo ? v.bids.slice(0, pace.shown) : v.bids;
  const now = r.top({ bids });
  const shown = busy ? null : v.shown;
  const live = myTurn && !result && !busy;
  const bidding = live && !shown;
  useKeepFocus(live && `${seq}`);

  const left = v.shown && busy ? v.shown.dice.map((d) => d.length) : v.left;
  const mine = v.shown && busy && me !== null ? v.shown.dice[me] : v.dice;
  const all = r.sum(left);
  const open = r.FACES.filter((f) => r.least(now, f) <= all);

  const first = now
    ? (open.find((f) => f === now.face) ?? open[0] ?? 6)
    : r.FACES.reduce((a, b) => (r.countOf(mine, b) >= r.countOf(mine, a) ? b : a));
  const [draft, setDraft] = useDraft<[number, number] | null>(null);
  const [count, face] = draft ?? [
    now ? r.least(now, first) : Math.max(1, Math.min(all, Math.floor(all / 5))),
    first,
  ];
  const low = r.least(now, face);
  const setCount = (n: number) => setDraft([Math.max(low, Math.min(all, n)), face]);
  const setFace = (f: number) => {
    if (open.includes(f)) setDraft([Math.max(r.least(now, f), count), f]);
  };
  const canBid = bidding && open.length > 0;
  const bid = () => canBid && send(() => move('bid', [count, face]));
  const call = () => bidding && now && send(() => move('call'));
  const next = () => live && shown && send(() => move('next'));

  useKeys((k, e) => {
    if (!live) return;
    if (shown) {
      if (k !== 'Enter' || e.repeat) return;
      next();
      return true;
    }
    if (/^[2-6]$/.test(k)) setFace(Number(k));
    else if ((k === '+' || k === '=') && canBid) setCount(count + 1);
    else if (k === '-' && canBid) setCount(count - 1);
    else if (e.repeat) return;
    else if (k === 'Enter' || k.toLowerCase() === 'b') bid();
    else if (k.toLowerCase() === 'l' && now) call();
    else return;
    return true;
  });

  const lastBy = (i: number) => [...bids].reverse().find((b) => b.seat === i);
  const notes = left.map((n, i) => {
    if (shown?.loser === i) return n ? '−1 die' : 'Out';
    if (!n) return 'Out';
    const b = lastBy(i);
    return b ? `${b.count} × ${b.face}` : '–';
  });
  const turn = busy ? (pace.next !== null ? [pace.next] : []) : shown && !result ? [] : undefined;

  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (busy) hint = `${name(pace.next ?? now?.seat ?? 1)} is thinking…`;
  else if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (shown) {
    const gone = !v.left[shown.loser];
    hint = `There ${shown.found === 1 ? 'was' : 'were'} ${shown.found}. ${gone ? `${verb(shown.loser, 'are', 'is')} out.` : `${verb(shown.loser, 'lose', 'loses')} a die.`}`;
    if (me !== null && (shown.loser === me || shown.caller === me || shown.bid.seat === me))
      tone = shown.loser === me ? 'bad' : 'good';
  } else if (bidding) {
    if (!now) hint = 'Open with a bid. Ones count as any face.';
    else if (!canBid) hint = 'No higher bid is left.';
    else hint = `${name(now.seat)} bid ${say(now.count, now.face)}. Raise or call?`;
  } else if (me !== null && !v.left[me]) hint = `You're out. ${name(v.turn)} is bidding…`;
  else hint = `${name(v.turn)} is bidding…`;

  const focus = canBid ? face : now?.face;
  const held = focus ? r.countOf(mine, focus) : 0;

  return (
    <Board accent="stone" width={520} className="liar">
      {v.solo ? (
        <ul
          className="z-seats"
          data-compact
          aria-label="Dice left"
          style={{ '--z-cols': 3 } as CSSProperties}
        >
          {left.map((n, i) => (
            <li
              key={i}
              className="z-seat"
              aria-current={(turn ?? (result ? (v.left[0] ? [0] : []) : [v.turn])).includes(i)}
              style={{ '--z-seat': seatColor(i) } as CSSProperties}
            >
              <span className="z-seat-name">{name(i)}</span>
              <span className="z-seat-score">{n}</span>
              <small className="z-seat-note">{notes[i]}</small>
            </li>
          ))}
        </ul>
      ) : (
        <Seats compact scores={left} notes={notes} turn={turn} label="Dice left" />
      )}
      <TableBar>
        <span>Round {v.round}</span>
        <span>{all} dice in play</span>
      </TableBar>

      <Panel className="l-table">
        {shown ? (
          <>
            <div className="l-claim">
              <span>
                {verb(shown.caller, 'called', 'called')}{' '}
                {shown.bid.seat === me ? 'your' : `${name(shown.bid.seat)}'s`} bluff
              </span>
              <div
                className="l-big"
                role="img"
                aria-label={`Bid ${say(shown.bid.count, shown.bid.face)}, found ${shown.found}`}
              >
                <b>{shown.bid.count} ×</b>
                <Die value={shown.bid.face} />
                <Badge tone={shown.found >= shown.bid.count ? 'good' : 'bad'}>
                  Found {shown.found}
                </Badge>
              </div>
            </div>
            <ul className="l-reveal" aria-label="Everyone's dice">
              {shown.dice.map((d, i) =>
                d.length ? (
                  <li key={i}>
                    <SeatTag seat={i}>{name(i)}</SeatTag>
                    <span className="l-row">
                      {d.map((x, k) => (
                        <Die
                          key={k}
                          value={x}
                          className={r.counts(x, shown.bid.face) ? 'l-hit' : 'l-miss'}
                        />
                      ))}
                    </span>
                    <b>{r.countOf(d, shown.bid.face)}</b>
                  </li>
                ) : null,
              )}
            </ul>
          </>
        ) : (
          <div className="l-claim" key={bids.length}>
            {now ? (
              <>
                <span>
                  <SeatTag seat={now.seat}>{name(now.seat)}</SeatTag> bid
                </span>
                <div
                  className="l-big z-bump"
                  role="img"
                  aria-label={`Current bid: ${say(now.count, now.face)}`}
                >
                  <b>{now.count} ×</b>
                  <Die value={now.face} />
                </div>
              </>
            ) : (
              <>
                <span>No bids yet</span>
                <div className="l-big">
                  <Cup />
                </div>
              </>
            )}
          </div>
        )}
      </Panel>

      {!shown && me !== null && mine.length > 0 && (
        <Private label="Your dice" aside={focus ? `You hold ${held}` : undefined}>
          <div className="l-row l-mine">
            {mine.map((x, k) => (
              <Die
                key={`${v.round}:${k}`}
                value={x}
                roll={v.round}
                className={focus && r.counts(x, focus) ? 'l-hit' : undefined}
              />
            ))}
          </div>
        </Private>
      )}

      <Status turn={live && !shown && me} tone={tone}>
        {hint}
      </Status>

      {shown && !result && (
        <Row className="l-acts">
          {live ? (
            <Button primary onClick={next}>
              Next round
            </Button>
          ) : (
            <span className="z-muted">Waiting for the others…</span>
          )}
        </Row>
      )}

      {!shown && !result && me !== null && mine.length > 0 && (
        <div className="l-controls">
          <div className="l-picker">
            <div className="l-count">
              <Button
                aria-label="Fewer dice"
                disabled={!canBid || count <= low}
                onClick={() => setCount(count - 1)}
              >
                −
              </Button>
              <b aria-hidden="true">{canBid ? count : '–'}</b>
              <Button
                aria-label="More dice"
                disabled={!canBid || count >= all}
                onClick={() => setCount(count + 1)}
              >
                +
              </Button>
            </div>
            <fieldset className="l-faces" aria-label="Face to bid">
              {r.FACES.map((f) => (
                <Die
                  key={f}
                  value={f}
                  selected={canBid && f === face}
                  disabled={!canBid || !open.includes(f)}
                  onClick={() => setFace(f)}
                />
              ))}
            </fieldset>
          </div>
          <Row className="l-acts">
            <Button primary={canBid} disabled={!canBid} onClick={bid}>
              {canBid ? `Bid ${say(count, face)}` : 'Bid'}
            </Button>
            <Button primary={bidding && !canBid} disabled={!bidding || !now} onClick={call}>
              Call bluff
            </Button>
          </Row>
        </div>
      )}
    </Board>
  );
}
