import { useState } from 'react';
import {
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  Meter,
  Scorecard,
  type Seat,
  Status,
  seatOrder,
  TableBar,
  useDraft,
  useKeepFocus,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Arrow, FACES, KindMark, LoomMark, nameOf, SpoolMark } from './art';
import { choose } from './bot';
import {
  acting,
  type Cloth,
  clothOf,
  describe,
  gain,
  HAND,
  isLoom,
  KIND_NAMES,
  keep,
  kindOf,
  nextSeat,
  outcome,
  points,
  ROUNDS,
  roundOf,
  see,
  start,
  threadOf,
  total,
  type Weave,
  weave,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Spool and Loom',
  description: 'Keep a card, pass the rest, and match thread with looms.',
  seats: [3, 5],
  setup: ({ seats, random }) => start(seats, random),
  turn: acting,
  moves: {
    keep(s, card: Weave, { seat, random }) {
      keep(s, seat, card, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => ['keep', choose(v, seat, strength, random)],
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

const KIND_IDS = [0, 1, 2];
const looms = (n: number) => `${n} ${n === 1 ? 'loom' : 'looms'}`;
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

/** What a card just kept added, such as `+2` beside its symbol. */
function Kept({ card }: { card: Weave }) {
  return (
    <span className="sl-kept">
      {isLoom(card) ? <LoomMark /> : `+${threadOf(card)}`}
      <KindMark kind={kindOf(card)} />
    </span>
  );
}

function Cell({
  cloth,
  kind,
  fresh,
  preview,
}: {
  cloth: Cloth;
  kind: number;
  fresh: boolean;
  preview: boolean;
}) {
  const t = cloth[kind];
  const l = cloth[kind + 3];
  return (
    <span
      key={`${t}x${l}`}
      className={fresh && !preview ? 'sl-cell z-bump' : 'sl-cell'}
      aria-hidden="true"
      data-empty={(!t && !l) || undefined}
      data-preview={preview || undefined}
    >
      <span className="sl-sum">
        {t}
        <i>×</i>
        <span className="sl-looms" data-none={!l || undefined}>
          {l}
        </span>
      </span>
      <small>{points(cloth, kind)}</small>
    </span>
  );
}

function advice(cloth: Cloth, card: Weave) {
  const k = kindOf(card);
  const kind = KIND_NAMES[k].toLowerCase();
  const got = gain(cloth, card);
  if (got) return `${describe(card).replace(/^a/, 'A')} adds ${pts(got)} now.`;
  return isLoom(card)
    ? `Every ${kind} thread you keep will score ${cloth[k + 3] + 1}.`
    : `You need a ${kind} loom to score this.`;
}

export default function View({ state: v, me, seats, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const n = v.kept.length;
  const done = v.kept[0].length;
  const round = roundOf(done);
  const step = done % HAND;
  const choosing = table.active && me !== null;
  const [lifted, setLifted] = useState<Weave | null>(null);
  const [aim, setAim] = useDraft<Weave | null>(null, done);
  const [error, setError] = useDraft('', done);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(choosing && done);

  const held = choosing ? lifted : null;
  const shown = me === null || result ? null : (v.mine ?? held ?? (choosing ? aim : null));
  const play = (c: Weave) => {
    if (choosing) send(() => move('keep', c));
  };

  const cloths = v.kept.map(clothOf);
  const to = me !== null && !result ? nextSeat(me, n, round) : null;
  // Cards kept on the latest turn: two when a round has just ended.
  const recent = !done ? 0 : step === 0 ? 2 : 1;
  const order = me === null ? seatOrder(n) : seatOrder(n, me + 1);
  if (result) order.sort((a, b) => total(cloths[b]) - total(cloths[a]));

  const row = (s: Seat) => {
    const latest = v.kept[s].slice(done - recent);
    const preview = s === me ? shown : null;
    const cloth = cloths[s].slice();
    if (preview) weave(cloth, preview);
    const won = !!result && result.winners.includes(s) && result.winners.length < n;
    const ready = !result && v.ready[s] && !seats[s]?.bot;
    const said = KIND_IDS.map(
      (k) => `${KIND_NAMES[k]} ${cloth[k]} thread × ${looms(cloth[k + 3])} = ${points(cloth, k)}`,
    ).join(', ');
    const name = `${table.name(s)}: ${pts(total(cloth))}. ${said}.${latest.length ? ` Just kept ${latest.map(describe).join(' and ')}.` : ''}${s === to ? ' Gets your cards.' : ''}${ready ? ' Ready.' : ''}${won ? ' Winner.' : ''}`;
    return {
      total: s === me && !result,
      label: (
        <span
          className="sl-who"
          data-me={s === me || undefined}
          data-to={s === to || undefined}
          data-won={won || undefined}
        >
          <span className="z-hidden">{name}</span>
          <span className="sl-name" aria-hidden="true">
            <span>{table.name(s)}</span>
            {s === to && (
              <span className="sl-to" title="Gets your cards">
                <Arrow />
              </span>
            )}
            {ready && <span className="sl-ready">✓</span>}
            {won && <span className="sl-won">Won</span>}
          </span>
          <span className="sl-note" aria-hidden="true">
            {latest.map((c, i) => (
              <Kept key={i} card={c} />
            ))}
          </span>
        </span>
      ),
      value: [
        ...KIND_IDS.map((k) => (
          <Cell
            key={k}
            cloth={cloth}
            kind={k}
            fresh={latest.some((c) => kindOf(c) === k)}
            preview={!!preview && kindOf(preview) === k}
          />
        )),
        <span
          key={total(cloth)}
          className={preview ? 'sl-total' : 'sl-total z-bump'}
          aria-hidden="true"
          data-preview={preview ? true : undefined}
        >
          {total(cloth)}
        </span>,
      ],
    };
  };

  const waiting = seatOrder(n).filter((s) => !v.ready[s]);
  const waitFor =
    waiting.length === 1
      ? `Waiting for ${table.name(waiting[0])}…`
      : waiting.length === 2
        ? `Waiting for ${table.name(waiting[0])} and ${table.name(waiting[1])}…`
        : `Waiting for ${waiting.length} players…`;

  let hint: string;
  if (result) hint = result.forfeit !== undefined ? 'The match ended early.' : '';
  else if (me === null) hint = waiting.length === n ? 'Everyone is choosing…' : waitFor;
  else if (!choosing) hint = v.mine ? `You kept ${describe(v.mine)}. ${waitFor}` : waitFor;
  else if (shown) hint = advice(cloths[me], shown);
  else if (!done) hint = 'Choose a card to keep. Thread × looms = points.';
  else if (step === 0)
    hint = `The last card, ${describe(v.kept[me][done - 1])}, is yours. Round 2 passes the other way.`;
  else if (step === HAND - 2) hint = 'Choose one to keep. The other goes to your neighbor.';
  else hint = 'Choose a card to keep.';

  const keptAt = v.mine ? v.hand.indexOf(v.mine) : -1;

  return (
    <Board accent="sea" width={560} className="spool-loom">
      <TableBar>
        <span>{result ? 'Final scores' : `Round ${round + 1} of ${ROUNDS}`}</span>
        {!result && <Meter label="Cards kept this round" hideLabel value={step} max={HAND} />}
        {!result && (
          <span className="sl-pass">
            {me === null ? (
              `Pick ${step + 1} of ${HAND - 1}`
            ) : (
              <>
                <Arrow />
                <span>Pass to {table.name(to!)}</span>
              </>
            )}
          </span>
        )}
      </TableBar>
      <CardTable label="Everyone's thread and looms" className="sl-table">
        <div className="sl-key" aria-hidden="true">
          <span>
            <SpoolMark /> Thread
          </span>
          <i>×</i>
          <span>
            <LoomMark /> Looms
          </span>
          <i>=</i>
          <span>Points</span>
        </div>
        <Scorecard
          className="sl-scores"
          columns={[
            ...KIND_IDS.map((k) => (
              <span key={k} className="sl-head" aria-hidden="true">
                <KindMark kind={k} />
                {KIND_NAMES[k]}
              </span>
            )),
            <span key="t" className="sl-head" aria-hidden="true">
              Total
            </span>,
          ]}
          rows={order.map(row)}
        />
      </CardTable>
      {me !== null && !result && (
        <Hand
          cards={v.hand}
          faces={FACES}
          layout="rack"
          size={84}
          deal={round}
          group={kindOf}
          confirm={choosing}
          onLift={(c) => setLifted(c)}
          onAim={choosing ? setAim : undefined}
          onPlay={play}
          playable={choosing ? undefined : (_, i) => i === keptAt}
          selected={choosing ? undefined : (_, i) => i === keptAt}
        />
      )}
      {(hint || error) && (
        <Status className="sl-hint" error={!!error} done={!!result}>
          {error || hint}
        </Status>
      )}
      {me !== null && !result && (
        <Button primary className="sl-keep" disabled={!held} onClick={() => held && play(held)}>
          {held ? `Keep ${nameOf(held).toLowerCase()}` : choosing ? 'Choose a card' : 'Waiting…'}
        </Button>
      )}
    </Board>
  );
}
