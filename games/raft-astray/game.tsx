import { type ReactNode, useState } from 'react';
import {
  type Beat,
  Board,
  Button,
  Card,
  Controls,
  Council,
  defineGame,
  discussionSetting,
  Figure,
  GameRecord,
  Panel,
  Private,
  RoleHeader,
  Roster,
  type RosterSeat,
  recordSetting,
  SIDE_WINS,
  Talk,
  useBeat,
  useCover,
  useDraft,
  useKeys,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Haven, type Lean, MASK, Mark, NAME, RAFT, RiverMap } from './art';
import { choose } from './bot';
import {
  COPIES,
  CURRENTS,
  type Current,
  chances,
  discard,
  end,
  isMouth,
  type Leg,
  lean,
  other,
  pick,
  pilots,
  type Role,
  setup,
  sideOf,
  speak,
  steer,
  tableFor,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Raft Astray',
  description:
    'Steer one raft home down a branching river while hidden smugglers aboard try to land it in their cove.',
  seats: [4, 7],
  settings: {
    talk: discussionSetting(),
    record: recordSetting('Show past turns during play'),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    pick: (s, who: number, { random }) => pick(s, who, random),
    discard: (s, i: number) => discard(s, i),
    steer: (s, i: number) => steer(s, i),
    speak: (s, said: { card?: Current }, { seat }) => speak(s, seat, said),
  },
  view,
  end,
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const ROLE: Record<Role, string> = { rafter: 'Rafter', smuggler: 'Smuggler' };
const WAY = ['left', 'right'];

interface Draft {
  who: number | null;
  card: number | null;
  said: Current | null;
}
const BLANK: Draft = { who: null, card: null, said: null };

const claimOf = (c: Current) => `The other card was ${NAME[c]}.`;

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const cover = useCover();
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const [d, setD] = useDraft(BLANK, `${v.phase}:${v.legs.length}:${v.speaker}`);
  const set = (next: Partial<Draft>) => setD({ ...BLANK, ...next });
  useSound(v.phase, (a, b) => a === 'discard' && b === 'steer' && 'card');
  useKeys((key) => {
    if (key === 'Escape') setD(BLANK);
  });

  const r = v.river;
  const odds = chances(r);
  const t = tableFor(v.seats);
  const last: Leg | undefined = v.legs[v.legs.length - 1];

  const leanOf = (at: number, side: number): Lean => {
    const who = lean(r, odds, at, side);
    return who && { side: who, sure: isMouth(r, r.forks[at].down[side]) };
  };
  const leanFor = (at: number, c: Current) => leanOf(at, sideOf(r, at, c));
  const toward = (l: Lean) =>
    !l
      ? 'either way'
      : l.sure
        ? l.side === 'rafter'
          ? 'home'
          : 'into the cove'
        : l.side === 'rafter'
          ? 'toward home'
          : 'toward the cove';
  const told = (l: Leg) => {
    const side = sideOf(r, l.from, l.card);
    const to = leanOf(l.from, side);
    const verb =
      l.card === 'drift'
        ? `${table.say(l.pilot, 'drift', 'drifts')} ${WAY[side]}`
        : `${table.say(l.pilot, 'steer', 'steers')} ${WAY[side]}`;
    if (!to) return `${verb}.`;
    if (to.sure)
      return `${table.say(l.pilot, 'bring', 'brings')} the raft ${to.side === 'rafter' ? 'home' : 'into the cove'}.`;
    return `${verb}, ${toward(to)}.`;
  };
  const clash = (l: Leg) =>
    !!l.pilotSaid &&
    !!l.captainSaid &&
    sideOf(r, l.from, l.pilotSaid) !== sideOf(r, l.from, l.captainSaid);
  const claims = (l: Leg) => {
    const a = l.pilotSaid;
    const b = l.captainSaid;
    if (a && b && a === b) return `Both say the other card was ${NAME[a]}.`;
    if (a && b)
      return `${table.say(l.pilot, 'say', 'says')} the other card was ${NAME[a]}. ${table.say(l.captain, 'say', 'says')} ${NAME[b]}.`;
    if (a) return `${table.say(l.pilot, 'say', 'says')} the other card was ${NAME[a]}.`;
    if (b) return `${table.say(l.captain, 'say', 'says')} the other card was ${NAME[b]}.`;
    return '';
  };

  const beat = useBeat(v, (a, b) => {
    const out: Beat[] = [];
    const heard = (l: Leg, by: number, said: Current | null) => {
      if (by === me) return;
      if (!said) {
        out.push({ by, text: `${table.name(by)} stays quiet.`, mark: 'Quiet' });
        return;
      }
      const to = leanFor(l.from, said);
      const argues = by === l.captain && clash(l);
      out.push({
        by,
        at: argues ? l.pilot : null,
        text: `${table.name(by)} says the other card was ${NAME[said]}.`,
        detail: argues
          ? `${table.say(l.pilot, 'said', 'said')} ${NAME[l.pilotSaid!]}. Someone is lying.`
          : to?.side === 'rafter'
            ? 'That card would have gone toward home.'
            : 'That card went the same way.',
        mark: `Says ${NAME[said]}`,
        hit: argues ? 'Disputed' : undefined,
        tone: argues ? 'hold' : undefined,
        sound: argues ? 'knock' : 'page',
        long: argues,
      });
    };
    if (a.phase === 'talk') {
      const l = b.legs[a.legs.length - 1];
      if (a.speaker === l.pilot && (b.speaker !== l.pilot || b.legs.length > a.legs.length))
        heard(l, l.pilot, l.pilotSaid);
      if (b.phase !== 'talk' || b.legs.length > a.legs.length) heard(l, l.captain, l.captainSaid);
    }
    for (let k = a.legs.length; k < b.legs.length; k++) {
      const l = b.legs[k];
      const to = leanFor(l.from, l.card);
      const ended = isMouth(r, l.to);
      out.push({
        by: l.pilot,
        at: l.captain,
        text: told(l),
        detail: ended
          ? to?.side === 'rafter'
            ? 'The rafters win.'
            : 'The smugglers win.'
          : to?.side === 'smuggler'
            ? 'Bad luck, or a smuggler?'
            : `${table.say(l.captain, 'were', 'was')} captain.`,
        mark: NAME[l.card],
        hit: 'Captain',
        tone: to ? (to.side === 'rafter' ? 'good' : 'bad') : undefined,
        sound: ended ? 'land' : to?.side === 'smuggler' ? 'creak' : 'plop',
        long: ended,
      });
      if (b.phase !== 'talk' || k < b.legs.length - 1) {
        if (l.pilotSaid) heard(l, l.pilot, l.pilotSaid);
        if (l.captainSaid) heard(l, l.captain, l.captainSaid);
      } else if (b.speaker === l.captain) heard(l, l.pilot, l.pilotSaid);
    }
    if (b.phase === 'discard' || b.phase === 'steer') {
      const fresh = a.phase !== b.phase && a.phase !== 'discard';
      if ((fresh || b.legs.length > a.legs.length) && b.captain !== me)
        out.push({
          by: b.captain,
          at: b.pilot,
          text: `${table.name(b.captain)} picks ${table.them(b.pilot)} to pilot.`,
          detail:
            b.pilot === me
              ? 'You will play one of the two cards you get.'
              : 'The captain draws three cards in secret.',
          mark: 'Captain',
          hit: 'Pilot',
          sound: 'deal',
        });
    }
    return out.slice(-4);
  });

  const busy = beat.busy;
  const over = !!result && !busy;
  const active = myTurn && !result && !busy && me !== null;
  const role = me === null ? null : v.roles[me];
  const open = cover.open && !result;
  const bad = role === 'smuggler';
  const phase = v.phase;
  const talking = phase === 'talk' && !!last;
  // Keep the last pair in view while their turn is told.
  const held = busy && phase === 'pick' && !!last;
  const captain = talking || held ? last.captain : v.captain;
  const pilot = talking || held ? last.pilot : v.pilot;
  const actor = phase === 'steer' ? v.pilot : phase === 'talk' ? v.speaker : v.captain;
  const pool = phase === 'pick' ? pilots(v) : [];
  const picking = active && phase === 'pick';
  const holding = active && (phase === 'discard' || phase === 'steer');
  const speaking = active && talking;
  const chosen = holding && open && d.card !== null ? v.hand[d.card] : undefined;
  const aim = chosen ? sideOf(r, v.at, chosen) : null;

  // Words
  const hidden =
    t.smugglers === 1 ? 'One of you is secretly a smuggler.' : 'Two of you are secretly smugglers.';
  let title = `Fork ${talking || held || phase === 'over' ? v.legs.length : v.legs.length + 1}`;
  let news = last ? [told(last), claims(last)].filter(Boolean).join(' ') : hidden;
  if (talking && last.pilotSaid && v.speaker === last.captain) news = claims(last);
  if (holding && open && v.hand.includes('drift'))
    news = `Drift follows the wide current ${WAY[r.flow[v.at]]} here.`;
  if (over) {
    const hid = v.roles.flatMap((x, i) => (x === 'smuggler' ? [i] : []));
    const who = hid.map((i) => table.them(i)).join(' and ');
    const was = `${who.charAt(0).toUpperCase()}${who.slice(1)} ${hid.length > 1 || hid[0] === me ? 'were' : 'was'} ${hid.length > 1 ? 'the smugglers' : 'the smuggler'}.`;
    if (!v.winner) {
      title = 'Game over';
      news = 'The trip stopped early.';
    } else {
      title = me === null ? 'All revealed' : result!.winners.includes(me) ? 'You win' : 'You lose';
      news = `${v.winner === 'rafter' ? 'The raft made it home.' : 'The raft landed in the cove.'} ${was}`;
    }
  }

  let prompt = '';
  if (phase === 'over') prompt = 'The raft has landed.';
  else if (phase === 'pick')
    prompt = picking
      ? d.who === null
        ? 'You are captain. Choose a pilot.'
        : `Let ${table.name(d.who)} pilot?`
      : `${table.say(v.captain, 'are', 'is')} choosing a pilot…`;
  else if (phase === 'discard')
    prompt = holding
      ? chosen
        ? `Throw away ${NAME[chosen]} and pass the rest?`
        : `Throw away one card. ${table.name(v.pilot)} gets the other two.`
      : `${table.say(v.captain, 'are', 'is')} looking at three cards…`;
  else if (phase === 'steer')
    prompt = holding
      ? chosen
        ? leanFor(v.at, chosen)
          ? `Steer ${toward(leanFor(v.at, chosen))}?`
          : `Play ${NAME[chosen]}?`
        : 'Play one card to steer the raft.'
      : `${table.say(v.pilot, 'are', 'is')} steering…`;
  else if (speaking) prompt = d.said ? 'Ready to say it?' : 'What was the other card?';
  else prompt = `${table.say(v.speaker, 'are', 'is')} explaining the turn…`;

  const mates = v.roles.flatMap((x, i) => (x === 'smuggler' && i !== me ? [i] : []));
  const truth = talking ? other(last) : null;
  const secret =
    truth && !result
      ? `The other card was ${NAME[truth]}.`
      : bad
        ? mates.length
          ? `${table.name(mates[0])} is with you.`
          : 'You work alone.'
        : undefined;
  const goal = bad ? 'Win by steering the raft into the cove.' : 'Win by bringing the raft home.';

  // Pieces
  const face = (c: Current, at: number): ReactNode => {
    const l = leanFor(at, c);
    return (
      <>
        <Mark card={c} />
        <b>{NAME[c]}</b>
        <span className="ra-goes" data-side={l?.side}>
          {l ? (
            <>
              <Haven side={l.side} size={16} />
              {l.side === 'rafter' ? 'Home' : 'Cove'}
            </>
          ) : (
            'Either'
          )}
        </span>
      </>
    );
  };
  const named = (c: Current, at: number) => {
    const l = leanFor(at, c);
    const way = c === 'drift' ? `Drift, goes ${WAY[r.flow[at]]}` : NAME[c];
    return l ? `${way}, ${toward(l)}` : way;
  };
  const backs = (n: number) => (
    <div className="ra-hand" key={`b${phase}${v.legs.length}`}>
      {Array.from({ length: n }, (_, i) => (
        <Card key={i} faceDown className="ra-card" />
      ))}
    </div>
  );

  let dock: ReactNode;
  if (picking)
    dock = (
      <Button primary disabled={d.who === null} onClick={() => send(() => move('pick', d.who!))}>
        {d.who === null ? 'Pick a pilot below' : 'Choose pilot'}
      </Button>
    );
  else if (holding)
    dock = open ? (
      <Private label={phase === 'discard' ? 'Only you see these cards' : 'Your two cards'}>
        <div className="ra-play">
          <div className="ra-hand" key={`${phase}${v.legs.length}`}>
            {v.hand.map((c, i) => (
              <Card
                key={i}
                className={phase === 'discard' ? 'ra-card ra-drop' : 'ra-card'}
                label={named(c, v.at)}
                selected={d.card === i}
                onClick={() => set({ card: d.card === i ? null : i })}
              >
                {face(c, v.at)}
              </Card>
            ))}
          </div>
          <Button
            primary
            disabled={!chosen}
            onClick={() => send(() => move(phase === 'discard' ? 'discard' : 'steer', d.card!))}
          >
            {phase === 'discard' ? 'Throw away' : 'Steer'}
          </Button>
        </div>
      </Private>
    ) : (
      <Button onClick={cover.show}>Show my cards</Button>
    );
  else if (speaking)
    dock = (
      <Talk
        about={null}
        said={d.said ? claimOf(d.said) : ''}
        onSay={(some) => send(() => move('speak', some ? { card: d.said! } : {}))}
        onClear={() => setD(BLANK)}
      >
        <div className="ra-hand ra-claims">
          {CURRENTS.map((c) => (
            <Card
              key={c}
              className="ra-card"
              label={named(c, last.from)}
              selected={d.said === c}
              onClick={() => set({ said: d.said === c ? null : c })}
            >
              {face(c, last.from)}
            </Card>
          ))}
        </div>
      </Talk>
    );
  else if (phase === 'steer' && v.hand.length && open && !busy)
    dock = (
      <Private label="The two cards you passed">
        <div className="ra-hand" key={`p${v.legs.length}`}>
          {v.hand.map((c, i) => (
            <Card key={i} className="ra-card" label={named(c, v.at)}>
              {face(c, v.at)}
            </Card>
          ))}
        </div>
      </Private>
    );
  else if (phase === 'discard' || phase === 'steer') dock = backs(phase === 'discard' ? 3 : 2);
  else if (last) {
    dock = (
      <div className="ra-last" key={`l${v.legs.length}`}>
        <figure>
          <Card className="ra-card" label={`Played: ${named(last.card, last.from)}`}>
            {face(last.card, last.from)}
          </Card>
          <figcaption>Played</figcaption>
        </figure>
        {talking && (
          <figure>
            <Card faceDown className="ra-card" label="The other card is hidden" />
            <figcaption>Other card</figcaption>
          </figure>
        )}
      </div>
    );
  } else
    dock = (
      <div className="ra-hand ra-deck">
        {CURRENTS.map((c) => (
          <Card key={c} className="ra-card" label={`${COPIES} ${NAME[c]} cards in the deck`}>
            <Mark card={c} />
            <b>{NAME[c]}</b>
            <span className="ra-goes">×{COPIES}</span>
          </Card>
        ))}
      </div>
    );

  const seat = (i: number): RosterSeat => {
    const known = v.roles[i];
    const base: RosterSeat = { color: 'light' };
    if (over) {
      return {
        ...base,
        color: known === 'smuggler' ? 'dark' : 'light',
        role: known ? ROLE[known] : undefined,
        id: known ?? undefined,
        won: !!v.winner && !!result?.winners.includes(i),
      };
    }
    const said =
      last && (talking || phase === 'pick')
        ? i === last.pilot
          ? last.pilotSaid
          : i === last.captain
            ? last.captainSaid
            : null
        : null;
    const rests = phase === 'pick' && !held && i !== v.captain && !pool.includes(i);
    return {
      ...base,
      secret: open && i !== me && known === 'smuggler' ? 'Smuggler' : undefined,
      now: actor === i && !active && !held && phase !== 'over',
      team: (phase !== 'pick' || held) && phase !== 'over' && (i === captain || i === pilot),
      mark:
        phase === 'over'
          ? undefined
          : i === captain
            ? 'Captain'
            : i === pilot
              ? 'Pilot'
              : undefined,
      note: said ? `Said ${NAME[said]}` : rests ? 'Resting' : undefined,
    };
  };

  const history = v.legs.map((l, k) => {
    const to = leanFor(l.from, l.card);
    const rest = over || open ? other(l) : null;
    return (
      <li key={k}>
        {to ? <Haven side={to.side} size={24} /> : <Mark card={l.card} />}
        <p>
          {told(l)}
          <small>
            {table.say(l.captain, 'were', 'was')} captain.
            {rest && ` The other card was ${NAME[rest]}.`}
          </small>
        </p>
      </li>
    );
  });

  const ahead = isMouth(r, v.at) ? [] : [leanOf(v.at, 0), leanOf(v.at, 1)];
  const branch = (side: number) =>
    `${side ? 'right' : 'Left'} ${ahead[side] ? `goes ${toward(ahead[side])}` : 'is even'}`;
  const label = `River. Home is on the ${WAY[r.home]} and the cove on the ${WAY[1 - r.home]}. ${
    ahead.length
      ? `${branch(0)}, and ${branch(1)}. The strong current goes ${WAY[r.flow[v.at]]}.`
      : 'The raft has landed.'
  }`;

  return (
    <Board accent="sea" width={1000} className="ra">
      <Council
        head={
          <RoleHeader
            title={title}
            prompt={prompt}
            error={error || null}
            held={busy}
            beat={beat}
            active={active}
            news={news}
            secret={secret}
            goal={role ? goal : undefined}
            role={role ? ROLE[role] : null}
            art={role ? <Figure layers={bad ? MASK : RAFT} color="var(--z-paper)" /> : undefined}
            tone={bad ? 'bad' : undefined}
            cover={cover}
          />
        }
        side={
          <>
            {!over && (
              <Controls height="var(--ra-dock)" className="ra-dock">
                {dock}
              </Controls>
            )}
            <Roster
              seat={seat}
              beat={beat}
              marks
              picked={picking ? d.who : null}
              onPick={picking ? (i) => set({ who: d.who === i ? null : i }) : undefined}
              canPick={(i) => pool.includes(i)}
            />
            {history.length > 0 && !(result && busy) && (
              <GameRecord>
                <Panel title="The trip" className="ra-trip">
                  <ol aria-label="The trip">{history}</ol>
                </Panel>
              </GameRecord>
            )}
          </>
        }
      >
        <RiverMap
          river={r}
          at={v.at}
          legs={v.legs}
          aim={aim}
          leans={ahead}
          done={over}
          label={label}
        />
      </Council>
    </Board>
  );
}
