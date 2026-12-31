import {
  Board,
  CardTable,
  Controls,
  cardName,
  defineGame,
  HintButton,
  Pile,
  Piles,
  Reference,
  Scorecard,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  advise,
  cardsIn,
  GOAL,
  HANDS,
  handOf,
  outcome,
  place,
  SIZE,
  see,
  start,
  total,
  undo,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Poker Squares',
  description: 'Place 25 cards in a grid to make ten poker hands.',
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ random, daily }) => start(random, daily),
  moves: {
    place: (s, i: number) => place(s, i),
    undo: (s) => undo(s),
  },
  view: see,
  end: outcome,
  bot: (v) => (v.card ? ['place', advise(v.grid, v.card)] : null),
  boards: {
    today: {
      title: "Today's deal",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.grid),
    },
  },
});

const GUIDE = HANDS.slice(1)
  .reverse()
  .map((h) => ({ label: h.name, value: h.points }));
const FIVE = [0, 1, 2, 3, 4];

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [hint, setHint] = useDraft<number | null>(null);
  const [nudge, setNudge] = useDraft(false);
  const live = myTurn && !result && !!v.card;
  useKeepFocus(live && seq);
  const score = total(v.grid);
  const canUndo = live && !v.strict && v.placed > 0;

  const put = (i: number) => {
    if (live && !v.grid[i]) send(() => move('place', i));
  };
  const back = () => {
    if (canUndo) send(() => move('undo'));
  };
  useKeys((k, e) => {
    if (!canUndo || e.repeat) return;
    if (k === 'u' || k === 'z' || k === 'Backspace') back();
    else return;
    return true;
  });

  const line = (n: number) => {
    const cards = cardsIn(v.grid, n);
    const h = HANDS[handOf(cards)];
    const full = cards.length === 5;
    const where = n < 5 ? `Row ${n + 1}` : `Column ${n - 4}`;
    return (
      <div
        key={`l${n}`}
        className="ps-line"
        role="img"
        aria-label={`${where}: ${h.points ? `${h.name}, ${h.points} points` : 'no points'}`}
        data-full={full || undefined}
        data-some={h.points > 0 || undefined}
        data-big={h.points >= 20 || undefined}
      >
        <b key={h.points} className="z-bump">
          {h.points || (full ? 0 : '–')}
        </b>
        <span>{h.short}</span>
      </div>
    );
  };

  const lastHand = () => {
    if (v.last < 0) return null;
    const made = [(v.last / 5) | 0, 5 + (v.last % 5)]
      .map((n) => cardsIn(v.grid, n))
      .filter((c) => c.length === 5)
      .map(handOf)
      .filter((h) => h > 0)
      .sort((a, b) => b - a);
    return made.length ? HANDS[made[0]] : null;
  };
  const made = lastHand();

  let status = '';
  let tone: 'good' | undefined;
  if (result) {
    status = score >= GOAL ? `You reached the goal of ${GOAL}.` : `The goal is ${GOAL} points.`;
    if (score >= GOAL) tone = 'good';
  } else if (live) {
    if (hint !== null) status = 'Try the marked square.';
    else if (nudge) status = 'Now tap an open square for this card.';
    else if (made) {
      status = `${made.name} for ${made.points} points.`;
      tone = 'good';
    } else if (!v.placed) status = 'Place each card in any open square.';
    else status = 'Make poker hands in rows and columns.';
  }

  return (
    <Board accent="rose" width={560} className="poker-squares">
      <CardTable className="ps-table">
        <Piles columns={6} label="Cards" className="ps-piles">
          <div className="ps-head">
            <div className="ps-next">
              <Pile
                cards={v.card ? (v.placed < SIZE - 1 ? [null, v.card] : [v.card]) : []}
                label="Next card"
                movable={live}
                onPick={live ? () => setNudge(true) : undefined}
                onGrab={() => setNudge(false)}
              />
            </div>
            <div className="ps-facts">
              <div role="img" aria-label={`Score ${score}`}>
                <span>Score</span>
                <b key={score} className="z-bump">
                  {score}
                </b>
              </div>
              <div role="img" aria-label={`${SIZE - v.placed} cards left`}>
                <span>Cards left</span>
                <b>{SIZE - v.placed}</b>
              </div>
            </div>
          </div>
          <div className="ps-grid">
            {FIVE.map((r) => [
              ...FIVE.map((c) => {
                const i = r * 5 + c;
                const card = v.grid[i];
                const where = `Row ${r + 1}, column ${c + 1}`;
                return (
                  <div
                    key={i}
                    className="ps-cell"
                    data-hint={hint === i || undefined}
                    data-last={v.last === i || undefined}
                  >
                    <Pile
                      cards={card ? [card] : []}
                      label={
                        card
                          ? where
                          : `${where}, place ${v.card ? cardName(v.card).toLowerCase() : 'card'}`
                      }
                      movable={false}
                      target={live && !card}
                      onPick={live && !card ? () => put(i) : undefined}
                    />
                  </div>
                );
              }),
              line(r),
            ])}
            {FIVE.map((c) => line(5 + c))}
          </div>
        </Piles>
      </CardTable>
      <Controls status={status} tone={tone}>
        {live && !v.strict && (
          <>
            <ToolButton tool="undo" disabled={!canUndo} onClick={back} />
            <HintButton onClick={() => setHint(advise(v.grid, v.card!))}>Hint</HintButton>
          </>
        )}
      </Controls>
      <Reference title="Scoring">
        <Scorecard rows={GUIDE} />
      </Reference>
    </Board>
  );
}
