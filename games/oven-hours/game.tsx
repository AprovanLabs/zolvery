import { useMemo } from 'react';
import {
  Board,
  Button,
  type CardFaces,
  CardTable,
  Controls,
  DIFFICULTY,
  defineGame,
  Figure,
  Hand,
  HintButton,
  puzzleBank,
  Reference,
  refuse,
  Scorecard,
  Spread,
  Stat,
  Stats,
  type Strength,
  TableBar,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { Mark, type Sign } from './art';
import { plan, quick } from './bot';
import { describe, ITEMS, type Item, type Kind, plural } from './cards';
import bank from './puzzles.txt';
import {
  affords,
  after,
  type Bakery,
  choices,
  choose,
  gained,
  keeps,
  outcome,
  over,
  PASS,
  readDay,
  see,
  start,
  TURNS,
  tally,
  undo,
} from './rules';
import './style.css';

// `pnpm puzzles oven-hours` generates these.
export const shelves = puzzleBank(bank);

export const game = defineGame({
  name: 'Oven Hours',
  description: 'Stock a bakery deck for 14 turns. Buy tools early and recipes before closing.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: shelves.count('medium'),
    content: ({ day, random }) => shelves.pick('medium', random, day),
  },
  setup: ({ content, settings, random, daily }) => {
    const given = content !== null && content !== undefined;
    const level = daily ? 'medium' : ((settings.level as Strength) ?? 'medium');
    return start(readDay(given ? content : shelves.pick(level, random)), !daily);
  },
  moves: {
    buy(s, pick: number) {
      if (pick === PASS) refuse('Pick a card on the shelf');
      choose(s, pick);
    },
    pass(s) {
      choose(s, PASS);
    },
    undo: (s) => undo(s),
  },
  view: see,
  end: outcome,
  bot: (v) => {
    const p = quick(v);
    return p === PASS ? ['pass'] : ['buy', p];
  },
  boards: {
    today: {
      title: "Today's bakery",
      period: 'day',
      keep: 'first',
      when: (_, f) => f.daily,
      score: (s) => s.score,
    },
  },
});

const KIND_NAME: Record<Kind, string> = {
  tip: 'Tip',
  tool: 'Tool',
  helper: 'Helper',
  recipe: 'Recipe',
};

function Amount({ of, n, plus }: { of: Sign; n: number; plus?: boolean }) {
  return (
    <span className="oh-amount" data-of={of}>
      <b>
        {plus ? '+' : ''}
        {n}
      </b>
      <Mark of={of} />
    </span>
  );
}

const said = (coins: number, points: number) =>
  [coins && plural(coins, 'coin'), points && plural(points, 'point')]
    .filter(Boolean)
    .join(' and ') || 'nothing';

/** Cards in play carry what they gave: `item:coins:points`. */
const pack = (b: Bakery) => b.hand.map((i, j) => `${b.own[i]}:${b.gave[j][0]}:${b.gave[j][1]}`);
const unpack = (id: string) => {
  const [c, coins, points] = id.split(':').map(Number);
  return { it: ITEMS[c], coins, points };
};

const PLAYED: CardFaces<string> = {
  className: 'oh-card oh-played',
  name: (id) => {
    const { it, coins, points } = unpack(id);
    const drew = it.draw ? `, drew ${it.draw}` : '';
    return `${it.name}${drew}, gave ${said(coins, points)}`;
  },
  draw: (id) => {
    const { it, coins, points } = unpack(id);
    return (
      <span className="oh-face">
        <Figure art={it.id} still className="oh-art" />
        <span className="oh-name">{it.name}</span>
        <span className="oh-gives">
          {coins > 0 && <Amount of="coin" n={coins} />}
          {points > 0 && <Amount of="point" n={points} />}
          {!coins && !points && it.draw ? <Amount of="draw" n={it.draw} plus /> : null}
        </span>
      </span>
    );
  },
};

const COMING: CardFaces<string> = {
  className: 'oh-card oh-coming',
  name: (id) => ITEMS[Number(id)].name,
  draw: (id) => {
    const it = ITEMS[Number(id)];
    return (
      <span className="oh-face">
        <Figure art={it.id} still className="oh-art" />
        <span className="oh-name">{it.name}</span>
      </span>
    );
  },
};

function Extra({ it }: { it: Item }) {
  if (!it.brief)
    return (
      <span className="oh-extra" data-plain>
        {KIND_NAME[it.kind]}
      </span>
    );
  const x = it.bonus;
  return (
    <span className="oh-extra">
      {x && <Amount of={x.gives === 'coins' ? 'coin' : 'point'} n={x.n} plus />}
      {it.glaze && <Amount of="point" n={it.glaze} plus />} {it.brief}
    </span>
  );
}

function shelfFaces(b: Bakery, have: number[]): CardFaces<string> {
  return {
    className: 'oh-card oh-offer',
    name: (id) => {
      const c = b.shelf[Number(id)];
      const it = ITEMS[c];
      const mine = have[c] ? ` You have ${have[c]}.` : '';
      const short = it.cost > b.coins ? ' Too dear for now.' : '';
      return `${it.name}, ${KIND_NAME[it.kind].toLowerCase()}, costs ${plural(it.cost, 'coin')}. ${describe(it)}${mine}${short}`;
    },
    draw: (id) => {
      const c = b.shelf[Number(id)];
      const it = ITEMS[c];
      return (
        <span className="oh-face" data-short={it.cost > b.coins || undefined}>
          <span className="oh-price">
            <Amount of="coin" n={it.cost} />
          </span>
          {have[c] > 0 && <span className="oh-have">×{have[c]}</span>}
          <Figure art={it.id} still className="oh-art" />
          <span className="oh-name">{it.name}</span>
          <span className="oh-gives">
            {it.draw && <Amount of="draw" n={it.draw} plus />}
            {it.coins && <Amount of="coin" n={it.coins} />}
            {it.points && <Amount of="point" n={it.points} />}
          </span>
          <Extra it={it} />
        </span>
      );
    },
  };
}

const NONE = -2;

export default function View({
  state: b,
  move,
  myTurn,
  result,
  daily,
  seq,
}: ViewProps<typeof game>) {
  const send = useSend();
  // Hints are shared with mini mode and voice, and a hinted card starts out held.
  const [hint, setHint] = useDraft(NONE, undefined, 'hint');
  const [held, setHeld] = useDraft(
    Number.isInteger(hint) && b.shelf[hint] !== undefined && affords(b, hint) ? hint : NONE,
  );
  const [error, setError] = useDraft<string | null>(null);
  const done = !!result || over(b);
  const live = myTurn && !done;
  useKeepFocus(live && seq);

  const t = useMemo(() => tally(b.own), [b]);
  const faces = useMemo(() => shelfFaces(b, t.same), [b, t]);
  const look = held === NONE ? PASS : held;
  const next = useMemo(() => (done ? null : after(b, look)), [b, look, done]);
  const open = !done && choices(b).length > 1;

  const go = (p: number) => {
    if (!live) return;
    if (p !== PASS && !affords(b, p)) {
      const it = ITEMS[b.shelf[p]];
      return setError(`${it.name} needs ${plural(it.cost - b.coins, 'more coin')}.`);
    }
    send(() => (p === PASS ? move('pass') : move('buy', p)));
  };
  const press = (p: number) => {
    if (!live) return;
    if (held === p) return go(p);
    setError(null);
    setHeld(p);
  };
  const back = () => {
    if (live && b.undo) send(() => move('undo'));
  };
  const advise = () => {
    const p = plan(b, 2);
    setError(null);
    setHint(p);
    setHeld(p === PASS ? NONE : p);
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (/^[1-5]$/.test(k)) press(Number(k) - 1);
    else if (k === 'Enter' && held !== NONE) go(held);
    else if (k === 'Escape' && held !== NONE) {
      setHeld(NONE);
      setError(null);
    } else if (k === 's') go(PASS);
    else if ((k === 'u' || k === 'z') && b.undo) back();
    else return;
    return true;
  });

  const pick = held === NONE ? null : ITEMS[b.shelf[held]];
  const can = !!pick && affords(b, held);
  const earned = b.coins - b.kept;
  const points = gained(b);
  const last = b.turn === TURNS - 1;

  let status = '';
  if (done)
    status = !b.par
      ? 'The ovens are off for the day.'
      : b.score >= b.par
        ? 'You reached the target. Well baked.'
        : `${plural(b.par - b.score, 'point')} short of the target.`;
  else if (!live) status = '';
  else if (hint === PASS && held === NONE && open) status = 'Try skipping this turn.';
  else if (pick)
    status = `${hint === held ? `Try buying ${pick.name}` : pick.name}. ${describe(pick)}`;
  else if (!open) status = 'Nothing on the shelf is in reach this turn.';
  else if (last) status = 'Last chance to buy. The next turn closes the bakery.';
  else if (b.turn === 1) status = 'Pick a card to buy. You draw it next turn.';
  else status = 'Pick a card to buy, or skip.';

  const kept = next ? keeps(b, look) : 0;
  const owned = [0, ...b.shelf].filter((c) => t.same[c]);

  return (
    <Board accent="clay" width={640} className="oven-hours">
      <Stats>
        <Stat label="Turn" value={`${b.turn}/${TURNS}`} />
        {done ? (
          b.par > 0 && <Stat label="Target" value={b.par} />
        ) : (
          <Stat
            label="Coins"
            value={
              <>
                <Mark of="coin" />
                {b.coins}
              </>
            }
          />
        )}
        <Stat
          label="Points"
          tone="accent"
          value={
            <>
              <Mark of="point" />
              {b.score}
            </>
          }
        />
      </Stats>

      <CardTable label="Counter" className="oh-table">
        <TableBar>
          <span className="oh-title">{done ? 'Closing turn' : 'This turn'}</span>
          <span
            className="oh-sum"
            role="img"
            aria-label={`Earned ${said(done ? 0 : earned, points)}`}
          >
            {b.kept > 0 && !done && <small>{b.kept} kept</small>}
            {!done && <Amount of="coin" n={earned} plus />}
            {points > 0 && <Amount of="point" n={points} plus />}
          </span>
        </TableBar>
        <Hand
          className={`oh-hand${b.hand.length > 5 ? ' oh-many' : ''}`}
          cards={pack(b)}
          faces={PLAYED}
          layout="row"
          deal={b.turn}
          label="Cards drawn this turn"
          mark={(_, i) => (b.fresh && i === 0 ? 'just bought' : false)}
        />
        {next && (
          <div className="oh-next" data-held={pick ? true : undefined}>
            <div className="oh-next-head">
              <span className="oh-title">{last ? 'Closing turn' : 'Next turn'}</span>
              <span
                className="oh-sum"
                role="img"
                aria-label={
                  last
                    ? `Will give ${said(0, gained(next))}`
                    : `Will give ${said(next.coins, gained(next))}${kept ? `, with ${plural(kept, 'coin')} kept` : ''}`
                }
              >
                {!last && <Amount of="coin" n={next.coins} />}
                <Amount of="point" n={gained(next)} />
              </span>
            </div>
            <Spread
              className="oh-coming-row"
              cards={next.hand.map((i) => String(next.own[i]))}
              faces={COMING}
              label="Cards coming next turn"
              mark={(_, i) => (next.fresh && i === 0 ? 'your pick' : false)}
            />
          </div>
        )}
      </CardTable>

      {done ? (
        <Scorecard
          className="oh-final"
          columns={['Points']}
          rows={[
            ...b.shelf
              .map((c, i) => ({ c, n: b.earned[i] }))
              .filter((r) => r.n > 0)
              .sort((x, y) => y.n - x.n)
              .map((r) => ({
                name: ITEMS[r.c].name,
                label: (
                  <span className="oh-row">
                    <Figure art={ITEMS[r.c].id} still className="oh-art" />
                    {ITEMS[r.c].name}
                  </span>
                ),
                value: r.n,
              })),
            { label: 'Total', value: b.score, total: true },
          ]}
        />
      ) : (
        <section className="oh-shelf" aria-label="Shelf">
          <TableBar>
            <span className="oh-title">Shelf</span>
            <span className="oh-key" aria-hidden="true">
              <span>
                <Mark of="coin" /> coins
              </span>
              <span>
                <Mark of="point" /> points
              </span>
              <span>
                <Mark of="draw" /> draw
              </span>
            </span>
          </TableBar>
          <Hand
            className="oh-offers"
            cards={b.shelf.map((_, i) => String(i))}
            faces={faces}
            layout="row"
            label="Cards for sale"
            onPlay={live ? (id) => press(Number(id)) : undefined}
            selected={(id) => Number(id) === held}
          />
        </section>
      )}

      <Controls status={status} error={error} tone={hint !== NONE && !error ? 'hold' : undefined}>
        {live && (
          <>
            {!daily && <ToolButton tool="undo" disabled={!b.undo} onClick={back} />}
            {!daily && <HintButton onClick={advise}>Hint</HintButton>}
            {open ? (
              <>
                <ToolButton tool="skip" onClick={() => go(PASS)} />
                <Button primary disabled={!can} onClick={() => go(held)}>
                  {!pick
                    ? 'Buy'
                    : can
                      ? `Buy for ${pick.cost}`
                      : `Need ${pick.cost - b.coins} more`}
                </Button>
              </>
            ) : (
              <Button primary onClick={() => go(PASS)}>
                {last ? 'Close up' : 'Next turn'}
              </Button>
            )}
          </>
        )}
      </Controls>

      {!done && (
        <Reference title={`Your deck: ${plural(t.total, 'card')}`}>
          <ul className="oh-deck">
            {owned.map((c) => (
              <li key={c} className="oh-row">
                <Figure art={ITEMS[c].id} still className="oh-art" />
                <span>{ITEMS[c].name}</span>
                <b>×{t.same[c]}</b>
              </li>
            ))}
          </ul>
        </Reference>
      )}
    </Board>
  );
}
