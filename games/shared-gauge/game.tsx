import {
  Badge,
  type Beat,
  Board,
  Button,
  type CardFaces,
  CardTable,
  Controls,
  Council,
  defineGame,
  Hand,
  type HistoryCell,
  Private,
  Reference,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  Steady,
  Talk,
  type Tone,
  useBeat,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRecord,
  useSend,
  useTable,
  type ViewProps,
  VoteHistory,
  type VoteRound,
} from 'zolvery';
import { choose } from './bot';
import {
  ask,
  canAsk,
  cast,
  claim,
  couldHold,
  type Draw,
  give,
  given,
  handsFor,
  heldBack,
  MOST_GIVEN,
  ROLE_NAMES,
  ROUNDS,
  type Role,
  type Round,
  remaining,
  setup,
  signed,
  sum,
  type Table,
  tableFor,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Shared Gauge',
  description: 'Fill the village reservoir before hidden thieves drain it.',
  seats: [4, 6],
  serverHosted: true,
  settings: { record: recordSetting('Show past claims during play') },
  setup: ({ seats, random }) => setup(seats, random),
  turn,
  moves: {
    claim: (s, total: number, { seat }) => claim(s, seat, total),
    ask: (s, from: number, { seat }) => ask(s, seat, from),
    give: (s, card: number, { seat }) => give(s, seat, card),
  },
  view,
  end: (s) => {
    if (!s.winner) return null;
    const one = tableFor(s.roles.length).thieves === 1;
    return cast.win(
      s.roles,
      s.winner,
      s.winner === 'keeper' ? 'The Keepers win' : one ? 'The Thief wins' : 'The Thieves win',
    );
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ART = { keeper: 'drop', thief: 'sun' } as const;
const COLOR: Record<Role, string> = { keeper: 'var(--z-accent)', thief: 'var(--z-bad)' };

const spoken = (n: number) => (n > 0 ? `plus ${n}` : n < 0 ? `minus ${-n}` : 'zero');
const list = (cards: readonly number[]) => cards.map(signed).join(', ');
const clamp = (t: Table, n: number) => Math.max(0, Math.min(t.top, n));
const toneOf = (n: number): Tone => (n > 0 ? 'accent' : n < 0 ? 'bad' : 'soft');

const DROP = 'M0-9C3-5 6.5-1.5 6.5 2.5a6.5 6.5 0 0 1-13 0C-6.5-1.5-3-5 0-9z';

/** A card's face: its value over drops that fill or arrows that drain. */
function face(id: string) {
  const n = Number(id);
  const many = Math.abs(n);
  return (
    <svg viewBox="0 0 60 84" className="g-face" data-way={Math.sign(n)} aria-hidden="true">
      <rect width="60" height="84" className="g-face-bg" />
      <text x="30" y="38" textAnchor="middle">
        {signed(n)}
      </text>
      {n === 0 && <path d="M18 62h24" className="g-face-line" />}
      {Array.from({ length: many }, (_, i) => {
        const x = 30 + (i - (many - 1) / 2) * 16;
        return n > 0 ? (
          <path key={i} d={DROP} transform={`translate(${x} 62)`} className="g-face-drop" />
        ) : (
          <path key={i} d={`M${x} 54v16m-6-6 6 6 6-6`} className="g-face-line" />
        );
      })}
    </svg>
  );
}

const FACES: CardFaces<string> = {
  draw: face,
  name: (id) => {
    const n = Number(id);
    return `${spoken(n)}, ${n > 0 ? 'fills' : n < 0 ? 'drains' : 'changes nothing'}`;
  },
  back: 'Hidden card',
  className: 'g-card',
};

const onArc = (share: number, r: number) => {
  const a = Math.PI * (1 - share);
  return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 - r * Math.sin(a)).toFixed(2)}`;
};
const wedge = (from: number, to: number) =>
  `M${onArc(from, 94)}A94 94 0 0 1 ${onArc(to, 94)}L${onArc(to, 62)}A62 62 0 0 0 ${onArc(from, 62)}z`;

/** The reservoir as a dial, one notch per point. `aim` previews where a card would take it. */
function Gauge({
  t,
  value,
  aim,
  moved,
}: {
  t: Table;
  value: number;
  aim: number | null;
  moved?: number;
}) {
  const to = aim === null ? value : clamp(t, value + aim);
  return (
    <div
      className="g-gauge"
      role="img"
      aria-label={`Gauge at ${value} of ${t.top}`}
      data-end={value >= t.top ? 'full' : value <= 0 ? 'empty' : undefined}
    >
      <svg viewBox="0 0 200 112" aria-hidden="true">
        {Array.from({ length: t.top }, (_, i) => (
          <path
            key={i}
            className="g-notch"
            d={wedge(i / t.top, (i + 1) / t.top)}
            data-on={i < value || undefined}
            data-aim={i >= value && i < to ? 'up' : i >= to && i < value ? 'down' : undefined}
          />
        ))}
        <path className="g-rim" d={wedge(0, 1)} />
        <g className="g-needle" style={{ transform: `rotate(${(value / t.top) * 180}deg)` }}>
          <path d="M100 95 30 100 100 105z" />
        </g>
        <circle className="g-hub" cx="100" cy="100" r="9" />
      </svg>
      <div className="g-reading">
        <b key={value} className="z-bump">
          {value}
        </b>
        <span>/ {t.top}</span>
        {moved !== undefined && <Badge tone={toneOf(moved)}>{signed(moved)}</Badge>}
        {aim !== null && (
          <Badge tone={toneOf(aim)}>
            → {to}
            {to >= t.top ? ', full' : to <= 0 ? ', empty' : ''}
          </Badge>
        )}
      </div>
    </div>
  );
}

/** What a player's part in a round gives away. */
function read(r: Round, i: number, hand: number[] | null) {
  const said = r.claims[i]!;
  const out = given(r, i);
  const twins = r.claims.flatMap((c, j) => (j !== i && c === said ? [j] : []));
  const real = hand ? sum(hand) : null;
  const lied = real !== null ? real !== said : couldHold(said, out).length === 0;
  const held = !!hand && heldBack(hand, out);
  return { said, out, twins, real, lied, held };
}

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const t = tableFor(v.roles.length);
  const table = useTable();
  const cover = useCover();
  const open = cover.open;
  const record = useRecord();

  // Cards that arrive together land one by one, and a finished round stays a moment.
  const steps: { seat: number; k: number; n: number }[] = [];
  v.rounds.forEach((r, k) => {
    r.draws.forEach((d, n) => {
      steps.push({ seat: d.from, k, n: n + 1 });
    });
    if (k < v.rounds.length - 1) steps.push({ seat: -1, k: k + 1, n: 0 });
  });
  const pace = usePace(steps, 0, 700, true);
  const late = pace.shown < steps.length;
  const at = late ? steps[pace.shown - 1] : { k: v.rounds.length - 1, n: 0 };
  const k = at.k;
  const r: Round = late ? { ...v.rounds[k], draws: v.rounds[k].draws.slice(0, at.n) } : v.rounds[k];
  const obj = (i: number) => (table.name(i) === 'You' ? 'you' : table.name(i));
  const beat = useBeat(v, (a, b) => {
    const out: Beat[] = [];
    const j = a.rounds.length - 1;
    const was = a.rounds[j];
    const x = b.rounds[j];
    if (!x) return out;
    if (was.claims[0] === null && x.claims[0] !== null) {
      const clash = x.claims.flatMap((c, i) =>
        x.claims.indexOf(c) !== x.claims.lastIndexOf(c) ? [i] : [],
      );
      out.push({
        at: clash,
        text: clash.length ? 'Some claims clash.' : 'Every claim is in.',
        detail: clash.length
          ? `${clash
              .map((i, k) => (k && table.name(i) === 'You' ? 'you' : table.name(i)))
              .join(', ')
              .replace(/, ([^,]*)$/, ' and $1')} share a total. Each hand is dealt once.`
          : `Nobody claimed the same total. ${table.say(b.asker, 'ask', 'asks')} first.`,
        hit: 'Clash',
        tone: clash.length ? 'hold' : undefined,
        long: true,
      });
    }
    if (x.draws.length > was.draws.length) {
      const d = x.draws[x.draws.length - 1];
      const e = read(x, d.from, null);
      out.push({
        by: d.from,
        at: d.by,
        text: `${table.say(d.from, 'give', 'gives')} ${obj(d.by)} ${signed(d.card)}.`,
        detail: e.lied
          ? `That can't come from ${signed(e.said)}. ${table.say(d.from, 'lied', 'lied')}!`
          : `The gauge is at ${b.gauge} of ${t.top}.`,
        mark: signed(d.card),
        hit: 'Asked',
        tone: e.lied || d.card < 0 ? 'bad' : d.card > 0 ? 'good' : undefined,
        long: e.lied || !!b.winner,
      });
    } else if (b.phase === 'give' && a.phase !== 'give' && b.asker !== me) {
      out.push({
        by: b.asker,
        at: b.giver,
        text: `${table.say(b.asker, 'ask', 'asks')} ${obj(b.giver!)} for a card.`,
        detail: `${table.say(b.giver!, 'claimed', 'claimed')} ${signed(x.claims[b.giver!]!)}.`,
        mark: 'Asks',
        hit: 'Asked',
      });
    }
    if (b.rounds.length > a.rounds.length) {
      const caught = x.claims.flatMap((_, i) => {
        const h = given(x, i).length && (i !== me || open) ? x.hands[i] : null;
        if (!h) return [];
        const e = read(x, i, h);
        return e.lied || e.held ? [{ i, e }] : [];
      });
      out.push({
        at: caught.map((c) => c.i),
        text: caught.length
          ? `${caught.map((c) => `${table.name(c.i)} ${c.e.lied ? 'lied' : 'held back'}`).join(', ')}.`
          : 'Every hand shown was honest.',
        detail: caught.length
          ? caught
              .map(
                (c) =>
                  `${table.name(c.i)} claimed ${signed(c.e.said)} and had ${signed(c.e.real!)}`,
              )
              .join('. ') + '.'
          : `Round ${j + 2} begins.`,
        hit: 'Caught',
        tone: caught.length ? 'bad' : 'good',
        long: true,
      });
    }
    return out;
  });
  const busy = late || beat.busy || (pace.busy && !myTurn);
  const gauge = late
    ? clamp(
        t,
        t.start +
          sum(v.rounds.slice(0, k + 1).flatMap((x, j) => (j < k ? x : r).draws.map((d) => d.card))),
      )
    : v.gauge;

  const key = `${v.rounds.length}:${v.phase}:${steps.length}`;
  const [pick, setPick] = useDraft<number | null>(null, key);
  const [said, setSaid] = useDraft<number | null>(null, v.rounds.length);
  const [aim, setAim] = useDraft<number | null>(null, key);
  const [error, setError] = useDraft('', key);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeys((pressed) => {
    if (pressed === 'Escape') setPick(null);
  });

  const over = !!result && !busy;
  const role = me === null ? null : v.roles[me];
  const acting = myTurn && !result && !busy && me !== null;
  const claiming = !late && v.phase === 'claim' && !result;
  const asking = acting && v.phase === 'ask';
  const giving = acting && v.phase === 'give';
  useKeepFocus(acting && key);

  const names = (who: number[]) => who.map(obj).join(' and ');
  const hand = me === null ? null : r.hands[me];
  const total = hand ? sum(hand) : 0;
  const mine = hand && me !== null ? remaining(hand, given(r, me))! : [];
  const draft = said ?? total;
  /** A hand this viewer may look at now. */
  const seen = (x: Round, j: number, i: number) => {
    if (i === me && !open) return null;
    if (late && (j === k || (v.winner && !given(x, i).length)) && i !== me) return null;
    return x.hands[i];
  };

  const last: Draw | undefined = r.draws[r.draws.length - 1];
  const thieves = t.thieves === 1 ? 'One of you is' : 'Two of you are';
  /** Who was caught out in the round before this one. */
  const exposed = () => {
    const x = v.rounds[k - 1];
    const who = x.claims.flatMap((_, i) => {
      const h = given(x, i).length ? seen(x, k - 1, i) : null;
      if (!h) return [];
      const e = read(x, i, h);
      return e.lied ? [`${table.name(i)} lied`] : e.held ? [`${table.name(i)} held back`] : [];
    });
    return who.length
      ? `Round ${k}: ${who.join(', ')}.`
      : `Round ${k}: every hand shown was honest.`;
  };
  let news = last
    ? `${table.say(last.by, 'asked', 'asked')} ${obj(last.from)} and got ${signed(last.card)}.`
    : k > 0
      ? exposed()
      : `${thieves} secretly a Thief.`;
  if (over)
    news = !v.winner
      ? 'The game ended early.'
      : v.winner === 'keeper'
        ? 'The reservoir is full.'
        : gauge <= 0
          ? 'The reservoir ran dry.'
          : `The rounds ran out ${t.top - gauge} short of full.`;

  // Whoever claims the total this player truly holds must be lying.
  const copycats =
    hand && !over && r.claims[0] !== null
      ? r.claims.flatMap((c, i) => (i !== me && c === total ? [i] : []))
      : [];
  let secret = '';
  if (hand && !over && claiming && v.mine !== null) secret = `You claimed ${signed(v.mine)}.`;
  else if (hand && !over && r.claims[0] !== null) {
    const c = r.claims[me!]!;
    if (c !== total) secret = `You claimed ${signed(c)} but were dealt ${signed(total)}.`;
    else if (copycats.length)
      secret = `${copycats.map(table.name).join(' and ')} claimed your ${signed(total)}. That is a lie.`;
  }

  const waiting = v.ready.filter((x) => !x).length;
  let hint: string;
  if (busy) hint = 'Cards are coming in…';
  else if (acting && !open && !asking) hint = 'Show your role to see your cards.';
  else if (acting && claiming)
    hint = role === 'thief' ? 'Claim your total, or lie about it.' : 'Tell the table your total.';
  else if (asking)
    hint =
      pick === null
        ? 'Choose someone to ask for a card.'
        : `${table.name(pick)} will choose which card to give.`;
  else if (giving)
    hint =
      role === 'thief'
        ? `${table.name(v.asker)} asked you. Choose a card to give.`
        : `${table.name(v.asker)} asked you. Give your highest card.`;
  else if (claiming) hint = `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`;
  else if (v.phase === 'give')
    hint = `${table.say(v.asker, 'asked', 'asked')} ${obj(v.giver!)} for a card…`;
  else hint = `${table.name(v.asker)} is choosing whom to ask…`;

  const seat = (i: number): RosterSeat => {
    if (over) {
      const known = v.roles[i];
      return {
        id: known ?? undefined,
        art: known ? ART[known] : undefined,
        color: known ? COLOR[known] : undefined,
        role: known ? ROLE_NAMES[known] : '',
        tone: known === 'thief' ? 'bad' : undefined,
        won: !!v.winner && known === v.winner,
      };
    }
    const now = !busy && !claiming && (v.giver ?? v.asker) === i;
    // While claims are secret, seats still show how the last round went.
    const j = claiming ? k - 1 : k;
    const x = j === k ? r : v.rounds[j];
    const base: RosterSeat = {
      now,
      done: claiming && v.ready[i] && 'ready',
      mark: claiming && v.asker === i ? 'Asks first' : undefined,
    };
    if (!x || x.claims[0] === null) return base;
    const shown = claiming ? seen(x, j, i) : null;
    const e = read(x, i, shown);
    const clash = !e.lied && e.real === null && e.twins.length > 0;
    let note = e.out.length ? `Gave ${list(e.out)}` : '';
    if (e.lied) note = e.real !== null ? `Lied, had ${signed(e.real)}` : 'Lied';
    else if (e.held) note = 'Held back';
    else if (clash && !e.out.length)
      note = `Same as ${e.twins.length > 1 ? `${e.twins.length} others` : obj(e.twins[0])}`;
    else if (shown && e.out.length) note = 'Honest';
    const liar = open && !e.lied && copycats.includes(i);
    return {
      ...base,
      secret: liar ? 'Lying' : '',
      note: liar && !e.out.length ? '' : note,
      tone: e.lied || e.held ? 'bad' : clash && !liar ? 'hold' : undefined,
      mark: !claiming && !busy && e.out.length >= MOST_GIVEN ? 'Done' : base.mark,
      value: (
        <>
          <span className="z-hidden">{claiming ? 'Claimed ' : 'Claims '}</span>
          {signed(e.said)}
        </>
      ),
    };
  };

  const cell = (x: Round, j: number, i: number): HistoryCell => {
    const done = j < k || over;
    const e = read(x, i, done ? seen(x, j, i) : null);
    const words = [`claimed ${spoken(e.said)}`];
    if (e.lied) words.push(e.real !== null ? `held ${spoken(e.real)}` : 'a lie');
    if (e.out.length) words.push(`gave ${e.out.map(spoken).join(' and ')}`);
    if (e.held) words.push('held back a higher card');
    const clash = !e.lied && e.real === null && e.twins.length > 0;
    if (clash) words.push(`same claim as ${names(e.twins)}`);
    return {
      label: words.join(', '),
      tone:
        e.lied || e.held
          ? 'bad'
          : clash
            ? 'hold'
            : done && e.real !== null && e.out.length
              ? 'good'
              : undefined,
      show: (
        <span className="g-cell">
          <span>
            {e.lied ? (
              <>
                <s>{signed(e.said)}</s> {e.real !== null ? signed(e.real) : '✕'}
              </>
            ) : (
              <>
                {signed(e.said)}
                {clash && ' ?'}
              </>
            )}
          </span>
          <small>
            {e.out.length ? list(e.out) : '–'}
            {e.held && ' ↓'}
          </small>
        </span>
      ),
    };
  };

  let level = t.start;
  const past: VoteRound[] = [];
  for (let j = 0; j <= k; j++) {
    const x = j === k ? r : v.rounds[j];
    if (x.claims[0] === null) break;
    const moved = sum(x.draws.map((d) => d.card));
    level = clamp(t, level + moved);
    past.push({
      title: `Round ${j + 1}`,
      label: `Round ${j + 1}`,
      cells: x.claims.map((_, i) => cell(x, j, i)),
      outcome: {
        tone: toneOf(moved),
        text: `Gauge at ${level}`,
        art: <b>{level}</b>,
      },
    });
  }

  const title = !over
    ? `Round ${k + 1} of ${ROUNDS}`
    : !v.winner
      ? 'Game over'
      : !role
        ? 'All revealed'
        : role === v.winner
          ? 'You win'
          : 'You lose';
  const goal =
    role === 'keeper'
      ? `Fill the gauge to ${t.top} within ${ROUNDS} rounds.`
      : `Keep the gauge below ${t.top} for ${ROUNDS} rounds.${t.thieves > 1 ? ' Your fellow Thief is hidden too.' : ''}`;

  const showing = record && !(result && busy);
  const side = showing && (
    <div className="g-past">
      <VoteHistory
        rounds={past}
        title="Claims and cards"
        total="Gauge"
        empty="Each player's claims and the cards they gave will show here."
      />
      {past.length > 0 && (
        <p className="g-key">
          <span>
            <i data-tone="good" /> Honest
          </span>
          <span>
            <i data-tone="hold" /> ? Same claim
          </span>
          <span>
            <i data-tone="bad" /> <s>+2</s> Lied
          </span>
          <span>
            <i data-tone="bad" /> ↓ Held back
          </span>
        </p>
      )}
    </div>
  );
  const hands = !over && (
    <Reference title="Hands in play · one of each per round">
      <ul className="g-hands">
        {t.totals
          .slice()
          .reverse()
          .map((n) => {
            const who = r.claims.flatMap((c, i) => (c === n ? [i] : []));
            const told = r.claims[0] !== null;
            return (
              <li key={n} data-clash={who.length > 1 || undefined}>
                <b>{signed(n)}</b>
                <span className="g-could">
                  {handsFor(n).map((h) => (
                    <span key={h.join()}>{h.slice().reverse().map(signed).join(' ')}</span>
                  ))}
                </span>
                {told && (
                  <span className="g-who">
                    {who.length ? who.map(table.name).join(', ') : 'Nobody'}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </Reference>
  );

  const covered = acting && !open && !asking;
  const roster = (
    <Roster
      seat={seat}
      beat={beat}
      onPick={asking ? (i) => setPick(pick === i ? null : i) : undefined}
      canPick={(i) => me !== null && canAsk(r, me, i)}
      picked={asking ? pick : null}
    />
  );
  const cards = hand && !over && (
    <Private
      className="g-mine"
      label={open ? 'Only you see your cards' : 'Your cards are hidden'}
      aside={
        open && (
          <span className="g-total">
            {mine.length < hand.length ? 'Dealt total' : 'Total'} <b>{signed(total)}</b>
          </span>
        )
      }
    >
      <Hand
        cards={mine.map((c) => (open ? String(c) : null))}
        faces={FACES}
        layout="row"
        deal={k}
        label={open ? `Your hand, dealt as ${spoken(total)}` : 'Your hand'}
        onPlay={giving && open ? (c) => send(() => move('give', Number(c))) : undefined}
        onAim={giving && open ? (c) => setAim(c === null ? null : Number(c)) : undefined}
      />
    </Private>
  );
  const toGo = t.draws - r.draws.length;
  return (
    <Board width={showing ? 1040 : 680} accent="sky" className="gauge">
      <Council
        side={side}
        head={
          <RoleHeader
            title={title}
            step={over || claiming ? '' : `${toGo} ${toGo === 1 ? 'card' : 'cards'} to go`}
            prompt={hint}
            error={error || null}
            held={busy}
            beat={beat}
            active={acting}
            news={news}
            secret={secret}
            goal={goal}
            role={role && ROLE_NAMES[role]}
            art={role ? ART[role] : undefined}
            color={role ? COLOR[role] : undefined}
            cover={cover}
          />
        }
      >
        <CardTable label="Reservoir" className="g-table">
          <Gauge
            t={t}
            value={gauge}
            aim={giving && open ? aim : null}
            moved={
              beat.now &&
              last &&
              beat.by === last.from &&
              beat.now.hit === 'Asked' &&
              beat.now.mark !== 'Asks'
                ? last.card
                : undefined
            }
          />
        </CardTable>
        {!over && (hand || late) && (
          <div className="g-desk">
            {cards}
            <Steady className="g-act" height="var(--g-act)">
              {!(late || covered || asking || (acting && claiming)) && (
                <p className="g-idle" key={`${key}:${giving}`}>
                  {giving
                    ? 'Pick a card from your hand'
                    : claiming
                      ? 'Claims are sealed until everyone has spoken'
                      : v.phase === 'give' && !result
                        ? `${table.name(v.asker)} → ${table.name(v.giver!)}`
                        : last
                          ? `${table.name(last.from)} gave ${signed(last.card)}`
                          : 'No cards given yet'}
                </p>
              )}
              {(late || covered || asking || (acting && claiming)) && (
                <Controls>
                  {late && <Button onClick={pace.skip}>Skip ahead</Button>}
                  {covered && (
                    <Button primary onClick={cover.show}>
                      Show my role
                    </Button>
                  )}
                  {acting && claiming && open && (
                    <Talk
                      about={null}
                      claims={t.totals.map((n) => ({ value: String(n), label: signed(n) }))}
                      claim={String(draft)}
                      claimed
                      claimLabel="Claim a total"
                      onClaim={(c) => setSaid(Number(c))}
                      said={`My cards add up to ${signed(draft)}.`}
                      onSay={() => send(() => move('claim', draft))}
                    />
                  )}
                  {asking && (
                    <Button
                      primary
                      disabled={pick === null}
                      onClick={() => send(() => move('ask', pick!))}
                    >
                      {pick === null ? 'Choose a player' : `Ask ${table.name(pick)} for a card`}
                    </Button>
                  )}
                </Controls>
              )}
            </Steady>
          </div>
        )}
        {roster}
        {hands}
      </Council>
    </Board>
  );
}
