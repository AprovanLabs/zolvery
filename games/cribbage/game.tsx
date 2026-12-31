import { type CSSProperties, type ReactNode, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Card,
  CardChip,
  CardTable,
  defineGame,
  Hand,
  Heading,
  type PlayingCard,
  Reference,
  Row,
  Scorecard,
  type Seat,
  Seats,
  SeatTag,
  Stat,
  Status,
  seatColor,
  useDraft,
  useKeepFocus,
  usePace,
  usePick,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { decide } from './bot';
import {
  acting,
  LENGTHS,
  lay,
  next,
  open,
  outcome,
  type Peg,
  play,
  playable,
  type Shown,
  see,
  start,
} from './rules';
import { type Combo, count, pegged, sum } from './score';
import './style.css';

export const game = defineGame({
  name: 'Cribbage',
  description: 'Count to 31, make fifteens and pairs, and race your peg down the board.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'short', label: 'To 61 points' },
        { value: 'full', label: 'To 121 points' },
      ],
      default: 'short',
    },
    hints: {
      type: 'toggle',
      label: 'Show scoring hints',
      description:
        'Shows what your kept hand is worth and what a card would score before you play it.',
      default: true,
    },
  },
  setup: ({ settings, random }) => start(LENGTHS[String(settings.length)] ?? 61, random),
  turn: acting,
  moves: {
    lay(s, cards: PlayingCard[], { seat }) {
      lay(s, seat, cards);
    },
    play(s, card: PlayingCard, { seat }) {
      play(s, seat, card);
    },
    next: (s, _, { seat, random }) => next(s, seat, random),
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) =>
    v.phase === 'show' ? ['next'] : decide(v, seat, strength, random),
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
const told = (combos: Combo[]) => combos.map((c) => `${c.label} for ${c.points}`).join(', ');

function Pegboard({ scores, back, target }: { scores: number[]; back: number[]; target: number }) {
  const table = useTable();
  const at = (n: number) => `${(Math.min(n, target) / target) * 100}%`;
  const groups = (target - 1) / (target > 61 ? 10 : 5);
  return (
    <div
      className="cr-board"
      role="img"
      aria-label={`Pegboard to ${target}: ${scores.map((p, i) => `${table.name(i)} ${p}`).join(', ')}`}
    >
      {scores.map((p, i) => (
        <div key={i} className="cr-lane" style={tint(i)}>
          <span className="cr-holes">
            {Array.from({ length: groups }, (_, k) => (
              <i key={k}>
                <u />
                <u />
                <u />
                <u />
                <u />
              </i>
            ))}
          </span>
          <span className="cr-trail" style={{ width: at(p) }} />
          {back[i] < p && <span className="cr-peg" data-back style={{ left: at(back[i]) }} />}
          <span className="cr-peg" style={{ left: at(p) }} />
        </div>
      ))}
      <b className="cr-goal">{target}</b>
    </div>
  );
}

function Combos({
  combos,
  lit,
  onLit,
}: {
  combos: Combo[];
  lit?: number | null;
  onLit?: (i: number | null) => void;
}) {
  if (!combos.length) return <span className="cr-none">No points</span>;
  return (
    <span className="cr-combos">
      {combos.map((c, i) =>
        onLit ? (
          <button
            key={i}
            type="button"
            className="cr-combo"
            aria-pressed={lit === i}
            onClick={() => onLit(lit === i ? null : i)}
          >
            {c.label} <b>{c.points}</b>
          </button>
        ) : (
          <span key={i} className="cr-combo">
            {c.label} <b>{c.points}</b>
          </span>
        ),
      )}
    </span>
  );
}

function Show({ shown, starter }: { shown: Shown[]; starter: PlayingCard }) {
  const table = useTable();
  const [lit, setLit] = useState<{ row: number; i: number } | null>(null);
  return (
    <div className="cr-show">
      {shown.map((h, row) => {
        const on = lit?.row === row ? lit.i : null;
        const cards = on === null ? null : h.combos[on].cards;
        const face = (c: PlayingCard) => (
          <span key={c} className="cr-face" data-off={(cards && !cards.includes(c)) || undefined}>
            <Card card={c} small />
          </span>
        );
        return (
          <section key={row} className="cr-row">
            <div className="cr-head">
              <SeatTag seat={h.seat}>
                {h.crib ? `${table.whose(h.seat)} crib` : table.name(h.seat)}
              </SeatTag>
              <b>{h.points}</b>
            </div>
            <div className="cr-body">
              <div className="cr-five">
                {h.cards.map(face)}
                <span className="cr-cut">{face(starter)}</span>
              </div>
              <Combos
                combos={h.combos}
                lit={on}
                onLit={(i) => setLit(i === null ? null : { row, i })}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}

const GUIDE = [
  { label: 'Fifteen', value: 2 },
  { label: 'Pair', value: 2 },
  { label: 'Three of a kind', value: 6 },
  { label: 'Run of 3 or more', value: '1 a card' },
  { label: 'Thirty-one in play', value: 2 },
  { label: 'Go or last card', value: 1 },
  { label: 'Flush in hand', value: '4 or 5' },
  { label: 'Jack in the starter’s suit', value: 1 },
];

export default function View({ state, me, result, move, settings, seq }: ViewProps<typeof game>) {
  const { hand, target, dealer, phase, starter, cards, gave, laid } = state;
  const hints = settings.hints !== false;
  const table = useTable();
  const [error, setError] = useDraft('');
  const [aim, setAim] = useState<PlayingCard | null>(null);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const pick = usePick(cards, 2, hand);

  const pace = usePace(state.pegs, hand, 750);
  const busy = pace.busy;
  const pegs = state.pegs.slice(0, pace.shown);
  const last: Peg | undefined = pegs[pegs.length - 1];
  const showing = phase === 'show' && !busy;
  const over = !!result && !busy;
  const active = table.active && !busy;
  const laying = active && phase === 'crib';
  const playing = active && phase === 'play';
  useKeepFocus(active && `${seq}`);

  const scores = state.scores.slice();
  const back = state.back.slice();
  const left = state.left.slice();
  if (busy) {
    for (const h of [...state.shown].reverse()) scores[h.seat] -= h.points;
    for (const p of state.pegs.slice(pace.shown)) {
      scores[p.seat] -= sum(p.combos);
      left[p.seat]++;
    }
    for (const i of [0, 1]) {
      scores[i] = Math.max(0, scores[i]);
      back[i] = Math.min(back[i], scores[i]);
    }
  }

  const seqNow = open(pegs).map((p) => p.card);
  const total = last && !last.closed ? last.count : 0;
  const can = playing ? playable(cards, total) : [];
  // A closed count stays in sight until the next one starts.
  const run = last ? pegs.filter((p) => p.round === last.round) : [];
  const cribOf = `${table.whose(dealer)} crib`;

  const kept = cards.filter((c) => !pick.has(c));
  const preview = laying && pick.full && hints ? count(kept, null) : null;
  const aimed = playing && hints && aim && can.includes(aim) ? pegged([...seqNow, aim]) : [];

  const news = (p: Peg): ReactNode => (
    <>
      {table.name(p.seat)} played <CardChip card={p.card} />.
      {p.combos.length > 0 && ` ${told(p.combos)}.`}
    </>
  );

  let hint: ReactNode;
  if (error) hint = error;
  else if (over) {
    const w = result!.winners[0];
    hint =
      result!.forfeit !== undefined || w === undefined
        ? 'The game ended early.'
        : `${table.say(w, 'reach', 'reaches')} ${target} first.`;
  } else if (showing)
    hint = active
      ? `${table.say(1 - dealer, 'get', 'gets')} the crib next.`
      : `Waiting for ${table.name(1 - (me ?? 0))}…`;
  else if (phase === 'crib')
    hint = laying
      ? pick.full
        ? `Put these two in ${dealer === me ? 'your crib' : cribOf}?`
        : `Choose two cards for ${dealer === me ? 'your crib' : cribOf}.`
      : `Waiting for ${table.name(laid[0] ? 1 : 0)} to choose…`;
  else if (!last) {
    const lead = playing ? 'Lead the first card.' : table.waiting;
    hint =
      starter?.[0] === 'J'
        ? `A jack was cut. ${table.say(dealer, 'score', 'scores')} 2. ${lead}`
        : playing
          ? `${table.turnOf(me!)} ${lead}`
          : lead;
  } else if (!playing) hint = news(last);
  else if (aimed.length) hint = `${told(aimed)}.`;
  else if (last.closed)
    hint = <>{last.seat === me ? `${told(last.combos)}.` : news(last)} Start a new count.</>;
  else if (last.seat === me)
    hint = [
      last.combos.length ? `${told(last.combos)}.` : '',
      left[1 - last.seat] ? `${table.name(1 - last.seat)} says go.` : '',
      'Play again.',
    ]
      .filter(Boolean)
      .join(' ');
  else
    hint = (
      <>
        {news(last)} {table.turnOf(me!)}
      </>
    );

  const notes = [0, 1].map((i) => {
    const bits: string[] = [];
    if (i === dealer) bits.push('Crib');
    if (phase !== 'crib' && !showing && !over)
      bits.push(`${left[i]} card${left[i] === 1 ? '' : 's'}`);
    return bits.join(' · ') || '\u00a0';
  });

  const inCrib = laid.filter(Boolean).length * 2;

  return (
    <Board accent="stone" width={600} className="crib">
      <Seats
        scores={scores}
        notes={notes}
        turn={busy ? (pace.next !== null ? [pace.next] : []) : undefined}
        label="Scores"
      />
      <Pegboard scores={scores} back={back} target={target} />

      <CardTable className="cr-table">
        {showing ? (
          <Show shown={state.shown} starter={starter!} />
        ) : phase === 'crib' ? (
          <div className="cr-deal">
            <div className="cr-slot">
              <Card card={null} />
              <span>Starter</span>
            </div>
            <div className="cr-middle">
              {preview ? (
                <>
                  <Stat big label="Kept cards, before the cut" value={sum(preview)} />
                  {preview.length > 0 && <Combos combos={preview} />}
                </>
              ) : (
                <Heading kicker={`Hand ${hand + 1}`}>{cribOf}</Heading>
              )}
            </div>
            <div className="cr-slot">
              {laying && pick.picked.length ? (
                <span className="cr-gave">
                  {pick.picked.map((c) => (
                    <Card key={c} card={c} small />
                  ))}
                </span>
              ) : inCrib ? (
                <Card card={null} label={`Crib, ${inCrib} cards`} />
              ) : (
                <Card slot />
              )}
              <span>Crib</span>
            </div>
          </div>
        ) : (
          <>
            <div className="cr-deal">
              <div className="cr-slot">
                <Card card={starter} />
                <span>Starter</span>
              </div>
              <div className="cr-middle">
                <Stat big label="Count" value={last ? last.count : 0} />
                <span className="cr-got">
                  {last?.combos.map((c, i) => (
                    <Badge key={`${pegs.length}.${i}`}>
                      {c.label} +{c.points}
                    </Badge>
                  ))}
                </span>
              </div>
              <div className="cr-slot">
                {gave.length ? (
                  <span className="cr-gave">
                    {gave.map((c) => (
                      <Card key={c} card={c} small />
                    ))}
                  </span>
                ) : (
                  <Card card={null} />
                )}
                <span>{gave.length ? 'You gave' : 'Crib'}</span>
              </div>
            </div>
            <ol className="cr-seq" aria-label="Cards played">
              {run.map((p) => (
                <li key={p.card} style={tint(p.seat)} data-closed={last!.closed || undefined}>
                  <Card card={p.card} />
                  <i title={table.name(p.seat)}>{p.count}</i>
                </li>
              ))}
              {!run.length && (
                <li>
                  <Card slot />
                  <i>&nbsp;</i>
                </li>
              )}
            </ol>
          </>
        )}
      </CardTable>

      <Status error={!!error} turn={active && me} done={over}>
        {hint}
      </Status>

      {showing && !over && active && (
        <Button primary onClick={() => send(() => move('next'))}>
          Deal hand {hand + 2}
        </Button>
      )}

      {me !== null && !showing && (
        <Hand
          cards={cards}
          deal={hand}
          {...(laying
            ? {
                onPlay: (c: PlayingCard) => {
                  if (pick.full && !pick.has(c)) setError('Tap a chosen card to take it back.');
                  else {
                    setError('');
                    pick.toggle(c);
                  }
                },
                selected: pick.has,
              }
            : {})}
          {...(playing
            ? {
                onPlay: (c: PlayingCard) => {
                  setAim(null);
                  send(() => move('play', c));
                },
                playable: (c: PlayingCard) => can.includes(c),
                onAim: setAim,
                onRefuse: () => setError('That would take the count past 31.'),
              }
            : {})}
          empty="All your cards are played"
        />
      )}

      {laying && (
        <Row>
          <Button
            primary
            disabled={!pick.full}
            onClick={() => send(() => move('lay', pick.picked))}
          >
            Put in crib
          </Button>
        </Row>
      )}

      {!over && !showing && (
        <Reference title="Scoring">
          <Scorecard rows={GUIDE} />
        </Reference>
      )}
    </Board>
  );
}
