import {
  Board,
  Button,
  countOf,
  defineGame,
  Figure,
  Row,
  Seats,
  Status,
  TableBar,
  Tile,
  Token,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  act,
  affords,
  type Errand,
  extraOf,
  fillable,
  GOODS,
  type Goods,
  isFree,
  type News,
  ORDERS,
  outcome,
  over,
  ROUNDS,
  RUNNERS,
  type State,
  scores,
  start,
  total,
  turnOf,
  worth,
  yieldOf,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Two Errands',
  description: 'Send two runners to the market each round and fill orders before your rivals do.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => (over(s) ? [] : turnOf(s)),
  moves: {
    run(s, e: Errand, { random }) {
      act(s, e, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['run', choose(s, strength, random)],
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

const NAMES = [
  ['apple', 'apples'],
  ['fish', 'fish'],
  ['mushroom', 'mushrooms'],
];
const PAINT = ['var(--z-bad)', '#b9c6d6', 'var(--z-wood)'];

const say = (g: Goods) =>
  g.flatMap((n, k) => (n ? [countOf(n, NAMES[k][0], NAMES[k][1])] : [])).join(' and ') || 'nothing';

function tell(e: News) {
  return e.order ? `Filled an order for ${countOf(worth(e.order))}.` : `Took ${say(e.got)}.`;
}

function Good({ k, state }: { k: number; state?: 'need' | 'extra' }) {
  return (
    <span className="te-good" data-state={state}>
      <Figure name={GOODS[k]} color={PAINT[k]} />
    </span>
  );
}

/** Each good drawn once. Those beyond `have` are faded. */
function Pile({ g, have, extra = -1 }: { g: Goods; have?: Goods; extra?: number }) {
  return (
    <span className="te-pile">
      {g.flatMap((n, k) =>
        Array.from({ length: n }, (_, i) => (
          <Good
            key={`${k}.${i}`}
            k={k}
            state={have && i >= have[k] ? 'need' : k === extra && i === n - 1 ? 'extra' : undefined}
          />
        )),
      )}
    </span>
  );
}

/** How many of each good. Goods about to arrive are added and marked. */
function Counts({ g, more }: { g: Goods; more?: Goods }) {
  const all = g.map((n, k) => n + (more?.[k] ?? 0));
  return (
    <span className="te-counts" role="img" aria-label={`Holding ${say(all)}`}>
      {all.map((n, k) => (
        <span key={k} data-none={!n || undefined}>
          <Good k={k} />
          <span key={n} className="z-bump" data-more={!!more?.[k] || undefined}>
            {n}
          </span>
        </span>
      ))}
    </span>
  );
}

export default function View({ state: s, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const n = s.players.length;
  const beat = useBeat<State>(s, (was, now) => {
    const e = now.last;
    if (!e) return null;
    const fresh = now.round > was.round && !over(now);
    if (e.by === me && !table.shared)
      return fresh ? { text: `Round ${now.round + 1} begins.`, hold: false } : null;
    return { by: e.by, text: tell(e), hold: !!e.order || fresh };
  });

  const live = table.active && !beat.busy;
  const [error, setError] = useDraft('');
  const [draft, setDraft] = useDraft<number | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pick = live ? draft : null;
  useKeepFocus(live && `${seq}:${pick}`);

  const who = table.shared || me === null ? turnOf(s) : me;
  const bag = s.players[who].bag;
  const gain = pick === null ? undefined : yieldOf(s.stalls[pick]);
  const have = gain ? bag.map((b, k) => b + gain[k]) : bag;
  const options = pick === null ? [] : fillable(s, pick);

  const run = (stall: number, order: number) => send(() => move('run', { stall, order }));
  const visit = (i: number) => {
    if (!live || !isFree(s.stalls[i])) return;
    if (i === pick) setDraft(null);
    else if (fillable(s, i).length) setDraft(i);
    else run(i, -1);
  };

  useKeys(
    live
      ? (key, e) => {
          if (e.repeat) return;
          const i = Number(key) - 1;
          if (key.length === 1 && i >= 0 && i < s.stalls.length) {
            visit(i);
            return true;
          }
          if (pick === null) return;
          const j = 'abcd'.indexOf(key.toLowerCase());
          if (key.length === 1 && j >= 0 && options.includes(j)) {
            run(pick, j);
            return true;
          }
          if (key === 'k' || key === 'K') {
            run(pick, -1);
            return true;
          }
          if (key === 'Escape') {
            setDraft(null);
            return true;
          }
        }
      : undefined,
  );

  const ended = over(s);
  const last = s.last;
  const left = RUNNERS - Math.floor(s.step / n);
  let hint: string;
  if (result) hint = ended ? 'The market is closed.' : 'The match ended early.';
  else if (!live) hint = last ? tell(last) : table.waiting;
  else if (pick !== null) hint = 'Fill an order, or keep your goods.';
  else if (s.round === ROUNDS - 1 && left === 1) hint = 'Last errand. Choose a stall.';
  else
    hint =
      left === RUNNERS
        ? 'Choose a stall for your first errand.'
        : 'Choose a stall for your second errand.';

  const upcoming = ORDERS[s.next];

  return (
    <Board accent="stone" width={480} className="te">
      <Seats scores={scores(s)} notes={s.players.map((p) => <Counts g={p.bag} />)} beat={beat} />
      <TableBar>
        <span>{ended ? 'Final scores' : `Round ${s.round + 1} of ${ROUNDS}`}</span>
        {!ended && (
          <span
            className="te-next"
            role="img"
            aria-label={`Next order: ${say(upcoming.cost)} for ${countOf(upcoming.points)}`}
          >
            Next <Pile g={upcoming.cost} /> <b>{upcoming.points}</b>
          </span>
        )}
      </TableBar>
      <Row columns={2} className="te-orders">
        {s.orders.map((o, j) => {
          const { cost, points } = ORDERS[o.id];
          const can = options.includes(j);
          const ready = !ended && affords(have, cost);
          const missing = total(cost.map((c, k) => Math.max(0, c - have[k])));
          return (
            <Tile
              key={`${j}.${o.id}`}
              className={`te-order${last?.slot === j ? ' z-appear' : ''}${pick !== null && !can ? ' te-off' : ''}`}
              tone={can ? 'good' : undefined}
              onClick={can ? () => run(pick!, j) : undefined}
              label={`${can ? 'Fill order' : 'Order'}: ${say(cost)} for ${countOf(worth(o))}${
                ended || can ? '' : ready ? ', ready' : `, ${missing} missing`
              }`}
              caption={
                <span className="te-worth">
                  {points}
                  {o.tip > 0 && <small>+{o.tip}</small>}
                </span>
              }
            >
              <Pile g={cost} have={ended ? undefined : have} />
            </Tile>
          );
        })}
      </Row>
      <Status
        error={!!error}
        tone={pick !== null ? 'hold' : undefined}
        turn={live ? turnOf(s) : !result && last ? last.by : null}
        beat={pick !== null ? undefined : beat}
        className="te-status"
      >
        {error || hint}
      </Status>
      <Row columns={3} className="te-stalls">
        {s.stalls.map((st, i) => {
          const free = isFree(st);
          const g = yieldOf(st);
          const best =
            live && free && pick === null
              ? Math.max(0, ...fillable(s, i).map((j) => worth(s.orders[j])))
              : 0;
          const recent = last?.stall === i && s.step > 0;
          return (
            <Tile
              key={i}
              className={`te-stall${free && !ended ? '' : ' te-full'}${recent ? ' te-last' : ''}`}
              selected={live && free ? pick === i : undefined}
              onClick={live && free ? () => visit(i) : undefined}
              label={`Stall ${i + 1}: ${say(g)}${st.extra ? ', one extra' : ''}${
                free ? '' : ', full'
              }${best ? `, fills an order for up to ${countOf(best)}` : ''}`}
              caption={
                <span className="te-room">
                  {Array.from({ length: st.room }, (_, r) =>
                    st.at[r] !== undefined ? (
                      <span key={r} className="z-appear">
                        <Token seat={st.at[r]} marked size={18} />
                      </span>
                    ) : pick === i && r === st.at.length ? (
                      <Token key={r} seat={turnOf(s)} marked size={18} />
                    ) : (
                      <i key={r} />
                    ),
                  )}
                  {best > 0 && <span className="te-opens">+{best}</span>}
                </span>
              }
            >
              <Pile g={g} extra={st.extra ? extraOf(st) : -1} />
            </Tile>
          );
        })}
      </Row>
      <div className="te-bag">
        <Counts g={bag} more={gain} />
        {pick !== null ? (
          <Button onClick={() => run(pick, -1)}>Keep goods</Button>
        ) : (
          <span className="te-runners">
            {!ended &&
              Array.from({ length: RUNNERS }, (_, r) => {
                const used = s.stalls.reduce(
                  (c, st) => c + st.at.filter((a) => a === who).length,
                  0,
                );
                return r < RUNNERS - used ? (
                  <Figure key={r} name="pawn" seat={who} size={26} />
                ) : (
                  <Figure
                    key={r}
                    name="pawn"
                    color="var(--z-paper)"
                    size={26}
                    className="te-used"
                  />
                );
              })}
          </span>
        )}
      </div>
    </Board>
  );
}
