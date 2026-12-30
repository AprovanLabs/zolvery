import {
  Badge,
  Board,
  Button,
  type CardFaces,
  CardTable,
  Controls,
  Council,
  defineGame,
  Figure,
  Hand,
  type HistoryCell,
  Panel,
  RoleHeader,
  Roster,
  type RosterSeat,
  type RosterTag,
  SIDE_WINS,
  Status,
  Talk,
  type Tone,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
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
const cardsLeft = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'} left`;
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
function Gauge({ t, value, aim }: { t: Table; value: number; aim: number | null }) {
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

  // Cards that arrive together land one by one, and a finished round stays a moment.
  const steps: { seat: number; k: number; n: number }[] = [];
  v.rounds.forEach((r, k) => {
    r.draws.forEach((d, n) => {
      steps.push({ seat: d.from, k, n: n + 1 });
    });
    if (k < v.rounds.length - 1) steps.push({ seat: -1, k: k + 1, n: 0 });
  });
  const pace = usePace(steps, 0, 700);
  const late = pace.shown < steps.length;
  const at = late ? steps[pace.shown - 1] : { k: v.rounds.length - 1, n: 0 };
  const k = at.k;
  const r: Round = late ? { ...v.rounds[k], draws: v.rounds[k].draws.slice(0, at.n) } : v.rounds[k];
  const busy = late || (pace.busy && !myTurn);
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

  const obj = (i: number) => (table.name(i) === 'You' ? 'you' : table.name(i));
  const names = (who: number[]) => who.map(obj).join(' and ');
  const hand = me === null ? null : r.hands[me];
  const total = hand ? sum(hand) : 0;
  const mine = hand && me !== null ? remaining(hand, given(r, me))! : [];
  const draft = said ?? total;
  const left = (ROUNDS - 1 - k) * t.draws + t.draws - r.draws.length;
  /** A hand this viewer may look at now. */
  const seen = (x: Round, j: number, i: number) => {
    if (i === me && !open) return null;
    if (late && (j === k || (v.winner && !given(x, i).length)) && i !== me) return null;
    return x.hands[i];
  };

  const all: Draw[] = v.rounds
    .slice(0, k)
    .flatMap((x) => x.draws)
    .concat(r.draws);
  const last = all[all.length - 1];
  const thieves = t.thieves === 1 ? 'One of you is' : 'Two of you are';
  let news = last
    ? `${table.say(last.by, 'asked', 'asked')} ${obj(last.from)} and got ${signed(last.card)}.`
    : `${thieves} secretly a Thief.`;
  if (claiming && k > 0) news = `Round ${k} is over. Everyone who gave a card shows their hand.`;
  if (over)
    news = !v.winner
      ? 'The game ended early.'
      : v.winner === 'keeper'
        ? 'The reservoir is full.'
        : gauge <= 0
          ? 'The reservoir ran dry.'
          : `The rounds ran out ${t.top - gauge} short of full.`;

  let secret = '';
  if (hand && !over && r.claims[0] !== null) {
    const { twins, said: c } = read(r, me!, hand);
    if (c !== total) secret = `You were really dealt ${signed(total)}.`;
    else if (twins.length)
      secret = `${twins.map(table.name).join(' and ')} claimed your ${signed(total)}. That is a lie.`;
  }

  const waiting = v.ready.filter((x) => !x).length;
  let hint: string;
  if (over) hint = v.winner ? 'Every role and hand is revealed.' : '';
  else if (busy) hint = 'Cards are coming in…';
  else if (acting && !open && !asking) hint = 'Show your role to see your cards.';
  else if (acting && claiming)
    hint = role === 'thief' ? 'Claim your total, or lie about it.' : 'Tell the table your total.';
  else if (asking)
    hint =
      pick === null
        ? 'Your turn. Choose someone to ask for a card.'
        : `${table.name(pick)} will choose which card to give.`;
  else if (giving)
    hint =
      role === 'thief'
        ? `${table.name(v.asker)} asked you. Choose a card to give.`
        : `${table.name(v.asker)} asked you. Give your highest card.`;
  else if (claiming)
    hint = `${v.mine !== null && open ? `You claimed ${signed(v.mine)}. ` : ''}Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`;
  else if (v.phase === 'give')
    hint = `${table.say(v.asker, 'asked', 'asked')} ${obj(v.giver!)} for a card…`;
  else hint = `${table.name(v.asker)} is choosing whom to ask…`;

  /** The latest round before `before` in which `i` was caught out. */
  const caught = (i: number, before: number) => {
    for (let j = before - 1; j >= 0; j--) {
      const x = v.rounds[j];
      const h = given(x, i).length ? seen(x, j, i) : null;
      if (!h) continue;
      const e = read(x, i, h);
      if (e.lied) return `Lied in round ${j + 1}`;
      if (e.held) return `Held back in round ${j + 1}`;
    }
    return '';
  };

  const seat = (i: number): RosterSeat => {
    const known = v.roles[i] && (open || (over && v.winner)) ? v.roles[i] : null;
    const tags: RosterTag[] = [];
    const now = !over && !busy && !claiming && (v.giver ?? v.asker) === i;
    let line = '';
    let note = '';
    // While claims are secret, seats still show how the last round went.
    const j = claiming ? k - 1 : k;
    const x = j === k ? r : v.rounds[j];
    if (x && x.claims[0] !== null) {
      const shown = claiming || over ? seen(x, j, i) : null;
      const e = read(x, i, shown);
      line = `${claiming ? 'Claimed' : 'Claims'} ${signed(e.said)}`;
      if (e.lied && e.real !== null) line = `Said ${signed(e.said)}, had ${signed(e.real)}`;
      const asked = x.draws.filter((d) => d.by === i).map((d) => d.from);
      if (!busy && !over && v.giver !== null && v.asker === i) asked.push(v.giver);
      if (asked.length) note = `Asked ${names(asked)}`;
      if (e.out.length) tags.push({ text: `Gave ${list(e.out)}`, tone: toneOf(sum(e.out)) });
      if (e.lied) tags.push({ text: 'Lied', tone: 'bad' });
      else if (e.held) tags.push({ text: 'Held back', tone: 'bad' });
      else if (e.twins.length && e.real === null)
        tags.push({
          text: `Same as ${e.twins.length > 1 ? `${e.twins.length} others` : obj(e.twins[0])}`,
          tone: 'hold',
        });
      else if (shown && e.out.length && !over) tags.push({ text: 'Honest', tone: 'good' });
    }
    // While claims are secret, the last round speaks for itself unless it was clean.
    if (!over && !tags.some((g) => g.text === 'Lied' || g.text === 'Held back')) {
      const before = caught(i, claiming ? k - 1 : k);
      if (before) tags.push({ text: before, tone: 'bad' });
    }
    if (claiming && !note) note = v.ready[i] ? 'Ready' : 'Choosing…';
    if (over && known) {
      if (line) note = line.replace('Claims ', 'Claimed ');
      line = ROLE_NAMES[known];
    }
    const full = !claiming && given(r, i).length >= MOST_GIVEN;
    return {
      id: known ?? undefined,
      art: known ? ART[known] : undefined,
      color: known ? COLOR[known] : undefined,
      role: line,
      note,
      now,
      done: claiming && v.ready[i] && note !== 'Ready' && 'ready',
      mark: over
        ? undefined
        : claiming && v.asker === i
          ? 'Asks first'
          : now
            ? v.giver === null
              ? 'Asking'
              : 'Giving'
            : full && !busy
              ? 'Done'
              : undefined,
      won: over && !!v.winner && v.roles[i] === v.winner,
      tags,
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
      ? `Fill the gauge to ${t.top} before the rounds run out.`
      : `Keep the gauge below ${t.top}.${t.thieves > 1 ? ' Your fellow Thief is hidden too.' : ''}`;

  const side = (
    <>
      <div className="g-past">
        <VoteHistory
          rounds={past}
          title="Claims so far"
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
      <Panel title="Hands in play" aside={<small className="g-once">One of each per round</small>}>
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
      </Panel>
    </>
  );

  const covered = acting && !open && !asking;
  // The hand comes first while the move is about one's own cards.
  const handFirst = acting && !asking;
  const roster = (
    <Roster
      key="roster"
      seat={seat}
      onPick={asking ? (i) => setPick(pick === i ? null : i) : undefined}
      canPick={(i) => me !== null && canAsk(r, me, i)}
      picked={asking ? pick : null}
    />
  );
  const cards = hand && !over && (
    <div key="hand" className="g-mine">
      <Hand
        cards={mine.map((c) => (open ? String(c) : null))}
        faces={FACES}
        layout="row"
        deal={k}
        label={open ? `Your hand, dealt as ${spoken(total)}` : 'Your hand'}
        onPlay={giving && open ? (c) => send(() => move('give', Number(c))) : undefined}
        onAim={giving && open ? (c) => setAim(c === null ? null : Number(c)) : undefined}
      />
      {open && (
        <p className="g-total">
          <span>{mine.length < hand.length ? 'Dealt total' : 'Your total'}</span>
          <b>{signed(total)}</b>
        </p>
      )}
    </div>
  );
  return (
    <Board width={1040} accent="sky" className="gauge">
      <Council side={side}>
        <RoleHeader
          title={title}
          step={over ? '' : claiming ? 'Claims' : cardsLeft(left)}
          news={news}
          secret={secret}
          goal={goal}
          role={role && ROLE_NAMES[role]}
          art={role ? ART[role] : undefined}
          color={role ? COLOR[role] : undefined}
          cover={cover}
        />
        <CardTable label="Reservoir" className="g-table">
          <Gauge t={t} value={gauge} aim={giving && open ? aim : null} />
          <div className="g-given">
            <ul className="g-ends">
              <li>
                <Figure name="drop" size={20} />
                <span>
                  Keepers win at <b>{t.top}</b>
                </span>
              </li>
              <li>
                <Figure name="sun" size={20} />
                <span>
                  {t.thieves === 1 ? 'Thief wins' : 'Thieves win'} at <b>0</b> or after round{' '}
                  <b>{ROUNDS}</b>
                </span>
              </li>
            </ul>
            <p className="g-label">
              {claiming
                ? `${t.draws} cards will be given this round`
                : `Given this round · ${r.draws.length} of ${t.draws}`}
            </p>
            {!claiming && (
              <Hand
                cards={r.draws.map((d) => String(d.card))}
                faces={FACES}
                layout="row"
                small
                slots={over ? 0 : t.draws - r.draws.length}
                deal={k}
                label="Cards given this round"
              />
            )}
          </div>
        </CardTable>
        {!handFirst && roster}
        {(hint || error) && (
          <Status error={!!error} turn={acting && !covered ? me : null}>
            {error || hint}
          </Status>
        )}
        {handFirst && cards}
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
        {handFirst ? roster : cards}
      </Council>
    </Board>
  );
}
