import {
  Board,
  Button,
  Controls,
  defineGame,
  Figure,
  type FigureName,
  refuse,
  Scorecard,
  Stat,
  Stats,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  chance,
  GOODS,
  HIGH,
  LOTS,
  LOW,
  type Lot,
  openSale,
  possible,
  profit,
  RIVALS,
  tellText,
  wisest,
} from './sale';
import './style.css';

interface State {
  lots: Lot[];
  at: number;
  /** The price chosen for each finished lot. */
  bids: number[];
}
interface Seen {
  at: number;
  pool: number[];
  lot: Omit<Lot, 'limit'>;
  done: (Lot & { bid: number })[];
}

const total = (s: State) => s.bids.reduce((n, b, i) => n + profit(s.lots[i], b), 0);
const PRICES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => HIGH - i);

export const game = defineGame({
  name: 'Going Cheap',
  description: 'Prices keep falling. Hold out for a bargain, unless a rival buys first.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random }): State => ({ lots: openSale(random), at: 0, bids: [] }),
  moves: {
    buy(s, price: number) {
      if (s.bids.length > s.at) refuse('This lot is sold');
      if (!Number.isInteger(price) || price < LOW || price > HIGH)
        refuse(`Choose a price from ${LOW} to ${HIGH}`);
      s.bids.push(price);
    },
    next(s) {
      if (s.bids.length <= s.at) refuse('Choose a price first');
      if (s.at >= LOTS - 1) refuse('That was the last lot');
      s.at++;
    },
  },
  view(s): Seen {
    const { limit: _, ...lot } = s.lots[s.at];
    return {
      at: s.at,
      pool: s.lots.map((l) => l.limit).sort((a, b) => b - a),
      lot,
      done: s.bids.map((bid, i) => ({ ...s.lots[i], bid })),
    };
  },
  end(s) {
    if (s.bids.length < LOTS) return null;
    const marks = s.bids.map((b, i) => (b > s.lots[i].limit ? '●' : '○')).join('');
    return { winners: [0], label: `Made ${total(s)} profit ${marks}` };
  },
  bot(v, { random, strength }) {
    if (v.done.length > v.at) return ['next'];
    const o = possible(
      v.lot.tell,
      v.pool,
      v.done.map((d) => d.limit),
    );
    if (strength === 'easy') return ['buy', random.int(LOW + 2, HIGH)];
    return ['buy', wisest(o, v.lot.worth)];
  },
  boards: {
    today: {
      title: "Today's profit",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s),
    },
  },
});

const art = (good: number, size: number) => (
  <Figure name={GOODS[good][1] as FigureName} size={size} color="var(--z-accent)" />
);

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [bid, setBid] = useDraft(0);
  useKeepFocus(live && seq);

  const sum = s.done.reduce((n, d) => n + profit(d, d.bid), 0);
  const done = s.done[s.at];
  const lot = s.lot;
  const choosing = live && !done;
  const seen = s.done.slice(0, s.at).map((d) => d.limit);
  const maybe = possible(lot.tell, s.pool, seen);
  // No lower price can win.
  const floor = maybe[maybe.length - 1] + 1;
  const rival = RIVALS[lot.rival];
  const [name] = GOODS[lot.good];

  const buy = () => choosing && bid > 0 && send(() => move('buy', bid));
  const next = () => send(() => move('next'));
  useKeys(
    live
      ? (k) => {
          if (k === 'Enter') {
            if (!choosing) next();
            else if (bid) buy();
            else return;
            return true;
          }
          if (!choosing) return;
          if (k !== 'ArrowDown' && k !== 'ArrowUp') return;
          const p = bid ? Math.max(floor, Math.min(HIGH, bid + (k === 'ArrowUp' ? 1 : -1))) : HIGH;
          setBid(p);
          document.querySelector<HTMLElement>(`[data-price="${p}"]`)?.focus();
          return true;
        }
      : undefined,
  );

  if (result) {
    const perfect = s.done.reduce((n, d) => n + d.worth - d.limit - 1, 0);
    return (
      <Board accent="clay" width={440} className="cheap">
        <Stats>
          <Stat label="Profit" value={sum} big tone="accent" />
          <Stat label="Won" value={`${s.done.filter((d) => d.bid > d.limit).length}/${LOTS}`} />
        </Stats>
        <Scorecard
          columns={['You', 'Rival', 'Profit']}
          rows={s.done.map((d) => ({
            label: (
              <span className="c-row">
                {art(d.good, 24)}
                {GOODS[d.good][0]}
              </span>
            ),
            name: GOODS[d.good][0],
            value: [d.bid, d.limit, d.bid > d.limit ? `+${profit(d, d.bid)}` : '–'],
            tone: d.bid === d.limit + 1 ? 'good' : undefined,
          }))}
        />
        <Controls
          status={
            sum === perfect
              ? 'A perfect day. Every lot went one coin above the rival.'
              : `Buying each lot one coin above the rival would have made ${perfect}.`
          }
          tone={sum === perfect ? 'good' : undefined}
        />
      </Board>
    );
  }

  const won = done && done.bid > done.limit;
  let status = '';
  if (done) {
    if (!won) status = `${rival} bought it at ${done.limit}.`;
    else if (done.bid === done.limit + 1)
      status = `Just in time! ${rival} would have paid ${done.limit}. +${profit(done, done.bid)}`;
    else
      status = `Yours for ${done.bid}. ${rival} would have paid ${done.limit}. +${profit(done, done.bid)}`;
  } else if (choosing) {
    if (!bid) status = 'Choose the price where you’ll buy.';
    else {
      const wins = maybe.filter((v) => v < bid).length;
      const c = chance(maybe, bid);
      status =
        c === 1
          ? `Safe: ${bid} beats ${rival} for sure.`
          : c === 0
            ? `${rival} will always buy before ${bid}.`
            : `You win ${wins} ${wins === 1 ? 'time' : 'times'} in ${maybe.length}.`;
    }
  }

  return (
    <Board accent="clay" width={440} className="cheap">
      <Stats>
        <Stat label="Lot" value={`${s.at + 1}/${LOTS}`} />
        <Stat label="Profit" value={sum} />
      </Stats>
      <div className="c-pool">
        <span id="c-pool">What today’s rivals will pay</span>
        <ol aria-labelledby="c-pool">
          {s.pool.map((v) => {
            const gone = seen.includes(v);
            const now = done ? v === done.limit : maybe.includes(v);
            return (
              <li
                key={v}
                data-gone={gone || undefined}
                data-now={now || undefined}
                aria-label={`${v}${gone ? ', gone' : now ? `, ${done ? 'this rival' : 'possible'}` : ''}`}
              >
                {v}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="c-lot" key={s.at}>
        <div className="c-card">
          {art(lot.good, 72)}
          <h2>{name}</h2>
          <p className="c-worth">
            Worth <b>{lot.worth}</b>
          </p>
          <p className="c-rival">
            <b>{rival}</b> {maybe.length === 1 && !done ? `pays ${maybe[0]}` : tellText(lot.tell)}
          </p>
        </div>
        <fieldset className="c-ladder" aria-label="Prices">
          {PRICES.map((p) => {
            const mine = done ? done.bid === p : bid === p;
            const theirs = done ? done.limit === p : maybe.includes(p);
            const past = done ? p < Math.max(done.bid, done.limit) && !mine && !theirs : p < floor;
            return (
              <button
                key={p}
                type="button"
                className="c-rung"
                data-price={p}
                data-mine={mine || undefined}
                data-theirs={theirs || undefined}
                data-end={done && mine ? (won ? 'won' : 'lost') : undefined}
                data-past={past || undefined}
                aria-pressed={choosing ? mine : undefined}
                aria-label={`Buy at ${p} for ${lot.worth - p} profit${theirs ? (done ? `, ${rival}'s price` : `, ${rival} might buy here`) : ''}`}
                disabled={!choosing || p < floor}
                onClick={() => setBid(p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && bid === p) {
                    e.preventDefault();
                    if (!e.repeat) buy();
                  }
                }}
              >
                <b>{p}</b>
                <span className="c-mark">{theirs ? (done ? rival : `${rival}?`) : ''}</span>
                <span className="c-gain">
                  {mine && !done ? 'You ' : ''}+{lot.worth - p}
                </span>
              </button>
            );
          })}
        </fieldset>
      </div>
      <Controls status={status} tone={done ? (won ? 'good' : 'bad') : undefined}>
        {choosing && (
          <Button primary disabled={!bid} onClick={buy}>
            {bid ? `Buy for ${bid}` : 'Buy'}
          </Button>
        )}
        {live && done && (
          <Button primary onClick={next}>
            Next lot
          </Button>
        )}
      </Controls>
    </Board>
  );
}
