import { type CSSProperties, useRef } from 'react';
import {
  Board,
  Button,
  Card,
  type CardFaces,
  CardTable,
  Controls,
  defineGame,
  GameRecord,
  Hand,
  Heading,
  Scorecard,
  type Seat,
  Seats,
  Spread,
  Status,
  seatColor,
  Token,
  useDraft,
  useDragDrop,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  acting,
  arrange,
  CARDS,
  CLASHES,
  type Clash,
  carried,
  type Fought,
  handOf,
  KING,
  type Lineup,
  leader,
  outcome,
  play,
  prizesIn,
  ROUNDS,
  roundOf,
  SEATS,
  SQUIRE,
  scores,
  see,
  sendSpare,
  shown,
  spareUsed,
  stake,
  start,
  TOTAL,
  top,
} from './rules';
import { spareOrder, timeline } from './timeline';
import './style.css';

export const game = defineGame({
  name: 'Spare Lance',
  description: 'Split ten cards across three rounds, then outplay your rival with one held back.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: acting,
  moves: {
    arrange(s, lineup: Lineup, { seat }) {
      arrange(s, seat, lineup);
    },
    play(s, card: number, { seat }) {
      play(s, seat, card);
    },
    spare(s, yes: boolean, { seat }) {
      sendSpare(s, seat, yes);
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

const tint = (seat: Seat) => ({ '--seat': seatColor(seat) }) as CSSProperties;
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

const nameOf = (c: number) =>
  c === SQUIRE ? '1, Squire, beats 10' : c === KING ? '10, King' : String(c);

function Face({ c, spent }: { c: number; spent?: boolean }) {
  const special = c === SQUIRE || c === KING;
  return (
    <svg
      viewBox="0 0 60 84"
      className="l-face"
      data-king={c === KING || undefined}
      data-spent={spent || undefined}
      aria-hidden="true"
    >
      <text x="30" y="45" textAnchor="middle" data-ten={c === 10 || undefined}>
        {c}
      </text>
      {special ? (
        <>
          {c === KING ? (
            <path className="l-fill" d="M20 66l-2-12 7 5 5-8 5 8 7-5-2 12z" />
          ) : (
            <path className="l-fill" d="M23 52h14v7c0 5-4 8-7 9-3-1-7-4-7-9z" />
          )}
          <text className="l-note" x="30" y="78" textAnchor="middle">
            {c === KING ? 'King' : 'beats 10'}
          </text>
        </>
      ) : (
        // A pennant that grows with the card's strength.
        <g>
          <path className="l-pole" d="M11 56v18" />
          <path className="l-fill" d={`M11 57h${10 + c * 3.2}l-5 5.5 5 5.5H11z`} />
        </g>
      )}
    </svg>
  );
}

const FACES: CardFaces<string> = {
  draw: (id) => <Face c={Number(id)} />,
  name: (id) => nameOf(Number(id)),
  back: 'Hidden card',
  className: 'l-card',
};

const handFaces = (hand: number[]): CardFaces<string> => ({
  ...FACES,
  draw: (id) => <Face c={Number(id)} spent={!hand.includes(Number(id))} />,
  name: (id) => `${nameOf(Number(id))}${hand.includes(Number(id)) ? '' : ', played'}`,
});

/** Words for each side that leave names to `Seats`. */
function useSides(me: Seat | null) {
  const table = useTable();
  return {
    who: (s: Seat) => (me === null ? table.name(s) : s === me ? 'You' : 'Opponent'),
    whose: (s: Seat) => (me === null ? table.whose(s) : s === me ? 'Your' : 'Their'),
    say: (s: Seat, plain: string, third: string, plural = plain) =>
      me === null ? table.say(s, plain, third) : s === me ? `You ${plain}` : `They ${plural}`,
  };
}

function Mark({ seat }: { seat: Seat }) {
  return <Token seat={seat} marked size={16} className="l-mark" />;
}

// Setting up

const flat = (l: Lineup) => [...l.rounds.flat(), l.spare];
const unflat = (a: number[]): Lineup => ({
  rounds: [0, 3, 6].map((i) => a.slice(i, i + 3)),
  spare: a[9],
});

function Plan({
  prizes,
  drafts,
  chosen,
  onDone,
}: {
  prizes: number[];
  drafts: Lineup[];
  chosen: Lineup | null;
  onDone: (l: Lineup) => void;
}) {
  const key = JSON.stringify(drafts[0] ?? null);
  const first = { at: 0, cards: drafts[0] ? flat(drafts[0]) : [] };
  const [kept, setDraft] = useDraft(first, key, 'lineup');
  const draft =
    Array.isArray(kept?.cards) && kept.cards.length === first.cards.length ? kept : first;
  const [held, setHeld] = useDraft<number | null>(null, key);
  const box = useRef<HTMLDivElement>(null);
  const open = !chosen;
  const cards = chosen ? flat(chosen) : draft.cards;

  const swap = (i: number, j: number) => {
    setHeld(null);
    if (i === j) return;
    const next = cards.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setDraft({ ...draft, cards: next });
  };
  useDragDrop(box, open ? (a, b) => swap(Number(a), Number(b)) : undefined, {
    accepts: (a, b) => a !== b,
  });
  useKeys(
    held === null
      ? undefined
      : (k) => {
          if (k !== 'Escape') return;
          setHeld(null);
          return true;
        },
  );
  const shuffle = () => {
    const at = (draft.at + 1) % drafts.length;
    setHeld(null);
    setDraft({ at, cards: flat(drafts[at]) });
  };

  const slot = (i: number) => (
    <span
      key={i}
      className="l-slot"
      data-grab={open ? i : undefined}
      data-drop={open ? i : undefined}
    >
      <Card
        key={cards[i]}
        className="l-card l-plan-card"
        label={nameOf(cards[i])}
        selected={open ? held === i : undefined}
        onClick={open ? () => (held === null ? setHeld(i) : swap(held, i)) : undefined}
      >
        <Face c={cards[i]} />
      </Card>
    </span>
  );

  let hint = 'Swap any two cards, or start as you are.';
  if (!open) hint = 'Lineup locked. Waiting…';
  else if (held !== null) hint = `Now tap a card to swap with the ${cards[held]}.`;

  return (
    <>
      <Heading detail="Put three cards in each round. Later clashes in a round are worth more.">
        Plan your lineup
      </Heading>
      <div className="l-plan" ref={box}>
        {prizes.map((_, r) => (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
          <div key={r} className="l-row" role="group" aria-label={`Round ${r + 1}`}>
            <div className="l-about">
              <b>Round {r + 1}</b>
              <span
                className="l-prizes"
                role="img"
                aria-label={`Clashes worth ${prizesIn(prizes, r).join(', ')} points`}
              >
                {prizesIn(prizes, r).map((p) => (
                  <i key={p}>{p}</i>
                ))}
              </span>
              <small aria-hidden="true">points per clash</small>
            </div>
            <div className="l-slots">{[0, 1, 2].map((k) => slot(r * 3 + k))}</div>
          </div>
        ))}
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div className="l-row l-spare-row" role="group" aria-label="Spare">
          <div className="l-about">
            <b>Spare</b>
            <small>Once a game, send it in to turn around a clash you're losing.</small>
          </div>
          <div className="l-slots">{slot(9)}</div>
        </div>
      </div>
      <Controls status={hint} height={100}>
        {open && (
          <>
            <Button onClick={shuffle}>Shuffle</Button>
            <Button primary onClick={() => onDone(unflat(cards))}>
              Start with this lineup
            </Button>
          </>
        )}
      </Controls>
    </>
  );
}

// Playing

/** The nine clashes, grouped by round, with what each is worth. */
function Track({
  prizes,
  fought,
  at,
  left,
}: {
  prizes: number[];
  fought: Fought[];
  at: number;
  left: Seat;
}) {
  return (
    <ol className="l-track" aria-label="Rounds">
      {prizes.map((_, r) => (
        <li key={r} data-now={roundOf(at) === r || undefined}>
          <span>Round {r + 1}</span>
          <div>
            {prizesIn(prizes, r).map((p, i) => {
              const k = r * CLASHES + i;
              const f = fought[k];
              const w = f?.winner ?? null;
              return (
                <i
                  key={k}
                  style={w === null ? undefined : tint(w)}
                  data-won={w === null ? undefined : w === left ? 'left' : 'right'}
                  data-tie={(f && w === null) || undefined}
                  data-at={k === at || undefined}
                >
                  {f && w === null ? '=' : p}
                </i>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Side({
  seat,
  who,
  whose,
  card,
  spare,
  state,
  deal,
}: {
  seat: Seat;
  who: string;
  whose: string;
  /** A number, `null` face down, or `undefined` for an empty place. */
  card: number | null | undefined;
  spare?: number | null;
  state?: 'won' | 'lost' | 'lead' | 'wait';
  deal: number;
}) {
  const face = spare ?? card;
  const cards = face === undefined ? [] : [face === null ? null : String(face)];
  return (
    <div className="l-side" data-state={state} style={tint(seat)}>
      <div className="l-spot" data-spare={spare ? true : undefined}>
        {card === undefined && <Card slot className="l-card" />}
        <Spread
          cards={cards}
          faces={FACES}
          deal={deal}
          label={`${whose} ${spare ? `spare, in place of ${card}` : 'card'}${state === 'won' ? ', wins' : ''}`}
        />
        {spare ? (
          <>
            <span className="l-tag z-appear" aria-hidden="true">
              Spare
            </span>
            <span className="l-minis l-was z-appear" aria-hidden="true">
              <i>{card}</i>
            </span>
          </>
        ) : null}
      </div>
      <span className="l-who">
        <Mark seat={seat} />
        <span>{who}</span>
      </span>
    </div>
  );
}

const upset = (c: Clash) =>
  c.spares[0] === null &&
  c.spares[1] === null &&
  c.cards.includes(SQUIRE) &&
  c.cards.includes(KING);

function Record({
  prizes,
  fought,
  lineups,
  order,
  me,
}: {
  prizes: number[];
  fought: Fought[];
  lineups: Lineup[] | null;
  order: Seat[];
  me: Seat | null;
}) {
  const sides = useSides(me);
  const table = useTable();
  const cell = (r: number, s: Seat) => {
    const part = fought.slice(r * CLASHES, r * CLASHES + CLASHES);
    const got = scores(part)[s];
    return (
      <span className="l-cell" style={tint(s)}>
        <span className="l-minis">
          {part.map((f, i) => (
            <i key={i} data-won={f.winner === s || undefined}>
              {top(f, s)}
              {f.spares[s] !== null && <sup>+</sup>}
            </i>
          ))}
        </span>
        <em data-none={!got || undefined}>{got}</em>
      </span>
    );
  };
  const said = (r: number, s: Seat) => {
    const part = fought.slice(r * CLASHES, r * CLASHES + CLASHES);
    return `${table.name(s)} played ${part.map((f) => top(f, s)).join(', ')} and scored ${scores(part)[s]}`;
  };
  const rounds = prizes.map((_, r) => r).filter((r) => fought.length > r * CLASHES);
  return (
    <GameRecord>
      <Scorecard
        className="l-record"
        columns={order.map((s) => (
          <span key={s} className="l-who">
            <Mark seat={s} />
            <span>{sides.who(s)}</span>
          </span>
        ))}
        rows={[
          ...rounds.map((r) => ({
            label: `Round ${r + 1}`,
            value: order.map((s) => cell(r, s)),
            name: `Round ${r + 1}: ${order.map((s) => said(r, s)).join('. ')}.`,
          })),
          ...(lineups
            ? [
                {
                  label: 'Spare',
                  value: order.map((s) => (
                    <span key={s} className="l-cell">
                      <span className="l-minis">
                        <i>{lineups[s].spare}</i>
                      </span>
                      <small>{spareUsed(fought, s) ? 'used' : 'kept'}</small>
                    </span>
                  )),
                  name: `Spares: ${order.map((s) => `${table.name(s)} ${lineups[s].spare}, ${spareUsed(fought, s) ? 'used' : 'kept'}`).join('. ')}.`,
                },
              ]
            : []),
          { label: 'Total', value: order.map((s) => scores(fought)[s]), total: true },
        ]}
      />
      {fought.some((f) => f.spares.some((x) => x !== null)) && (
        <p className="l-label">+ marks a clash where a spare came in.</p>
      )}
    </GameRecord>
  );
}

export default function View({ state: v, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const sides = useSides(me);
  const send = useSend();
  const frames = timeline(v);
  const step = useReveal(frames.length, 0, 450);
  const busy = step < frames.length;
  const frame = frames[Math.min(step, frames.length - 1)];
  const [nudge, setNudge] = useDraft('', v.fought.length);

  const mine = v.mine;
  const lineup = mine?.lineup ?? null;
  const left = me ?? table.bottom;
  const right = 1 - left;
  const order = [left, right];

  const settled = !frame ? 0 : frame.done ? frame.k + 1 : frame.k;
  const fought = v.fought.slice(0, settled);
  const total = scores(fought);
  const active = table.active && !busy;
  const asking = active && !!v.open;
  const choosing = active && v.started && !v.open;
  const n = v.fought.length;
  const hand = lineup && me !== null ? handOf(lineup, v.fought, me) : [];
  useKeepFocus(active && `${v.started}:${frames.length}`);

  const pick = (c: number) => {
    if (choosing) send(() => move('play', c));
  };
  const answer = (yes: boolean) => {
    if (asking) send(() => move('spare', yes));
  };
  useKeys(
    choosing || asking
      ? (k, e) => {
          if (e.repeat) return;
          const key = k.toLowerCase();
          if (asking) {
            if (key === 's') answer(true);
            else if (key === 'k') answer(false);
            else return;
            return true;
          }
          const c = key === '0' ? 10 : /^[1-9]$/.test(key) ? Number(key) : 0;
          if (!hand.includes(c)) return;
          pick(c);
          return true;
        }
      : undefined,
  );

  if (!v.started) {
    return (
      <Board accent="stone" width={540} fill={false} className="spare-lance l-setup">
        <Seats notes={SEATS.map((s) => (v.ready[s] ? 'Ready' : 'Planning'))} />
        {result ? (
          <Status done>The match ended early.</Status>
        ) : mine ? (
          <Plan
            prizes={v.prizes}
            drafts={mine.drafts}
            chosen={lineup}
            onDone={(l) => send(() => move('arrange', l))}
          />
        ) : (
          <Status>Both players are planning their lineups…</Status>
        )}
      </Board>
    );
  }

  // What the table shows: a clash being told, the last result, or the next clash.
  const picked = mine?.pick ?? null;
  const fresh =
    !busy && !v.open && !result && (picked !== null || (me === null && v.ready.includes(true)));
  const on = fresh ? undefined : frame;
  const k = on ? on.k : Math.min(n, TOTAL - 1);
  const before = v.fought.slice(0, k);
  const at = stake(v.prizes, before);
  const extra = carried(before);
  const seen: Clash[] = on && !on.done && !on.down ? [...fought, on.clash] : fought;

  const side = (s: Seat) => {
    const base = { seat: s, who: sides.who(s), whose: sides.whose(s), deal: k };
    if (!on) {
      const card = s === me ? (picked ?? undefined) : v.ready[s] ? null : undefined;
      return (
        <Side
          key={s}
          {...base}
          card={card}
          state={card === undefined && s === me && choosing ? 'wait' : undefined}
        />
      );
    }
    const c = on.clash;
    if (on.down) return <Side key={s} {...base} card={s === me ? c.cards[s] : null} />;
    const lead = leader(c);
    const state =
      lead === null
        ? undefined
        : on.done
          ? lead === s
            ? 'won'
            : 'lost'
          : lead === s
            ? 'lead'
            : undefined;
    return <Side key={s} {...base} card={c.cards[s]} spare={c.spares[s]} state={state} />;
  };

  const done = on?.done;
  const winner = done?.winner ?? null;
  const news = (f: Fought, i: number) => {
    if (f.winner === null)
      return i === TOTAL - 1
        ? 'A tie. Nobody scores.'
        : `A tie. ${pts(f.points)} ${f.points === 1 ? 'carries' : 'carry'} over.`;
    const lead = upset(f) ? 'The Squire topples the King! ' : '';
    return `${lead}${sides.say(f.winner, 'win', 'wins')} ${pts(f.points)}.`;
  };

  const theirSeen = shown(seen, right);
  const unseen = CARDS.filter((c) => !theirSeen.includes(c));

  const board = (
    <CardTable
      className="l-table"
      label={`Round ${roundOf(k) + 1}, clash ${(k % CLASHES) + 1}${done ? ' result' : ''}`}
    >
      <Track prizes={v.prizes} fought={fought} at={k} left={left} />
      <div className="l-arena">
        {side(left)}
        <div
          key={`${k}:${done ? 'done' : 'open'}`}
          className={`l-stake${done ? ' z-bump' : ''}`}
          data-won={winner !== null || undefined}
          style={winner === null ? undefined : tint(winner)}
          role="img"
          aria-label={
            winner !== null
              ? `${sides.say(winner, 'win', 'wins')} ${pts(at)}`
              : done
                ? `Tie, ${pts(at)}`
                : `${pts(at)} at stake${extra ? `, ${extra} carried over` : ''}`
          }
        >
          <b>{winner !== null ? `+${at}` : at}</b>
          <span>
            {winner !== null
              ? 'won'
              : done
                ? 'tie'
                : extra
                  ? `${extra} carried`
                  : at === 1
                    ? 'point'
                    : 'points'}
          </span>
        </div>
        {side(right)}
      </div>
      {me !== null && (
        <div
          className="l-unseen"
          role="img"
          aria-label={`Their cards not yet seen: ${unseen.join(', ') || 'none'}`}
        >
          <span className="l-label">Their unseen cards</span>
          <span className="l-minis">
            {CARDS.map((c) => (
              <i key={c} data-gone={theirSeen.includes(c) || undefined}>
                {c}
              </i>
            ))}
          </span>
        </div>
      )}
    </CardTable>
  );

  const notes = SEATS.map((s) => (spareUsed(seen, s) ? 'Spare used' : 'Spare ready'));
  const lit = busy ? (winner !== null ? [winner] : []) : undefined;

  if (result && !busy) {
    return (
      <Board accent="stone" width={540} fill={false} className="spare-lance l-over">
        <Seats scores={total} />
        {result.forfeit !== undefined && <Status done>The match ended early.</Status>}
        {result.forfeit === undefined && done?.winner === null && (
          <Status>The last clash was a tie, so its {pts(done.points)} went unscored.</Status>
        )}
        {v.fought.length > 0 && (
          <Record prizes={v.prizes} fought={v.fought} lineups={v.lineups} order={order} me={me} />
        )}
      </Board>
    );
  }

  let hint = 'Waiting…';
  let tone: 'hold' | undefined;
  if (busy && frame) {
    const latest = spareOrder(frame.clash).pop();
    if (frame.down)
      hint = frame.k % CLASHES === CLASHES - 1 ? 'The last cards play themselves…' : 'Revealing…';
    else if (frame.done) hint = news(frame.done, frame.k);
    else if (latest)
      hint =
        latest.length === 2
          ? 'Both spares ride in!'
          : `${sides.say(latest[0], 'send', 'sends')} in ${latest[0] === me ? 'your' : 'their'} spare!`;
    else hint = upset(frame.clash) ? 'The Squire topples the King!' : 'Cards up!';
  } else if (v.open) {
    const c = v.open;
    const lead = leader(c);
    if (asking && lineup) {
      tone = 'hold';
      const why =
        c.spares[right] !== null
          ? `They sent in their spare ${c.spares[right]}.`
          : lead === null
            ? "It's a tie."
            : `Their ${c.cards[right]} beats your ${c.cards[left]}.`;
      hint = `${why} Use your spare to win ${pts(at)}?`;
    } else if (me === null) hint = 'Deciding whether to use a spare…';
    else if (mine?.answer != null) hint = 'Waiting for their answer…';
    else hint = "They're deciding whether to use their spare…";
  } else if (choosing) {
    const next =
      n === 0
        ? 'Play a card.'
        : n % CLASHES === 0
          ? `Play a card to start round ${roundOf(n) + 1}.`
          : 'Play your next card.';
    hint = nudge || (done ? `${news(done, n - 1)} ${next}` : next);
  } else if (me !== null && picked !== null) hint = `You played the ${picked}. Waiting…`;
  else if (me === null)
    hint = done ? `${news(done, n - 1)} Waiting…` : 'Both players are choosing…';

  // The hand follows the table, so it never runs ahead of what is shown.
  const r = Math.min(ROUNDS - 1, roundOf(busy && frame ? frame.k : n));
  const inHand =
    lineup && me !== null ? handOf(lineup, seen, me).filter((c) => busy || c !== picked) : [];
  const spareGone = me !== null && spareUsed(seen, me);

  return (
    <Board accent="stone" width={540} className="spare-lance">
      <Seats scores={total} notes={notes} turn={lit} />
      {board}
      <Status className="l-hint" tone={tone}>
        {hint}
      </Status>
      {lineup && me !== null && (
        <div className="l-dock">
          {asking && v.open && (
            <div className="l-ask z-rise">
              <Spread cards={[String(lineup.spare)]} faces={FACES} label="Your spare" />
              <div className="l-answers">
                <Button primary onClick={() => answer(true)}>
                  Use spare {lineup.spare}
                </Button>
                <Button onClick={() => answer(false)}>
                  {n === TOTAL - 1 ? 'Let it go' : 'Keep it for later'}
                </Button>
              </div>
            </div>
          )}
          {/* The hand stays underneath so the dock keeps its height. */}
          <div className="l-hands" data-away={asking || undefined}>
            <div className="l-hand">
              <span className="l-label">
                Round {r + 1} cards
                {r < ROUNDS - 1 && (
                  <span className="l-next"> · Next: {lineup.rounds[r + 1].join(', ')}</span>
                )}
              </span>
              <Hand
                cards={lineup.rounds[r].map(String)}
                faces={handFaces(inHand)}
                layout="row"
                deal={r}
                label="Your hand"
                onPlay={(c) => pick(Number(c))}
                playable={(c) => choosing && hand.includes(Number(c))}
                onRefuse={(c) => {
                  if (choosing) setNudge(`You already played the ${c}. Play another card.`);
                }}
              />
            </div>
            <div className="l-hand l-bench">
              <span className="l-label">Spare</span>
              <Hand
                cards={[String(lineup.spare)]}
                faces={handFaces(spareGone ? [] : [lineup.spare])}
                layout="row"
                label="Your spare"
                onPlay={() => {}}
                playable={() => false}
                onRefuse={() => {
                  if (choosing)
                    setNudge(
                      spareGone
                        ? 'Your spare is used up.'
                        : 'You can use your spare after a reveal, when it would win.',
                    );
                }}
              />
            </div>
          </div>
        </div>
      )}
    </Board>
  );
}
