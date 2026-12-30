import { type KeyboardEvent as Key, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Card,
  Choice,
  defineGame,
  type Outcome,
  Token,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  act,
  CLAIMS,
  type Claim,
  canPick,
  canReport,
  canVote,
  findingsLeft,
  type Report,
  type ReportKind,
  ROLE_NAMES,
  type Role,
  type View as Seen,
  type Stance,
  type Statement,
  setup,
  sideOf,
  speak,
  strikes,
  turn,
  view,
  vote,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Mafia',
  description: 'Find the Mafia hidden among the town, or fool the town as one of them.',
  seats: [5, 10],
  settings: {
    opening: {
      type: 'choice',
      label: 'First night',
      options: [
        { value: 'strike', label: 'Mafia strike' },
        { value: 'quiet', label: 'Quiet' },
      ],
      default: 'strike',
    },
    talk: {
      type: 'choice',
      label: 'Discussion',
      options: [
        { value: 'turns', label: 'Statements in turn' },
        { value: 'aloud', label: 'Out loud only' },
      ],
      default: 'turns',
    },
    reveal: { type: 'toggle', label: 'Reveal roles when out', default: true },
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    act: (s, target: number, { seat }) => act(s, seat, target),
    speak: (s, said: Statement, { seat }) => speak(s, seat, said),
    vote: (s, target: number | null, { seat }) => vote(s, seat, target),
  },
  view,
  end: (s) => {
    if (!s.winner) return null;
    if (s.winner === 'none') return { winners: [], label: 'Nobody won' };
    return {
      winners: s.roles.flatMap((r, i) => (sideOf(r) === s.winner ? [i] : [])),
      label: s.winner === 'town' ? 'The town wins' : 'The Mafia win',
    };
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      // A whole side wins together, so `won` is never true for the town.
      when: (_, f) => f.humans >= 2 && f.result.winners.includes(f.seat),
      score: () => 1,
    },
  },
});

const GOALS: Record<Role, string> = {
  mafia: 'Your goal: outnumber the town.',
  detective: 'Your goal: find the Mafia for the town.',
  doctor: 'Your goal: keep the town alive.',
  town: 'Your goal: find the Mafia.',
};
const SHORT: Record<Role, string> = { ...ROLE_NAMES, town: 'Town' };
const A_ROLE: Record<Role, string> = {
  mafia: 'Mafia',
  detective: 'the Detective',
  doctor: 'the Doctor',
  town: 'a Townsperson',
};
const TOLD: Record<ReportKind, string> = { mafia: 'Mafia', clear: 'Clear', guarded: 'Guarded' };

function Icon({ name }: { name: Role | 'night' | 'day' }) {
  return (
    <svg viewBox="0 0 24 24" className="m-icon" aria-hidden="true">
      {name === 'mafia' && (
        <>
          <path d="M6 11l2-7 4 2 4-2 2 7" />
          <path d="M2 12h20M7 16h3M14 16h3M8.5 20.5h7" />
        </>
      )}
      {name === 'detective' && (
        <>
          <circle cx="10" cy="10" r="6.5" />
          <path d="M15 15l6 6" />
        </>
      )}
      {name === 'doctor' && <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" />}
      {name === 'town' && <path d="M3 11l9-8 9 8M5.5 9.5V21h13V9.5M10 21v-6h4v6" />}
      {name === 'night' && <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />}
      {name === 'day' && (
        <>
          <circle cx="12" cy="12" r="4.5" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5" />
        </>
      )}
    </svg>
  );
}

interface Draft {
  at: string;
  pick: number | null;
  claim: Claim | null;
  stance: Stance | null;
  reports: Report[];
}

export default function View({
  state: v,
  me,
  seats,
  result,
  move,
  myTurn,
}: ViewProps<typeof game>) {
  const at = `${v.day}-${v.phase}`;
  const blank: Draft = { at, pick: null, claim: null, stance: null, reports: [] };
  const [held, setHeld] = useState<Draft>(blank);
  const d = held.at === at ? held : blank;
  const set = (next: Partial<Draft>) => setHeld({ ...d, ...next });
  const [shown, setShown] = useState(true);
  const busy = useRef(false);

  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeld((h) => ({ ...h, pick: null }));
    };
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, []);

  const send = async (go: () => Promise<Outcome>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await go();
    } finally {
      busy.current = false;
    }
  };

  const over = !!result;
  const night = v.phase === 'night' && !over;
  const role = me === null ? null : v.seats[me].role;
  const open = shown || over;
  const active = myTurn && !over && me !== null;
  const covered = active && night && !open;
  const acting = active && !covered;
  const name = (i: number) => seats[i].name;
  const obj = (i: number) => (i === me ? 'you' : name(i));
  const was = (i: number) => (i === me ? 'You were' : `${name(i)} was`);

  const last = v.past[v.past.length - 1];
  const voted = !!last && (v.phase === 'night' || v.past.length === v.day);
  const had = me === null ? null : v.seats[me].claim;
  const claim = d.claim ?? had;
  const left =
    me === null ? 0 : findingsLeft(v, me) - d.reports.filter((r) => r.kind !== 'guarded').length;

  const offer = (i: number): ReportKind[] => {
    if (me === null) return [];
    const kinds: ReportKind[] = ['mafia', 'clear', 'guarded'];
    return kinds.filter(
      (kind) =>
        canReport(v, me, claim, { kind, target: i }) &&
        (kind === 'guarded' || left > 0 || d.reports.some((r) => r.target === i)),
    );
  };
  const canChoose = (i: number) => {
    if (!acting) return false;
    if (v.phase === 'night') return canPick(v, me, i);
    if (v.phase === 'vote') return canVote(v, me, i);
    return canVote(v, me, i) || offer(i).length > 0;
  };

  const chooseClaim = (c: Claim | 'none') => {
    const next = c === 'none' ? null : c;
    const now = next ?? had;
    let reports: Report[] = [];
    if (me !== null && now === 'detective' && role === 'detective') {
      for (const x of [...v.deeds].sort((a, b) => +b.hit - +a.hit)) {
        const r: Report = { kind: x.hit ? 'mafia' : 'clear', target: x.target };
        if (canReport(v, me, now, r) && !reports.some((o) => o.target === x.target))
          reports.push(r);
      }
      reports = reports.slice(0, Math.max(0, findingsLeft(v, me)));
    }
    const deed = v.deeds[v.deeds.length - 1];
    if (now === 'doctor' && role === 'doctor' && deed && strikes(v))
      reports = [{ kind: 'guarded', target: deed.target }];
    set({ claim: next, reports, pick: null });
  };
  const stance = (kind: Stance['kind']) => {
    const same = d.stance?.kind === kind && d.stance.target === d.pick;
    set({ stance: same ? null : { kind, target: d.pick! }, pick: null });
  };
  const report = (kind: ReportKind) => {
    const same = d.reports.some((r) => r.kind === kind && r.target === d.pick);
    const rest = d.reports.filter(
      (r) => r.target !== d.pick && !(kind === 'guarded' && r.kind === kind),
    );
    set({ reports: same ? rest : [...rest, { kind, target: d.pick! }], pick: null });
  };
  const empty = !d.claim && !d.stance && !d.reports.length;

  // What happened most recently.
  const fate = (i: number) => {
    const r = v.seats[i].role;
    return r ? ` ${i === me ? 'You were' : 'They were'} ${A_ROLE[r]}.` : '';
  };
  let news: string;
  if (voted)
    news =
      last.out === null
        ? 'The vote took nobody out.'
        : `${was(last.out)} voted out.${fate(last.out)}`;
  else if (v.phase === 'night')
    news = `${v.mafia === 1 ? 'One player is' : `${v.mafia} players are`} secretly Mafia.`;
  else if (v.victim !== null) news = `${was(v.victim)} taken out in the night.${fate(v.victim)}`;
  else news = strikes(v) ? 'Everyone survived the night.' : 'A quiet night. Everyone is still in.';

  const deed = v.deeds[v.deeds.length - 1];
  let secret = '';
  if (open && deed && !voted && v.phase !== 'night' && deed.day === v.day) {
    if (role === 'detective')
      secret = `${name(deed.target)} is ${deed.hit ? 'Mafia' : 'innocent'}.`;
    if (role === 'doctor' && deed.hit)
      secret = `You saved ${deed.target === me ? 'yourself' : name(deed.target)}.`;
    if (role === 'mafia' && strikes(v) && !deed.hit)
      secret = `The Doctor saved ${name(deed.target)}.`;
  }

  const waiting = v.seats.filter((s) => !s.out && !s.done).length;
  const verb = nightVerb(v, role);
  let hint = '';
  if (over) {
    hint = v.winner ? 'Every role is revealed.' : 'The game ended early.';
  } else if (me === null) hint = night ? 'The town is asleep.' : 'You are watching.';
  else if (v.seats[me].out) hint = "You're out. Watch how it ends.";
  else if (covered) hint = 'Show your role to act tonight.';
  else if (v.phase === 'talk') {
    if (!acting) hint = `${name(v.speaker!)} is speaking…`;
    else if (d.pick !== null)
      hint = `What do you say about ${d.pick === me ? 'yourself' : name(d.pick)}?`;
    else
      hint = empty ? 'Your turn to speak. Pick a player or claim a role.' : 'Add more, or say it.';
  } else if (!acting) hint = `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`;
  else if (night) hint = verb.ask;
  else hint = v.talk ? 'Vote in secret for someone to take out.' : 'Talk it over, then vote.';

  const told = (i: number) =>
    v.reports.filter((r) => r.target === i && (r.kind !== 'guarded' || r.day === v.day));

  const tile = (i: number) => {
    const s = v.seats[i];
    const known = s.role && (open || (s.out && v.reveal)) ? s.role : null;
    const check = open && role === 'detective' ? v.deeds.find((x) => x.target === i) : undefined;
    const mine = v.picks.find((p) => p.target === i && (!night || open));
    const can = canChoose(i);
    const speaking = !over && v.speaker === i;
    const heat = v.seats.filter(
      (o) => o.stance?.kind === 'suspect' && o.stance.target === i,
    ).length;

    let line = '';
    if (over) {
      if (v.winner)
        line = !s.out
          ? 'Survived'
          : s.out.how === 'night'
            ? `Out night ${s.out.day}`
            : `Out day ${s.out.day}`;
    } else if (speaking) line = i === me ? 'Your turn' : 'Speaking…';
    else if (voted) {
      const t = last.votes[i];
      if (!s.out || (s.out.how === 'vote' && s.out.day === v.past.length))
        line = t === null ? 'Skipped vote' : `Voted ${obj(t)}`;
    } else if (s.stance)
      line = `${s.stance.kind === 'suspect' ? 'Suspects' : 'Trusts'} ${obj(s.stance.target)}`;
    else if (v.phase === 'talk' && s.done) line = 'Spoke';
    const ready = !over && v.phase !== 'talk' && s.done;
    if (!line && ready) line = night ? 'Ready' : 'Voted';
    if (!line && s.out) line = 'Out';

    const tags: { text: string; tone: string; key: string }[] = [];
    const echoed =
      check &&
      v.reports.some(
        (r) => r.by === me && r.target === i && r.kind === (check.hit ? 'mafia' : 'clear'),
      );
    if (check && !known && !echoed)
      tags.push({
        key: 'c',
        text: check.hit ? 'Is Mafia' : 'Innocent',
        tone: check.hit ? 'bad' : 'good',
      });
    if (mine && !over)
      tags.push({
        key: 'm',
        text: mine.seat === me ? 'Your pick' : `${name(mine.seat)}'s pick`,
        tone: 'hold',
      });
    if (!over)
      for (const r of told(i))
        tags.push({
          key: `${r.by}${r.kind}`,
          text: `${TOLD[r.kind]} · ${name(r.by)}`,
          tone: r.kind === 'mafia' ? 'bad' : r.kind === 'clear' ? 'good' : 'soft',
        });
    if (acting && v.phase === 'talk') {
      if (d.stance?.target === i)
        tags.push({
          key: 'ds',
          text: d.stance.kind === 'suspect' ? 'You suspect' : 'You trust',
          tone: 'draft',
        });
      for (const r of d.reports)
        if (r.target === i) tags.push({ key: 'dr', text: `Say: ${TOLD[r.kind]}`, tone: 'draft' });
    }
    const claimed = i === me && acting && v.phase === 'talk' ? claim : s.claim;
    const roleLine = known ? ROLE_NAMES[known] : claimed ? `Says ${SHORT[claimed]}` : '';
    const won = !!v.winner && !!s.role && sideOf(s.role) === v.winner;

    const body = (
      <>
        <span className="m-face" aria-hidden="true">
          <Token seat={i} color={known === 'mafia' ? 'var(--z-bad)' : s.out ? 'light' : undefined}>
            {known ? <Icon name={known} /> : initial(name(i))}
          </Token>
        </span>
        <span className="m-who">
          <b>
            {name(i)}
            {ready && line !== 'Ready' && line !== 'Voted' && (
              <span className="m-ready" role="img" aria-label={night ? 'ready' : 'voted'}>
                ✓
              </span>
            )}
          </b>
          {roleLine && <span className="m-role">{roleLine}</span>}
          {line && <span className="m-line">{line}</span>}
        </span>
        {heat > 0 && !over && (
          <span className="m-heat" title="Players who suspect them">
            {heat}
            <span className="m-sr"> suspecting</span>
          </span>
        )}
        {won && <span className="m-won">Won</span>}
        {tags.length > 0 && (
          <span className="m-tags">
            {tags.map((t) => (
              <span key={t.key} data-tone={t.tone}>
                {t.text}
              </span>
            ))}
          </span>
        )}
      </>
    );
    const props = {
      className: 'm-seat',
      'data-out': s.out ? true : undefined,
      'data-now': speaking || undefined,
      'data-role': known ?? undefined,
    };
    return (
      <li key={i}>
        {can ? (
          <button
            type="button"
            {...props}
            aria-pressed={d.pick === i}
            onClick={() => set({ pick: d.pick === i ? null : i })}
          >
            {body}
          </button>
        ) : (
          <div {...props}>{body}</div>
        )}
      </li>
    );
  };

  const summary: string[] = [];
  if (d.claim && d.claim !== had) summary.push(`I'm ${A_ROLE[d.claim]}.`);
  for (const r of d.reports) summary.push(phrase(r, r.target === me ? 'myself' : name(r.target)));
  if (d.stance) summary.push(`I ${d.stance.kind} ${name(d.stance.target)}.`);

  const crew = v.seats.flatMap((s, i) => (i !== me && s.role === 'mafia' ? [name(i)] : []));
  const mineWon = !!v.winner && !!role && sideOf(role) === v.winner;
  const title = !over
    ? `${night ? 'Night' : 'Day'} ${v.day}`
    : !v.winner
      ? 'Game over'
      : v.winner === 'none'
        ? 'A draw'
        : !role
          ? 'All revealed'
          : mineWon
            ? 'You win'
            : 'You lose';
  const step = over ? '' : night ? '' : v.phase === 'talk' ? 'Discussion' : 'Vote';

  return (
    <Board className="mafia" data-night={night || undefined}>
      <header className="m-head">
        <div className="m-when">
          <h2>
            {!over && <Icon name={night ? 'night' : 'day'} />}
            {title}
            {step && <small>{step}</small>}
          </h2>
          <p>{news}</p>
          {secret && <p className="m-secret">{secret}</p>}
          {role && !over && (
            <p className="m-goal">
              {open
                ? `${GOALS[role]}${role === 'mafia' && crew.length ? ` With ${crew.join(' and ')}.` : ''}`
                : 'Your role is hidden. Tap the card to see it.'}
            </p>
          )}
        </div>
        {role && (
          <div className="m-mine" data-role={open ? role : undefined}>
            <Card
              faceDown={!open}
              label={open ? `You are ${ROLE_NAMES[role]}. Hide your role` : 'Show your role'}
              onClick={over ? undefined : () => setShown(!shown)}
            >
              <Icon name={role} />
              <span>{SHORT[role]}</span>
            </Card>
          </div>
        )}
      </header>

      <ul className="m-table" aria-label="Players" onKeyDown={arrows}>
        {v.seats.map((_, i) => tile(i))}
      </ul>

      <section className="m-act" aria-label="Your move">
        <p className="m-hint" role="status">
          {hint}
        </p>
        {covered && (
          <Button primary onClick={() => setShown(true)}>
            Show my role
          </Button>
        )}
        {acting && night && (
          <Button
            primary
            disabled={d.pick === null}
            onClick={() => send(() => move('act', d.pick!))}
          >
            {d.pick === null
              ? 'Pick a player'
              : `${verb.do} ${d.pick === me ? 'yourself' : name(d.pick)}`}
          </Button>
        )}
        {acting && v.phase === 'vote' && (
          <div className="m-row">
            <Button
              primary
              disabled={d.pick === null}
              onClick={() => send(() => move('vote', d.pick))}
            >
              {d.pick === null ? 'Pick a player' : `Vote out ${name(d.pick)}`}
            </Button>
            <Button onClick={() => send(() => move('vote', null))}>Skip vote</Button>
          </div>
        )}
        {acting && v.phase === 'talk' && (
          <>
            {d.pick !== null ? (
              <fieldset className="m-row" aria-label={`About ${name(d.pick)}`}>
                {canVote(v, me, d.pick) && (
                  <>
                    <Button onClick={() => stance('suspect')}>Suspect</Button>
                    <Button onClick={() => stance('trust')}>Trust</Button>
                  </>
                )}
                {offer(d.pick).map((k) => (
                  <Button key={k} data-kind={k} onClick={() => report(k)}>
                    {k === 'mafia'
                      ? 'Checked: Mafia'
                      : k === 'clear'
                        ? 'Checked: clear'
                        : 'I guarded them'}
                  </Button>
                ))}
              </fieldset>
            ) : (
              <div className="m-claim">
                <span aria-hidden="true">Claim</span>
                <Choice<Claim | 'none'>
                  label="Claim a role"
                  value={claim ?? 'none'}
                  onChange={chooseClaim}
                  options={[
                    ...(had ? [] : [{ value: 'none' as const, label: 'None' }]),
                    ...CLAIMS.map((c) => ({ value: c, label: SHORT[c] })),
                  ]}
                />
              </div>
            )}
            {summary.length > 0 && <p className="m-say">“{summary.join(' ')}”</p>}
            <div className="m-row">
              {!empty && (
                <Button
                  primary
                  onClick={() =>
                    send(() =>
                      move('speak', { claim: d.claim, stance: d.stance, reports: d.reports }),
                    )
                  }
                >
                  Say it
                </Button>
              )}
              {empty ? (
                <Button onClick={() => send(() => move('speak', {}))}>Stay quiet</Button>
              ) : (
                <Button onClick={() => setHeld(blank)}>Clear</Button>
              )}
            </div>
          </>
        )}
      </section>
    </Board>
  );
}

function nightVerb(v: Seen, role: Role | null) {
  const quiet = !strikes(v);
  if (role === 'detective') return { ask: 'Choose someone to investigate.', do: 'Investigate' };
  if (role === 'mafia' && !quiet)
    return { ask: 'Choose whom the Mafia take out tonight.', do: 'Take out' };
  if (role === 'doctor' && !quiet)
    return { ask: 'Choose someone to protect tonight.', do: 'Protect' };
  if (role === 'mafia')
    return { ask: 'The Mafia lie low tonight. Size someone up.', do: 'Size up' };
  return { ask: 'The town sleeps. Whom do you suspect?', do: 'Suspect' };
}

/** Arrow keys move between the players who can be picked. */
function arrows(e: Key<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  const list = [...e.currentTarget.querySelectorAll('button')];
  const next = list[list.indexOf(e.target as HTMLButtonElement) + by];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

/** The number in "Bot 3", or the first letter of a name. */
const initial = (n: string) => /\d+$/.exec(n)?.[0].slice(-2) ?? [...n][0]?.toUpperCase();

function phrase(r: Report, who: string) {
  if (r.kind === 'guarded') return `I guarded ${who}.`;
  return `I checked ${who}: ${r.kind === 'mafia' ? 'Mafia' : 'clear'}.`;
}
