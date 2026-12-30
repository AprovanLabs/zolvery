import { useState } from 'react';
import {
  Badge,
  Board,
  Button,
  CardChip,
  CardTable,
  Choice,
  Controls,
  Council,
  cardName,
  countVotes,
  defineGame,
  discussionSetting,
  Figure,
  type FigureName,
  Hand,
  Meter,
  Panel,
  type Play,
  type PlayingCard,
  Reveal,
  RoleHeader,
  Roster,
  type RosterSeat,
  type RosterTag,
  rankValue,
  type Seat,
  Seats,
  SIDE_WINS,
  type Stance,
  Status,
  seatColor,
  sortHand,
  suitName,
  suitOf,
  suspectCount,
  Talk,
  Trick,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useStanceWords,
  useTable,
  useTrick,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  cast,
  type Done,
  GOAL,
  inRange,
  isSteady,
  LEGS,
  LIMIT,
  legal,
  legOf,
  PER_LEG,
  playCard,
  type Range,
  type Role,
  type Statement,
  setup,
  speak,
  TRICKS,
  taken,
  tally,
  total,
  turn,
  view,
  vote,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Even Keel',
  description: 'Add up each trick to keep the ship level, and find the stowaway tipping it.',
  seats: [3, 5],
  serverHosted: true,
  settings: { talk: discussionSetting('Statements in turn') },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    play: (s, card: PlayingCard, { seat, random }) => playCard(s, seat, card, random),
    speak: (s, said: Statement, { seat }) => speak(s, seat, said),
    vote: (s, target: Seat, { seat }) => vote(s, seat, target),
  },
  view,
  end: (s) => {
    if (!s.outcome) return null;
    const { side, home } = s.outcome;
    const label = home
      ? 'The crew sails home'
      : side === 'crew'
        ? 'The crew finds the stowaway'
        : 'The stowaway gets away';
    return cast.win(s.roles, side, label);
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLES: Record<Role, { name: string; art: FigureName; goal: string; late: string }> = {
  crew: {
    name: 'Crew',
    art: 'anchor',
    goal: `Land ${GOAL} steady tricks, or find the stowaway.`,
    late: 'Work out who the stowaway is.',
  },
  stowaway: {
    name: 'Stowaway',
    art: 'eye',
    goal: `Tip ${LIMIT} tricks and survive the vote. You may ignore suit.`,
    late: 'Turn the vote toward someone else.',
  },
};
const RULES = {};

const span = ([low, high]: Range) => `${low}–${high}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const record = ({ tricks, tipped }: { tricks: number; tipped: number }) =>
  `${plural(tricks, 'trick')}${tipped ? `, ${tipped} tipped` : ''}`;

/** What the cards still to come must add up to. */
function needed([low, high]: Range, sum: number, left: number) {
  const a = Math.max(low - sum, 2 * left);
  const b = Math.min(high - sum, 9 * left);
  if (a > b) return sum + 2 * left > high ? 'Too heavy to save' : 'Too light to save';
  const need = a === b ? a : `${a}–${b}`;
  return left === 1 ? `Last card needs ${need}` : `${left} cards left need ${need}`;
}

/** Degrees the boat leans: level inside the range, further the further outside. */
function lean([low, high]: Range, sum: number, left: number) {
  const guess = sum + 5.5 * left;
  const off = guess < low ? guess - low : guess > high ? guess - high : 0;
  const limit = left ? 14 : 24;
  return Math.max(-limit, Math.min(limit, off * (left ? 2.5 : 5)));
}

function Gauge({
  range,
  next,
  plays,
  seats,
  aim,
}: {
  range: Range;
  next?: Range;
  plays: readonly Play[];
  seats: number;
  aim: PlayingCard | null;
}) {
  const sum = total(plays);
  const left = seats - plays.length;
  const shown = aim && left ? sum + rankValue(aim) : sum;
  const after = aim && left ? left - 1 : left;
  const settled = left === 0;
  const steady = inRange(sum, range);
  const [low, high] = range;
  const verdict = settled
    ? steady
      ? 'Steady'
      : sum > high
        ? 'Tipped, too heavy'
        : 'Tipped, too light'
    : needed(range, shown, after);
  // The scale runs from nothing to a little past the range.
  const from = 0;
  const to = high + 8;
  const at = (n: number) =>
    `${(Math.max(0, Math.min(1, (n - from) / (to - from))) * 100).toFixed(1)}%`;
  return (
    <div className="k-gauge" data-end={settled ? (steady ? 'steady' : 'tipped') : undefined}>
      <div className="k-gauge-side">
        <span>Safe range</span>
        <b className="k-range">{span(range)}</b>
      </div>
      <div className="k-boat" aria-hidden="true">
        <span style={{ rotate: `${lean(range, shown, after)}deg` }}>
          <Figure name="boat" size={46} />
        </span>
      </div>
      <div className="k-gauge-side">
        <span>{aim && left ? 'Would be' : 'Total'}</span>
        <b key={shown} className="k-total z-bump" data-aim={(aim && left > 0) || undefined}>
          {shown}
        </b>
      </div>
      <div className="k-scale" aria-hidden="true">
        <i style={{ left: at(low - 0.5), right: `calc(100% - ${at(high + 0.5)})` }} />
        {(plays.length > 0 || aim) && <u style={{ left: at(shown) }} />}
      </div>
      <div className="k-gauge-foot">
        <span className="k-need">
          {after === 0 && !settled
            ? inRange(shown, range)
              ? 'That keeps it steady'
              : 'That tips it'
            : verdict}
        </span>
        {next && (
          <span className="k-next">
            Next <b>{span(next)}</b>
          </span>
        )}
      </div>
    </div>
  );
}

function Progress({ done }: { done: readonly Done[] }) {
  const { steady, tipped } = tally(done);
  return (
    <div className="k-progress">
      <Meter label="Steady" value={steady} max={GOAL} tone="good" />
      <Meter label="Tipped" value={tipped} max={LIMIT} tone="bad" />
    </div>
  );
}

/** Every finished trick, with its cards in the order they were played. */
function Log({
  done,
  open,
  onOpen,
}: {
  done: readonly Done[];
  open: number | null;
  onOpen: (i: number | null) => void;
}) {
  const table = useTable();
  return (
    <Panel title="Tricks so far" className="k-log">
      {done.length === 0 ? (
        <p className="z-muted">Each trick will show here, cards in the order played.</p>
      ) : (
        <ol>
          {done.map((d, i) => {
            const sum = total(d.plays);
            const steady = isSteady(d);
            const isOpen = open === i;
            let run = 0;
            return (
              <li key={i} className="z-rise" data-leg={(i > 0 && i % PER_LEG === 0) || undefined}>
                <button
                  type="button"
                  className="k-row"
                  aria-expanded={isOpen}
                  aria-label={`Trick ${i + 1}: ${sum}, range ${span(d.range)}, ${steady ? 'steady' : 'tipped'}. ${d.plays
                    .map((p) => `${table.name(p.seat)} ${cardName(p.card)}`)
                    .join(', ')}. ${table.name(d.winner)} took it.`}
                  onClick={() => onOpen(isOpen ? null : i)}
                >
                  <span className="k-num">{i + 1}</span>
                  <span className="k-cards">
                    {d.plays.map((p) => (
                      <span
                        key={p.seat}
                        className="k-card"
                        data-won={p.seat === d.winner || undefined}
                        style={{ borderColor: seatColor(p.seat) }}
                      >
                        <CardChip card={p.card} />
                      </span>
                    ))}
                  </span>
                  <span className="k-sum" data-steady={steady || undefined}>
                    <b>
                      {sum} {steady ? '✓' : '✗'}
                    </b>
                    <small>{span(d.range)}</small>
                  </span>
                </button>
                {isOpen && (
                  <ul className="k-detail z-rise">
                    {d.plays.map((p, k) => {
                      run += rankValue(p.card);
                      return (
                        <li key={p.seat}>
                          <i style={{ background: seatColor(p.seat) }} />
                          <span>
                            {table.name(p.seat)}
                            {k === 0 && ' led'}
                            {p.seat === d.winner && ' ★'}
                          </span>
                          <CardChip card={p.card} />
                          <b>{run}</b>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {done.length > 0 && (
        <p className="k-key">Cards in order played. The outlined card took the trick.</p>
      )}
    </Panel>
  );
}

interface Draft {
  pick: Seat | null;
  stance: Stance | null;
  trick: number | null;
}
const BLANK: Draft = { pick: null, stance: null, trick: null };

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const words = useStanceWords();
  const cover = useCover();
  const [d, setD] = useDraft(BLANK, v.phase);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const [error, setError] = useDraft('');
  const send = useSend((out) => setError(out.ok ? '' : out.reason));
  const [look, setLook] = useState<number | null>(null);
  const [aim, setAim] = useDraft<PlayingCard | null>(null);

  const count = v.done.length;
  const last = v.done[count - 1];
  const shown = useTrick(v.trick, last, last ? count : null, { rules: RULES, hold: 1500 });
  const over = !!result;
  const sailing = v.phase === 'play' ? !over : !!shown.held;
  const active = myTurn && !over && !shown.busy && me !== null;
  useKeepFocus(active && `${v.phase}:${count}:${v.trick.length}`);

  const role = me === null ? null : v.roles[me];
  const free = role === 'stowaway';
  // While the role is covered, the hand gives nothing away.
  const open = cover.open;
  const cards = sortHand(v.cards, { low: true });
  const playing = active && v.phase === 'play';
  const playable = playing ? legal(cards, v.trick, free && open) : [];
  const honest = playing ? legal(cards, v.trick, false) : [];
  const led = v.trick.length ? suitOf(v.trick[0].card) : null;
  const play = (c: PlayingCard | undefined) => {
    if (c && playable.includes(c)) send(() => move('play', c));
  };

  useKeys((key, e) => {
    if (e.repeat) return;
    if (key === 'Escape') {
      set({ pick: null });
      setLook(null);
    } else if (playing && /^[1-9]$/.test(key)) play(cards[Number(key) - 1]);
  });

  // The trick the gauge describes, and the tricks already counted.
  const held = shown.held ? count - 1 : count;
  const at = Math.min(held, TRICKS - 1);
  const counted = shown.held && !shown.taken ? v.done.slice(0, held) : v.done;
  const plays = shown.past ? [] : shown.trick.plays;
  const obj = (i: Seat) => (table.name(i) === 'You' ? 'you' : table.name(i));
  const { steady, tipped } = tally(v.done);

  const header = (title: string, step: string, news?: string) => (
    <RoleHeader
      title={title}
      step={step}
      news={news}
      goal={role && (sailing ? ROLES[role].goal : ROLES[role].late)}
      role={role && ROLES[role].name}
      art={role ? <Figure name={ROLES[role].art} color="var(--z-paper)" /> : undefined}
      tone={free ? 'bad' : 'accent'}
      cover={cover}
    />
  );
  const log = <Log done={counted} open={look} onOpen={setLook} />;

  if (sailing) {
    let hint: string;
    const recap = (t: Done) =>
      `${total(t.plays)} is ${isSteady(t) ? 'steady' : 'tipped'}. ${table.say(t.winner, 'take', 'takes')} the trick.`;
    if (error) hint = error;
    else if (shown.busy) hint = shown.taken ? recap(shown.taken) : shown.waiting;
    else if (playing) {
      if (!led) hint = 'Your lead. Play any card.';
      else if (free && open && honest.length < cards.length)
        hint = `${suitName(led)[0].toUpperCase()}${suitName(led).slice(1)} led. You may play anything.`;
      else if (suitOf(honest[0]) === led) hint = `Your turn. Follow ${suitName(led)}.`;
      else hint = `No ${suitName(led)}. Play any card.`;
    } else if (shown.taken) hint = recap(shown.taken);
    else hint = table.waiting;

    return (
      <Board accent="sea" width={1000} className="keel">
        <Council side={log}>
          {header(
            `Trick ${at + 1}`,
            `Leg ${legOf(at) + 1} of ${LEGS}`,
            me === null ? 'One player is secretly the stowaway.' : undefined,
          )}
          <Seats
            label="Tricks taken"
            turn={shown.lit}
            scores={v.roles.map((_, i) => (
              <span key={i}>
                {taken(counted, i).tricks}
                <small className="k-unit">
                  {taken(counted, i).tricks === 1 ? ' trick' : ' tricks'}
                </small>
              </span>
            ))}
            notes={v.roles.map((_, i) => `${taken(counted, i).tipped} tipped`)}
          />
          <Progress done={counted} />
          <CardTable className={v.seats > 4 ? 'k-table k-wide' : 'k-table'}>
            <Gauge
              range={v.ranges[at]}
              next={v.ranges[at + 1]}
              plays={plays}
              seats={v.seats}
              aim={playing && aim && playable.includes(aim) ? aim : null}
            />
            <Trick {...shown.trick} />
          </CardTable>
          <Status error={!!error} turn={playing && me}>
            {hint}
          </Status>
          {me !== null && (
            <Hand
              cards={cards}
              deal={legOf(v.phase === 'play' ? count : count - 1)}
              group={suitOf}
              onPlay={playing ? play : undefined}
              playable={playing ? (c) => playable.includes(c) : undefined}
              onAim={setAim}
              onRefuse={() =>
                led &&
                setError(
                  free ? 'Show your role to break suit.' : `Follow suit with ${suitName(led)}.`,
                )
              }
            />
          )}
        </Council>
      </Board>
    );
  }

  const outcome = v.outcome;
  const stances = v.said.map((s) => s?.stance);
  const talking = active && v.phase === 'talk';
  const voting = active && v.phase === 'vote';
  const culprit = v.roles.indexOf('stowaway');
  const was = (i: Seat) => (table.name(i) === 'You' ? 'You were' : `${table.name(i)} was`);

  let title = 'Who tipped us?';
  let step = v.phase === 'talk' ? 'Discussion' : 'Vote';
  let news = `${tipped} tricks tipped, so ${GOAL} steady is out of reach.`;
  if (over) {
    step = '';
    if (!outcome) {
      title = 'Voyage cut short';
      news = 'The game ended early.';
    } else {
      title = !role ? 'All revealed' : role === outcome.side ? 'You win' : 'You lose';
      const who = `${was(culprit)} the stowaway.`;
      if (outcome.home) news = `The crew sailed home with ${steady} steady tricks. ${who}`;
      else if (outcome.named === null) news = `The vote was tied. ${who}`;
      else if (outcome.side === 'crew') news = `The vote found the stowaway: ${obj(culprit)}.`;
      else news = `The vote named ${obj(outcome.named)}. ${who}`;
    }
  }

  const tile = (i: Seat): RosterSeat => {
    const said = v.said[i];
    const mine = taken(v.done, i);
    const tags: RosterTag[] = [];
    let note = record(mine);
    if (outcome) {
      const ballot = v.votes[i];
      if (ballot !== null) note = `Voted ${obj(ballot)}`;
      const got = countVotes(v.votes, i);
      if (got)
        tags.push({ text: plural(got, 'vote'), tone: i === outcome.named ? 'hold' : undefined });
      if (mine.tricks) tags.push({ text: record(mine) });
      return {
        id: v.roles[i]!,
        art: ROLES[v.roles[i]!].art,
        role: ROLES[v.roles[i]!].name,
        tone: i === culprit ? 'bad' : undefined,
        note,
        won: v.roles[i] === outcome.side,
        tags,
      };
    }
    if (said) {
      const why = said.trick != null ? `trick ${said.trick + 1}` : '';
      if (said.stance) note = words(said.stance);
      else note = why ? `Stuck in ${why}` : 'Stayed quiet';
      if (said.stance && why) tags.push({ text: `Cites ${why}` });
      if (mine.tricks) tags.push({ text: record(mine) });
    }
    if (v.votes[i] !== null) tags.push({ text: 'Your vote', tone: 'hold' });
    if (talking && d.stance?.target === i)
      tags.push({ text: d.stance.kind === 'suspect' ? 'You suspect' : 'You trust', tone: 'draft' });
    const speaking = !over && v.phase === 'talk' && v.turn === i;
    return {
      note: speaking ? (i === me ? 'Your turn' : 'Speaking…') : note,
      now: speaking,
      done: !over && v.phase === 'vote' && v.acted[i] && 'voted',
      heat: suspectCount(stances, i),
      tags,
    };
  };

  const waiting = v.acted.filter((a) => !a).length;
  let hint = '';
  if (over) hint = outcome ? 'Every role is revealed. Tap a trick to look again.' : '';
  else if (me === null) hint = 'You are watching.';
  else if (v.phase === 'talk') {
    if (!talking) hint = `${table.name(v.turn)} is speaking…`;
    else if (d.pick !== null) hint = `What do you think of ${table.name(d.pick)}?`;
    else if (d.stance) hint = 'Cite a trick as proof, or say it.';
    else hint = 'Your turn. Pick a player, or explain one of your own cards.';
  } else if (!voting) hint = `Waiting for ${plural(waiting, 'vote')}…`;
  else
    hint = v.talk
      ? 'Vote in secret. A tie lets the stowaway go.'
      : 'Talk it over, then vote in secret. A tie lets the stowaway go.';

  const cite = d.trick === null ? '' : `trick ${d.trick + 1}`;
  const said = d.stance
    ? `I ${d.stance.kind} ${table.name(d.stance.target)}${cite ? ` after ${cite}` : ''}.`
    : cite
      ? `I had no better card in ${cite}.`
      : '';
  const citable = v.done.flatMap((t, i) => (d.stance || !isSteady(t) ? [i] : []));
  const voted = v.acted.filter(Boolean).length;

  return (
    <Board accent="sea" width={1000} className="keel">
      <Council side={log}>
        {header(title, step, news)}
        <Progress done={v.done} />
        <Roster
          seat={tile}
          onPick={talking || voting ? (i) => set({ pick: d.pick === i ? null : i }) : undefined}
          canPick={(i) => i !== me}
          picked={d.pick}
        />
        {v.phase === 'vote' && !over && (
          <Reveal cards={[]} sealed={voted} waiting={v.seats - voted} label="Votes cast" />
        )}
        <Controls status={hint} error={error || null}>
          {talking && (
            <Talk
              about={d.pick}
              stance={d.stance}
              onStance={(stance) => set({ stance, pick: null, trick: null })}
              said={said}
              onSay={(some) =>
                send(() => move('speak', some ? { stance: d.stance, trick: d.trick } : {}))
              }
              onClear={() => setD(BLANK)}
            >
              {d.pick === null && (
                <div className="k-cite">
                  <span aria-hidden="true">
                    {d.stance ? 'Because of trick' : 'I was stuck in trick'}
                  </span>
                  <Choice
                    label={d.stance ? 'Because of trick' : 'I was stuck in trick'}
                    options={citable.map((i) => ({ value: i, label: String(i + 1) }))}
                    value={d.trick}
                    onChange={(i) => {
                      const trick = d.trick === i ? null : i;
                      set({ trick });
                      setLook(trick);
                    }}
                  />
                </div>
              )}
            </Talk>
          )}
          {voting && (
            <Button
              primary
              disabled={d.pick === null}
              onClick={() => send(() => move('vote', d.pick!))}
            >
              {d.pick === null ? 'Pick a player' : `Name ${table.name(d.pick)}`}
            </Button>
          )}
        </Controls>
        {outcome && v.hands && (
          <Panel
            title="Cards left in hand"
            aside={<Badge>Leg {legOf(count - 1) + 1}</Badge>}
            className="k-left"
          >
            <ul>
              {v.hands.map((h, i) => (
                <li key={i}>
                  <span>
                    <i style={{ background: seatColor(i) }} />
                    {table.name(i)}
                  </span>
                  <span className="k-cards">
                    {sortHand(h, { low: true }).map((c) => (
                      <CardChip key={c} card={c} />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </Council>
    </Board>
  );
}
