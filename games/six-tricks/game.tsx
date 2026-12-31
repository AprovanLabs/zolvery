import type { CSSProperties } from 'react';
import {
  Board,
  Button,
  CardChip,
  CardTable,
  Controls,
  cardName,
  DIFFICULTY,
  defineGame,
  Hand,
  HintButton,
  isRed,
  Meter,
  type PlayingCard,
  puzzleBank,
  rankLabel,
  type Suit,
  SuitMark,
  sortHand,
  suitName,
  suitOf,
  ToolButton,
  Trick,
  type TrickHand,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTrick,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  beaten,
  begun,
  best,
  checked,
  distinctDays,
  forDay,
  hint,
  legal,
  made,
  mine,
  outcome,
  play,
  read,
  retry,
  sizeOf,
  start,
  TRIES,
  tableOf,
} from './rules';
import './style.css';

// `pnpm puzzles six-tricks` generates these.
export const puzzles = puzzleBank(bank);

export const game = defineGame({
  name: 'Six Tricks',
  description: 'Play two open hands as one and take the tricks you need.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: distinctDays(puzzles),
    content: ({ day }) => forDay(puzzles, day),
  },
  setup: ({ content, settings, random, daily }) => {
    if (content !== null && content !== undefined) return start(checked(read(content)), null);
    const level = daily ? null : (settings.level as 'easy' | 'medium' | 'hard');
    return start(read(puzzles.pick(level ?? 'medium', random)), level);
  },
  moves: {
    play: (s, card: PlayingCard) => play(s, card),
    retry: (s) => retry(s),
    hint: (s) => hint(s),
  },
  end: outcome,
  bot: (v) => {
    const t = tableOf(v.deal, v.played);
    return beaten(v.deal, t) ? ['retry'] : ['play', best(v.deal, t).card];
  },
  boards: {
    today: {
      title: 'Fewest tries',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.daily && f.won,
      score: (s) => s.tries,
      tiebreak: 'time',
    },
  },
});

const OURS = 'var(--z-accent)';
const THEIRS = 'var(--z-used)';
const HANDS: TrickHand[] = [
  { name: 'You', mine: true, color: OURS },
  { name: 'Left', color: THEIRS },
  { name: 'Partner', mine: true, color: OURS },
  { name: 'Right', color: THEIRS },
];
const SUITS: Suit[] = ['S', 'H', 'C', 'D'];
const tricks = (n: number) => `${n} ${n === 1 ? 'trick' : 'tricks'}`;
const up = (w: string) => w[0].toUpperCase() + w.slice(1);

function Who({ hand, on }: { hand: number; on: boolean }) {
  return (
    <span className="st-who" data-ours={mine(hand) || undefined} data-on={on || undefined}>
      {HANDS[hand].name}
    </span>
  );
}

/** A defender's open hand, one suit to a row. */
function Defender({
  hand,
  cards,
  dealt,
  suits,
  led,
  on,
}: {
  hand: number;
  cards: PlayingCard[];
  dealt: PlayingCard[];
  suits: Suit[];
  led: Suit | null;
  on: boolean;
}) {
  const said = cards.length ? cards.map(cardName).join(', ') : 'no cards left';
  // Room the suits need side by side in two columns on a phone.
  const room = suits.map(
    (s) =>
      Math.max(1, dealt.filter((c) => suitOf(c) === s).length) +
      (dealt.includes(`T${s}` as PlayingCard) ? 0.6 : 0),
  );
  const across = Math.max(room[0], room[2]) + Math.max(room[1], room[3]);
  return (
    <div
      className="st-side"
      data-side={hand === 1 ? 'w' : 'e'}
      role="img"
      aria-label={`${HANDS[hand].name} defender: ${said}`}
    >
      <Who hand={hand} on={on} />
      <div
        className="st-suits"
        style={{ '--st-fit': Math.min(1, 8.6 / (across + 4.2)).toFixed(3) } as CSSProperties}
      >
        {suits.map((s) => {
          const held = cards.filter((c) => suitOf(c) === s);
          const gone = dealt.filter((c) => suitOf(c) === s && !cards.includes(c));
          return (
            <div
              key={s}
              className="st-suit"
              data-led={s === led || undefined}
              data-void={!held.length || undefined}
              data-red={isRed(s) || undefined}
            >
              <SuitMark suit={s} />
              <span>
                {/* Played cards keep their room, so the row holds still. */}
                {[...held, ...gone].map((c) =>
                  cards.includes(c) ? (
                    <b key={c} data-card={c} data-ten={c[0] === 'T' || undefined}>
                      {rankLabel(c)}
                    </b>
                  ) : (
                    <b key={c} data-gone data-ten={c[0] === 'T' || undefined}>
                      {rankLabel(c)}
                    </b>
                  ),
                )}
                {!held.length && <i>–</i>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function View({ state, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const { deal, played, tries } = state;
  const { target, trump } = deal;
  const size = sizeOf(deal);
  const now = tableOf(deal, played);
  const last = now.done[now.done.length - 1];
  const shown = useTrick(now.trick, last, last ? `${tries}:${now.done.length}` : null, {
    rules: { trump },
    hands: HANDS,
    turn: beaten(deal, now) ? null : now.turn,
    hold: 1000,
    step: 320,
  });
  const send = useSend();
  const [refused, setRefused] = useDraft<string | null>(null);
  const [asking, setAsking] = useDraft(false);

  // Cards still on their way to the table stay in their hands.
  const landed = shown.busy
    ? (now.done.length - (shown.held ? 1 : 0)) * 4 + shown.trick.plays.length
    : played.length;
  const t = shown.busy ? tableOf(deal, played.slice(0, landed)) : now;

  const live = myTurn && !result;
  const lost = beaten(deal, now);
  const won = made(deal, now);
  const canPlay = live && !lost && !shown.busy;
  const options = canPlay ? legal(now) : [];
  useKeepFocus(live && !shown.busy && seq);

  const at = trump ? SUITS.indexOf(trump) : 0;
  const suits = [...SUITS.slice(at), ...SUITS.slice(0, at)];
  const hands = t.hands.map((h) => sortHand(h, { suits }));
  const led = t.trick.length ? suitOf(t.trick[0].card) : null;
  const lit = shown.busy ? (shown.lit?.[0] ?? -1) : canPlay ? now.turn : -1;
  const spare = size - target - (t.done.length - t.taken);

  const again = () => send(() => move('retry'));
  useKeys((k) => {
    if (k === 'Escape' && asking) setAsking(false);
    else return;
    return true;
  });

  const taken = shown.taken;
  const news = taken
    ? taken.winner === 0
      ? 'You took the trick.'
      : taken.winner === 2
        ? 'Partner took the trick.'
        : `${HANDS[taken.winner].name} took the trick.`
    : '';

  let status = '';
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (shown.busy) status = news || shown.waiting;
  else if (won) {
    tone = 'good';
    status = `You took ${tricks(target)}.`;
  } else if (lost) {
    tone = 'bad';
    status =
      tries < TRIES
        ? `The defense stopped you. ${TRIES - tries} ${TRIES - tries === 1 ? 'try' : 'tries'} left.`
        : 'Out of tries. Here is one way to make it.';
  } else if (asking) {
    tone = 'hold';
    status = `Give up this try and start try ${tries + 1}?`;
  } else if (state.lost) {
    tone = 'bad';
    status =
      tries < TRIES ? "This try can't be saved. Start over." : "This try can't be saved now.";
  } else if (state.hint) {
    status = `Try the marked ${cardName(state.hint).toLowerCase()}.`;
  } else if (canPlay) {
    const who = now.turn === 0 ? 'Your' : "Partner's";
    const from = now.turn === 0 ? 'your hand' : "partner's hand";
    if (!led) status = t.done.length ? `${news} ${who} lead.` : `Lead any card from ${from}.`;
    else if (suitOf(options[0]) === led) status = `Follow ${suitName(led)} from ${from}.`;
    else
      status = `No ${suitName(led)} in ${from}. ${trump ? `Trump with ${suitName(trump)} or discard.` : 'Discard any card.'}`;
  }

  const own = (hand: number) => (
    <div className="st-own">
      <Who hand={hand} on={lit === hand} />
      <Hand
        cards={hands[hand]}
        deal={tries}
        group={suitOf}
        label={hand === 0 ? 'Your hand' : "Partner's hand"}
        mark={canPlay && state.hint ? (c) => c === state.hint && 'hint' : undefined}
        onRefuse={() => led && setRefused(`Follow suit with ${suitName(led)}.`)}
        {...(canPlay && now.turn === hand
          ? {
              onPlay: (c: PlayingCard) => send(() => move('play', c)),
              playable: (c: PlayingCard) => options.includes(c),
            }
          : {})}
      />
    </div>
  );
  const side = (hand: number) => (
    <Defender
      hand={hand}
      cards={hands[hand]}
      dealt={sortHand(deal.hands[hand], { suits })}
      suits={suits}
      led={led}
      on={lit === hand}
    />
  );

  const line = !shown.busy && state.line ? tableOf(deal, state.line).done : null;

  return (
    <Board accent="sea" width={640} className="six-tricks">
      <header className="st-head">
        <div className="st-goal">
          <h2>
            Take {target} of {size} tricks
          </h2>
          <Meter label="Tricks taken" value={t.taken} max={target} tone="accent" hideLabel />
        </div>
        <div className="st-facts">
          <span className="st-trump">
            {trump ? (
              <>
                <SuitMark suit={trump} /> {up(suitName(trump))} trump
              </>
            ) : (
              'No trump'
            )}
          </span>
          <span>
            {spare >= 0 && !made(deal, t) && `${spare ? `Can lose ${spare}` : 'Lose no more'} · `}
            Try {tries} of {TRIES}
          </span>
        </div>
      </header>

      {line ? (
        <CardTable className="st-line" label="One winning line">
          <ol>
            {line.map((f, i) => (
              <li key={i}>
                <span className="st-n">{i + 1}</span>
                {f.plays.map((p) => (
                  <span
                    key={p.card}
                    className="st-step"
                    data-ours={mine(p.seat) || undefined}
                    data-won={p.seat === f.winner || undefined}
                  >
                    <CardChip
                      card={p.card}
                      label={`${HANDS[p.seat].name}: ${cardName(p.card)}${p.seat === f.winner ? ', wins' : ''}`}
                    />
                    <small>{HANDS[p.seat].name}</small>
                  </span>
                ))}
              </li>
            ))}
          </ol>
        </CardTable>
      ) : (
        <>
          {own(2)}
          <CardTable className="st-table">
            {side(1)}
            <Trick {...shown.trick} />
            {side(3)}
          </CardTable>
          {own(0)}
        </>
      )}

      <Controls status={status} tone={tone} error={refused} className="st-controls">
        {live &&
          (lost ? (
            <Button primary disabled={shown.busy} onClick={again}>
              Try again
            </Button>
          ) : asking ? (
            <>
              <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>
              <Button primary onClick={again}>
                Start try {tries + 1}
              </Button>
            </>
          ) : (
            <>
              <ToolButton
                tool="reset"
                disabled={tries >= TRIES || !begun(state) || shown.busy}
                onClick={() => (state.lost ? again() : setAsking(true))}
              />
              {state.level && (
                <HintButton
                  disabled={!canPlay || !!state.hint || state.lost}
                  onClick={() => send(() => move('hint'))}
                />
              )}
            </>
          ))}
      </Controls>
    </Board>
  );
}
