import { useMemo } from 'react';
import {
  Board,
  Button,
  type Cell,
  Controls,
  defineGame,
  Grid,
  HintButton,
  puzzleBank,
  Row,
  refuse,
  Stat,
  Stats,
  Tile,
  ToolButton,
  turnOfDay,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import { Creature, Ground, Swatch, TINTS } from './art';
import { plan, quick } from './bot';
import {
  after,
  BEE,
  CREATURES,
  creatureOf,
  type Deal,
  dealCount,
  dealFor,
  type Garden,
  GROUNDS,
  g,
  groundOf,
  HAPPY,
  homes,
  N,
  NONE,
  offersAt,
  patches,
  problem,
  progress,
  readDeal,
  replay,
  TOAD,
  TURNS,
  type Turn,
  tally,
} from './garden';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles toad-and-thistle` makes these deals.
export const deals = puzzleBank(bank);

interface State extends Deal {
  turns: Turn[];
  practice: boolean;
}
interface Seen {
  start: number[];
  /** Pairs up to and including next turn's. */
  deck: number[];
  turns: Turn[];
  par: number;
  practice: boolean;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const scoreOf = (s: State) => tally(replay(s.start, s.deck, s.turns)).total;

export const game = defineGame({
  name: 'Toad and Thistle',
  description:
    'Lay out a little garden in 12 turns and give every toad, bee, and snail what it wants.',
  daily: {
    optional: true,
    attempts: 1,
    distinct: dealCount(deals),
    content: ({ day, random }) => dealFor(deals, random, day),
  },
  setup({ content, random, daily, day }): State {
    const given = content !== null && content !== undefined;
    const deal = readDeal(
      given ? content : dealFor(deals, random, null),
      turnOfDay(random, daily ? day : null),
    );
    return { ...deal, turns: [], practice: !daily };
  },
  moves: {
    play(s, turn: Turn) {
      const now = replay(s.start, s.deck, s.turns);
      const why = problem(now, offersAt(s.deck, s.turns.length), turn);
      if (why) refuse(why);
      s.turns.push([turn[0], turn[1], turn[2]]);
    },
    undo(s) {
      if (!s.practice) refuse("There's no going back in the daily garden");
      if (!s.turns.length) refuse('Nothing to undo');
      s.turns.pop();
    },
  },
  view: (s): Seen => ({ ...s, deck: s.deck.slice(0, (s.turns.length + 2) * 3) }),
  end(s) {
    if (s.turns.length < TURNS) return null;
    const score = scoreOf(s);
    return {
      winners: score >= s.par ? [0] : [],
      label: `Grew a garden worth ${plural(score, 'point')}`,
    };
  },
  bot: (v) => [
    'play',
    quick(replay(v.start, v.deck, v.turns), offersAt(v.deck, v.turns.length), v.turns.length),
  ],
  boards: {
    today: {
      title: "Today's garden",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: scoreOf,
    },
  },
});

const WISH = ['Touch thistle and clover', '3 bees in a line', '3 snails together'];
const WANTS = [
  'Toads live on ponds and want thistle and clover next door.',
  'Bees live on thistle and want 3 bees in their row or column.',
  'Snails live on clover and want a group of 3 snails.',
];
const KINDS = [0, 1, 2];
const low = (s: string) => s.toLowerCase();
const pairName = (p: number) => `${GROUNDS[groundOf(p)]} and ${low(CREATURES[creatureOf(p)])}`;

function Pair({ pair }: { pair: number }) {
  return (
    <span className="tt-pair">
      <Swatch kind={groundOf(pair)} />
      <Creature kind={creatureOf(pair)} />
    </span>
  );
}

function wishLeft(now: Garden, i: number): string {
  const c = now.life[i];
  const n = progress(now.ground, now.life, i);
  if (n >= 3) return `This ${low(CREATURES[c])} is happy and scores ${HAPPY}.`;
  if (c === TOAD) {
    const near = g.neighbors(i).map((j) => now.ground[j]);
    const miss = [1, 2].filter((k) => !near.includes(k)).map((k) => low(GROUNDS[k]));
    return `This toad still wants ${miss.join(' and ')} next door.`;
  }
  return c === BEE
    ? `This bee wants ${plural(3 - n, 'more bee')} in its row or column.`
    : `This snail wants ${plural(3 - n, 'more snail')} in its group.`;
}

const suitsHere = (now: Garden, p: number) =>
  groundOf(p) === creatureOf(p) || homes(now, creatureOf(p)).length > 0;

const BLANK: Turn = [NONE, NONE, NONE];

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [draft, setDraft] = useDraft<Turn>(BLANK);
  const [note, setNote] = useDraft('');
  const [hint, setHint] = useDraft(false);
  const t = s.turns.length;
  const done = !!result || t >= TURNS;
  const live = myTurn && !done;
  useKeepFocus(live && seq);

  const base = useMemo(() => replay(s.start, s.deck, s.turns), [s]);
  const before = tally(base).total;
  const offers = offersAt(s.deck, t);
  const coming = offersAt(s.deck, t + 1);
  const [pick, lay, put] = live ? draft : BLANK;
  const pair = pick >= 0 ? offers[pick] : NONE;
  const land = pair >= 0 ? groundOf(pair) : NONE;
  const life = pair >= 0 ? creatureOf(pair) : NONE;
  const laid = lay >= 0 ? after(base, pair, lay, NONE) : base;
  const open = lay >= 0 ? homes(laid, life) : [];
  const now = put >= 0 ? after(base, pair, lay, put) : laid;
  const ready = lay >= 0 && (put >= 0 || !open.length);
  const score = tally(now);
  const sizes = patches(now.ground);
  const laidScore = tally(laid).total;

  const change = (next: Turn) => {
    setDraft(next);
    setNote('');
    setHint(false);
  };
  /** Lays the ground, and settles the creature too when it has one home. */
  const layAt = (k: number, i: number) => {
    const free = homes(after(base, offers[k], i, NONE), creatureOf(offers[k]));
    change([k, i, free.length === 1 ? free[0] : NONE]);
  };
  const choose = (k: number) => {
    if (!live || k >= offers.length) return;
    if (k === pick) return change(BLANK);
    const free = g.cells.filter((i) => base.ground[i] < 0);
    if (free.length === 1) layAt(k, free[0]);
    else change([k, NONE, NONE]);
  };
  const press = (i: number) => {
    if (!live) return;
    if (pick >= 0) {
      if (base.ground[i] < 0 && i !== lay) return layAt(pick, i);
      if (open.includes(i) && open.length > 1) return change([pick, lay, i === put ? NONE : i]);
      if (i === lay && t < TURNS - 1) return change([pick, NONE, NONE]);
    }
    setNote(
      now.life[i] >= 0
        ? wishLeft(now, i)
        : now.ground[i] >= 0
          ? `Free ${low(GROUNDS[now.ground[i]])}. A ${low(CREATURES[now.ground[i]])} could live here.`
          : 'Pick a pair first.',
    );
  };
  const back = () => {
    if (!live) return;
    if (put >= 0 && open.length > 1) change([pick, lay, NONE]);
    else if (lay >= 0 && t < TURNS - 1) change([pick, NONE, NONE]);
    else if (pick >= 0) change(BLANK);
    else if (s.practice && t) send(() => move('undo'));
  };
  const finish = () => {
    if (live && ready) send(() => move('play', [pick, lay, put]));
  };
  const advise = () => {
    const best = plan(base, s.deck, t, 2, 6, 8)[0];
    change(best);
    setHint(true);
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (/^[1-3]$/.test(k)) choose(Number(k) - 1);
    else if (k === 'Backspace' || k === 'u' || k === 'z') back();
    else if (k === 'Escape' && pick >= 0) change(BLANK);
    else if (k === 'Enter' && ready) finish();
    else return;
    return true;
  });

  const cell = (i: number): Cell => {
    const gr = now.ground[i];
    const c = now.life[i];
    const n = c >= 0 ? progress(now.ground, now.life, i) : 0;
    const laying = pick >= 0 && lay < 0 && gr < 0;
    const homing = open.includes(i) && i !== put;
    let gain = 0;
    if (laying) gain = tally(after(base, pair, i, NONE)).total - before;
    else if (homing) gain = tally(after(base, pair, lay, i)).total - laidScore;
    const said = [g.name(i), gr < 0 ? 'empty' : low(GROUNDS[gr])];
    if (c >= 0)
      said.push(n >= 3 ? `happy ${low(CREATURES[c])}` : `${low(CREATURES[c])}, ${n} of 3`);
    if (laying) said.push(`lay ${low(GROUNDS[land])} here`);
    if (homing) said.push(`settle ${low(CREATURES[life])} here`);
    if (gain > 0) said.push(`plus ${gain}`);
    const fresh = i === lay || i === put;
    return {
      color: gr >= 0 ? TINTS[gr] : undefined,
      className: `tt-cell${laying || homing ? ' tt-open' : ''}${fresh ? ' tt-fresh' : ''}`,
      label: said.join(', '),
      piece: c >= 0 ? c : false,
      content: (
        <span className="tt-spot" data-busy={c >= 0 || homing || undefined}>
          {gr >= 0 && <Ground kind={gr} />}
          {c >= 0 && <Creature kind={c} happy={n >= 3} />}
          {c >= 0 &&
            (n >= 3 ? (
              <b className="tt-happy">+{HAPPY}</b>
            ) : (
              <span className="tt-pips">
                {KINDS.map((k) => (
                  <i key={k} data-on={k < n || undefined} />
                ))}
              </span>
            ))}
          {homing && (
            <span className="tt-ghost">
              <Creature kind={life} />
            </span>
          )}
          {laying && !gain && <i className="tt-dot" />}
          {gain > 0 && (
            <b className="tt-gain" data-alone={laying || undefined}>
              +{gain}
            </b>
          )}
        </span>
      ),
    };
  };

  let status = '';
  let tone: 'good' | 'hold' | undefined;
  const gained = score.total - before;
  if (done) {
    status =
      score.total >= s.par
        ? 'You reached the target. What a garden!'
        : `${plural(s.par - score.total, 'point')} short of the target.`;
    if (score.total >= s.par) tone = 'good';
  } else if (note) status = note;
  else if (hint) {
    status = 'Try this. Press Done to play it.';
    tone = 'hold';
  } else if (pick < 0)
    status =
      t === TURNS - 1 ? 'Last turn. Pick one pair.' : 'Pick one pair of ground and creature.';
  else if (lay < 0)
    status = `Lay the ${low(GROUNDS[land])} anywhere. Your biggest patch scores 2 a square from 3 up.`;
  else if (!open.length)
    status = `No free ${low(GROUNDS[life])} for the ${low(CREATURES[life])}, so it wanders off.`;
  else if (put < 0) status = WANTS[life];
  else {
    status = gained > 0 ? `This turn earns ${plural(gained, 'point')}.` : wishLeft(now, put);
    if (gained > 0) tone = 'good';
  }

  return (
    <Board accent="leaf" width={460} className="toad">
      <Stats>
        <Stat label="Turn" value={`${Math.min(t + 1, TURNS)}/${TURNS}`} />
        <Stat label="Points" value={score.total} tone="accent" />
        <Stat label="Target" value={s.par} />
      </Stats>
      <Grid
        columns={N}
        label="Garden"
        maxCell={84}
        motion="place"
        className="tt-bed"
        regions={now.ground}
        cell={cell}
        onCell={live ? press : undefined}
        onKey={
          live
            ? (k) => {
                if (k !== 'Enter' || !ready) return false;
                finish();
                return true;
              }
            : undefined
        }
      />
      {!done && (
        <section className="tt-market" aria-label="Pairs on offer">
          <Row columns={3} className="tt-offers">
            {offers.map((p, k) => {
              const c = creatureOf(p);
              const lost = !suitsHere(base, p);
              return (
                <Tile
                  key={k}
                  className="tt-offer"
                  selected={k === pick}
                  onClick={live ? () => choose(k) : undefined}
                  label={`${pairName(p)}. ${lost ? 'No home for it.' : WANTS[c]}`}
                  caption={lost ? `No free ${low(GROUNDS[c])} for it` : WISH[c]}
                >
                  <Pair pair={p} />
                </Tile>
              );
            })}
          </Row>
          <div className="tt-next">
            {coming.length ? (
              <>
                <span>Next turn</span>
                <span
                  className="tt-coming"
                  role="img"
                  aria-label={`Next turn: ${coming.map(pairName).join('; ')}`}
                >
                  {coming.map((p, k) => (
                    <Pair key={k} pair={p} />
                  ))}
                </span>
              </>
            ) : (
              <span>This is the last turn.</span>
            )}
          </div>
        </section>
      )}
      <Controls status={status} tone={tone}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={pick < 0 && !(s.practice && t > 0)} onClick={back} />
            {s.practice && <HintButton onClick={advise}>Hint</HintButton>}
            <Button primary disabled={!ready} onClick={finish}>
              {ready && gained > 0 ? `Done +${gained}` : 'Done'}
            </Button>
          </>
        )}
      </Controls>
      <ul className="tt-key" aria-label="Scoring">
        {KINDS.map((k) => (
          <li key={k} data-on={k === life || undefined}>
            <span
              className="tt-key-row"
              role="img"
              aria-label={`${CREATURES[k]}s: ${plural(score.life[k], 'point')}`}
              title={WANTS[k]}
            >
              <Creature kind={k} happy={score.life[k] > 0} />
              <b>{score.life[k]}</b>
            </span>
            <span className="tt-wish">{WISH[k]}</span>
            <span
              className="tt-key-row"
              role="img"
              aria-label={`${GROUNDS[k]} patch of ${sizes[k]}: ${plural(score.ground[k], 'point')}`}
              title={`Your largest ${low(GROUNDS[k])} patch scores 2 a square from 3 squares up`}
            >
              <Swatch kind={k} />
              <span className="tt-size">{sizes[k] < 3 ? `${sizes[k]}/3` : `×${sizes[k]}`}</span>
              <b>{score.ground[k]}</b>
            </span>
          </li>
        ))}
      </ul>
    </Board>
  );
}
