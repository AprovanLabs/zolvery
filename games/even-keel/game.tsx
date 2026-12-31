import {
  useState } from 'react';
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
  GameRecord,
  Hand,
  Panel,
  type Play,
  type PlayingCard,
  Private,
  RoleHeader,
  Roster,
  type RosterSeat,
  rankValue,
  recordSetting,
  type Seat,
  SIDE_WINS,
  type Stance,
  seatColor,
  sortHand,
  suitName,
  suitOf,
  Talk,
  Trick,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecord,
  useSend,
  useStanceWords,
  useTable,
  useTrick,
  type ViewProps,
  Steady,
  useBeat,
  useStanceBeat,
} from 'zolvery';
import { choose } from './bot';
import {
  cast,
  type Done,
  GOAL,
  inRange,
  isSteady,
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
  settings: {
    talk: discussionSetting('Statements in turn'),
    record: recordSetting('Show past tricks during play'),
  },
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
  const high = range[1];
  const verdict = settled
    ? steady
      ? 'Steady'
      : sum > high
        ? 'Tipped, too heavy'
        : 'Tipped, too light'
    : needed(range, shown, after);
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

/** A short reminder of the tricks that tipped, for the discussion. */
function Tipped({ done }: { done: readonly Done[] }) {
  const table = useTable();
  return (
    <ul className="k-tipped" aria-label="Tipped tricks">
      {done.map((d, i) => {
        if (isSteady(d)) return null;
        const sum = total(d.plays);
        return (
          <li key={i}>
            <b>Trick {i + 1}</b>
            <span>
              {sum > d.range[1] ? 'Too heavy' : 'Too light'}, taken by{' '}
              {table.name(d.winner) === 'You' ? 'you' : table.name(d.winner)}
            </span>
          </li>
        );
      })}
    </ul>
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
    <Panel title="Tricks played" className="k-log">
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
  const recorded = useRecord();
  const [d, setD] = useDraft(BLANK, v.phase);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const [error, setError] = useDraft('');
  const send = useSend((out) => setError(out.ok ? '' : out.reason));
  const [look, setLook] = useState<number | null>(null);
  const [aim, setAim] = useDraft<PlayingCard | null>(null);

  const count = v.done.length;
  const last = v.done[count - 1];
  const shown = useTrick(v.trick, last, last ? count : null, { rules: RULES, hold: 1500 });
  const stanceBeat = useStanceBeat();
  const obj = (i: Seat) => (table.name(i) === 'You' ? 'you' : table.name(i));
  const down = shown.past ? [] : shown.trick.plays;
  const landed = shown.held && shown.taken ? shown.taken : null;
  const beat = useBeat(
    { v, plays: down, landed },
    (a, b) => {
      if (b.landed && !a.landed) {
        const t = b.landed;
        const sum = total(t.plays);
        const ok = isSteady(t);
        const by = t.plays[t.plays.length - 1];
        return {
          by: by.seat,
          at: t.winner,
          text: `${table.say(by.seat, 'play', 'plays')} the ${cardName(by.card)}: ${sum} ${ok ? 'is steady' : `tips the boat`}.`,
          detail: `${ok ? '' : `Too ${sum > t.range[1] ? 'heavy' : 'light'}. `}${table.say(t.winner, 'take', 'takes')} the trick.`,
          tone: ok ? 'good' : 'bad',
          long: true,
        };
      }
      if (b.plays.length > a.plays.length && b.plays.length < v.seats) {
        const p = b.plays[b.plays.length - 1];
        if (p.seat === me) return null;
        const sum = total(b.plays);
        const lead = b.plays.length === 1;
        const off = suitOf(p.card) !== suitOf(b.plays[0].card);
        return {
          by: p.seat,
          text: `${table.say(p.seat, lead ? 'lead' : 'play', lead ? 'leads' : 'plays')} the ${cardName(p.card)}.`,
          detail: `${off ? 'Off suit. ' : ''}The total is now ${sum}.`,
          tone: off ? 'hold' : undefined,
        };
      }
      const x = a.v;
      const y = b.v;
      if (x.phase === 'talk' && x.turn !== me && y.said[x.turn]) {
        const s = y.said[x.turn]!;
        const one = stanceBeat(x.turn, s.stance);
        if (s.trick == null) return one;
        const t = y.done[s.trick];
        const how = `Trick ${s.trick + 1} came to ${total(t.plays)}, with ${span(t.range)} safe.`;
        return s.stance
          ? { ...one, detail: how }
          : {
              by: x.turn,
              text: `${table.say(x.turn, 'say', 'says')} they were stuck in trick ${s.trick + 1}.`,
              detail: how,
              mark: 'Stuck',
            };
      }
      if (x.phase === 'vote' && y.outcome) {
        const o = y.outcome;
        return {
          at: o.named,
          text: o.named === null ? 'The vote was tied.' : `The vote named ${obj(o.named)}.`,
          detail: o.side === 'crew' ? 'The stowaway is found.' : 'The stowaway got away.',
          hit: 'Named',
          tone: o.side === 'crew' ? 'good' : 'bad',
          long: true,
        };
      }
      return null;
    },
    `${count}:${down.length}:${!!landed}:${v.phase}:${v.turn}:${v.said.filter(Boolean).length}`,
  );
  const over = !!result && !beat.busy;
  const full = recorded && !(result && !over);
  const sailing = v.phase === 'play' ? !result : !!shown.held;
  const active = myTurn && !result && !shown.busy && !beat.busy && me !== null;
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
  const { steady, tipped } = tally(v.done);

  const header = (title: string, prompt: string, news?: string, secret?: string) => (
    <RoleHeader
      title={title}
      prompt={prompt}
      error={error || null}
      held={sailing}
      beat={beat}
      active={active}
      news={news}
      secret={secret}
      goal={role && (sailing ? ROLES[role].goal : ROLES[role].late)}
      role={role && ROLES[role].name}
      art={role ? <Figure name={ROLES[role].art} color="var(--z-paper)" /> : undefined}
      tone={free ? 'bad' : undefined}
      cover={cover}
    />
  );
  const log = full && (
    <GameRecord>
      <Log done={counted} open={look} onOpen={setLook} />
    </GameRecord>
  );
  const width = full ? 1000 : 680;

  if (sailing) {
    let hint: string;
    const recap = (t: Done) =>
      `${total(t.plays)} is ${isSteady(t) ? 'steady' : 'tipped'}. ${table.say(t.winner, 'take', 'takes')} the trick.`;
    const suit = led ? `${suitName(led)[0].toUpperCase()}${suitName(led).slice(1)}` : '';
    let secret = '';
    if (shown.busy) hint = shown.taken ? recap(shown.taken) : shown.waiting || 'Cards are landing…';
    else if (playing) {
      if (!led) hint = 'You lead. Play any card.';
      else if (suitOf(honest[0]) === led) {
        hint = `Follow ${suitName(led)}.`;
        if (free && honest.length < cards.length)
          secret = `${suit} led, but you may play any card.`;
      } else hint = `No ${suitName(led)}. Play any card.`;
    } else hint = table.waiting || 'Cards are landing…';
    const score = tally(counted);
    const before: Done | undefined = shown.held ? v.done[count - 2] : last;
    const news =
      shown.busy && shown.taken
        ? ''
        : before
          ? `Trick ${v.done.indexOf(before) + 1}: ${recap(before)}`
          : 'One player is secretly the stowaway.';

    return (
      <Board accent="stone" width={width} className="keel">
        <Council
          side={log}
          head={header(
            `Trick ${at + 1} · ${score.steady}/${GOAL} steady, ${score.tipped}/${LIMIT} tipped`,
            hint,
            news,
            secret,
          )}
        >
          <CardTable className={v.seats > 4 ? 'k-table k-wide' : 'k-table'}>
            <Gauge
              range={v.ranges[at]}
              next={v.ranges[at + 1]}
              plays={plays}
              seats={v.seats}
              aim={playing && aim && playable.includes(aim) ? aim : null}
            />
            <Steady>
              <Trick {...shown.trick} />
            </Steady>
          </CardTable>
          {me !== null && !result && (
            <Private label="Only you see your cards" className="k-hand">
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
            </Private>
          )}
        </Council>
      </Board>
    );
  }

  const outcome = over ? v.outcome : null;
  const talking = active && v.phase === 'talk';
  const voting = active && v.phase === 'vote';
  const culprit = v.roles.indexOf('stowaway');
  const was = (i: Seat) => (table.name(i) === 'You' ? 'You were' : `${table.name(i)} was`);

  let title = v.phase === 'talk' ? 'Discussion' : 'Vote';
  let news = `${tipped} tricks tipped, so ${GOAL} steady is out of reach.`;
  if (over) {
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
    if (outcome) {
      const ballot = v.votes[i];
      const got = countVotes(v.votes, i);
      return {
        id: v.roles[i]!,
        art: ROLES[v.roles[i]!].art,
        role: ROLES[v.roles[i]!].name,
        tone: i === culprit ? 'bad' : undefined,
        note: ballot !== null ? `Voted ${obj(ballot)}` : record(taken(v.done, i)),
        mark: got ? plural(got, 'vote') : undefined,
        won: v.roles[i] === outcome.side,
      };
    }
    let note = '';
    if (said) {
      const why = said.trick != null ? `trick ${said.trick + 1}` : '';
      if (said.stance) note = `${words(said.stance)}${why ? ` after ${why}` : ''}`;
      else note = why ? `Stuck in ${why}` : 'Stayed quiet';
    } else if (full) note = record(taken(v.done, i));
    const speaking = !over && v.phase === 'talk' && v.turn === i;
    return {
      note: speaking ? (i === me ? 'Your turn' : 'Speaking…') : note,
      now: speaking,
      done: !over && v.phase === 'vote' && v.acted[i] && 'voted',
    };
  };

  const waiting = v.acted.filter((a) => !a).length;
  const ballot = me === null || over ? null : v.votes[me];
  let hint = '';
  if (me === null) hint = 'You are watching.';
  else if (v.phase === 'talk') {
    if (!talking) hint = `${table.name(v.turn)} is speaking…`;
    else if (d.pick !== null) hint = `What do you think of ${table.name(d.pick)}?`;
    else if (d.stance) hint = 'Cite a trick as proof, or say it.';
    else hint = 'Pick a player to speak about, or explain a tipped trick.';
  } else if (!voting) hint = `Waiting for ${plural(waiting, 'vote')}…`;
  else hint = v.talk ? 'Who is the stowaway?' : 'Talk it over. Who is the stowaway?';
  if (!over && v.phase === 'vote') news = 'Votes are secret. A tie lets the stowaway go.';

  const cite = d.trick === null ? '' : `trick ${d.trick + 1}`;
  const said = d.stance
    ? `I ${d.stance.kind} ${table.name(d.stance.target)}${cite ? ` after ${cite}` : ''}.`
    : cite
      ? `I had no better card in ${cite}.`
      : '';
  const citable = v.done.flatMap((t, i) => ((d.stance && full) || !isSteady(t) ? [i] : []));

  return (
    <Board accent="stone" width={width} className="keel">
      <Council
        side={log}
        head={header(title, hint, news, ballot !== null ? `You voted for ${obj(ballot)}.` : '')}
      >
        {!full && <Tipped done={v.done} />}
        <Roster
          seatColors
          seat={tile}
          beat={beat}
          onPick={talking || voting ? (i) => set({ pick: d.pick === i ? null : i }) : undefined}
          canPick={(i) => i !== me}
          picked={d.pick}
        />
        <Controls height={me !== null ? 60 : undefined}>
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
