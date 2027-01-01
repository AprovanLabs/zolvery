import {
  type Beat,
  Board,
  Button,
  defineGame,
  discussionSetting,
  RoleHeader,
  Roster,
  type RosterSeat,
  type RosterTag,
  SIDE_WINS,
  Steady,
  suspectCount,
  Talk,
  useBeat,
  useCover,
  useDraft,
  useKeys,
  useSend,
  useStanceBeat,
  useTable,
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
  cast,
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
  serverHosted: true,
  settings: {
    opening: {
      type: 'choice',
      label: 'First night',
      description: 'A quiet first night takes nobody out, so everyone gets to talk.',
      options: [
        { value: 'strike', label: 'Mafia strike' },
        { value: 'quiet', label: 'Quiet' },
      ],
      default: 'strike',
    },
    talk: discussionSetting('Statements in turn'),
    reveal: {
      type: 'toggle',
      label: 'Reveal roles when out',
      description: "Shows each player's secret role as soon as they leave the game.",
      default: true,
    },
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
    return cast.win(s.roles, s.winner, s.winner === 'town' ? 'The town wins' : 'The Mafia win');
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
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
  pick: number | null;
  claim: Claim | null;
  stance: Stance | null;
  reports: Report[];
}

const BLANK: Draft = { pick: null, claim: null, stance: null, reports: [] };

export default function View({
  state: v,
  me,
  seats,
  result,
  move,
  myTurn,
}: ViewProps<typeof game>) {
  const [d, setD] = useDraft(BLANK, `${v.day}-${v.phase}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const cover = useCover();
  useKeys((key) => {
    if (key === 'Escape') set({ pick: null });
  });
  const send = useSend();

  const name = (i: number) => seats[i].name;
  const obj = (i: number) => (i === me ? 'you' : name(i));
  const was = (i: number) => (i === me ? 'You were' : `${name(i)} was`);
  const fate = (i: number) => {
    const r = v.seats[i].role;
    return r && (v.reveal || !v.winner)
      ? ` ${i === me ? 'You were' : 'They were'} ${A_ROLE[r]}.`
      : '';
  };
  const table = useTable();
  const stanceBeat = useStanceBeat();

  const beat = useBeat(v, (a, b) => {
    const out: Beat[] = [];
    const by = a.speaker;
    if (a.phase === 'talk' && by !== null && by !== me && (b.speaker !== by || b.day !== a.day)) {
      const stance =
        b.past.length > a.past.length ? b.past[a.past.length].stances[by] : b.seats[by].stance;
      const c = b.seats[by].claim;
      const said: string[] = [];
      if (c && c !== a.seats[by].claim)
        said.push(`${table.say(by, 'claim', 'claims')} to be ${A_ROLE[c]}.`);
      const reports = b.reports.slice(a.reports.length).filter((r) => r.by === by);
      for (const r of reports)
        said.push(
          r.kind === 'guarded'
            ? `Says they guarded ${r.target === by ? 'themselves' : obj(r.target)}.`
            : `Says ${obj(r.target)} ${r.target === me ? 'are' : 'is'} ${r.kind === 'mafia' ? 'Mafia' : 'clear'}.`,
        );
      const one = stanceBeat(by, stance);
      if (!said.length) out.push(one);
      else if (stance) out.push({ ...one, detail: said.join(' '), long: true });
      else {
        const r = reports[0];
        const lead = c && c !== a.seats[by].claim;
        out.push({
          by,
          at: r?.target,
          text: lead ? said[0] : `${name(by)} ${said[0].replace('Says', 'says')}`,
          detail: said.slice(1).join(' ') || undefined,
          mark: lead ? SHORT[c!] : 'Reports',
          hit: r && TOLD[r.kind],
          tone: r ? (r.kind === 'mafia' ? 'bad' : 'good') : undefined,
        });
      }
    }
    if (b.past.length > a.past.length) {
      const day = b.past[b.past.length - 1];
      const n = day.votes.filter((t) => t !== null && t === day.out).length;
      out.push(
        day.out === null
          ? { text: 'The vote took nobody out.', detail: 'No one had the most votes.', long: true }
          : {
              at: day.out,
              text: `${was(day.out)} voted out.`,
              detail: `${n} ${n === 1 ? 'vote' : 'votes'}.${fate(day.out)}`,
              hit: 'Out',
              tone: 'bad',
              long: true,
            },
      );
    } else if (a.phase === 'night' && (b.phase !== 'night' || b.winner)) {
      out.push(
        b.victim !== null
          ? {
              at: b.victim,
              text: `${was(b.victim)} taken out in the night.`,
              detail: fate(b.victim).trim() || 'The Mafia struck.',
              hit: 'Out',
              tone: 'bad',
              long: true,
            }
          : {
              text: strikes(b) ? 'Everyone survived the night.' : 'A quiet night.',
              detail: `Day ${b.day} begins.`,
              tone: 'good',
            },
      );
    }
    return out;
  });

  const over = !!result && !beat.busy;
  const night = v.phase === 'night' && !over;
  const role = me === null ? null : v.seats[me].role;
  const open = cover.open;
  const active = myTurn && !result && !beat.busy && me !== null;
  const covered = active && night && !open;
  const acting = active && !covered;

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

  const chooseClaim = (next: Claim | null) => {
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
  const report = (kind: ReportKind) => {
    const same = d.reports.some((r) => r.kind === kind && r.target === d.pick);
    const rest = d.reports.filter(
      (r) => r.target !== d.pick && !(kind === 'guarded' && r.kind === kind),
    );
    set({ reports: same ? rest : [...rest, { kind, target: d.pick! }], pick: null });
  };

  // What happened most recently.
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
      hint =
        !d.claim && !d.stance && !d.reports.length
          ? 'Your turn to speak. Pick a player or claim a role.'
          : 'Add more, or say it.';
  } else if (!acting) hint = `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`;
  else if (night) hint = verb.ask;
  else hint = v.talk ? 'Vote in secret for someone to take out.' : 'Talk it over, then vote.';

  const told = (i: number) =>
    v.reports.filter((r) => r.target === i && (r.kind !== 'guarded' || r.day === v.day));

  const tile = (i: number): RosterSeat => {
    const s = v.seats[i];
    const hidden = !!result && !over && !(s.out && v.reveal) && i !== me;
    const known = s.role && !hidden && (open || (s.out && v.reveal)) ? s.role : null;
    const check = open && role === 'detective' ? v.deeds.find((x) => x.target === i) : undefined;
    const mine = v.picks.find((p) => p.vote === i && (!night || open));
    const speaking = !over && v.speaker === i;
    const heat = suspectCount(
      v.seats.map((o) => o.stance),
      i,
    );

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

    const tags: RosterTag[] = [];
    const echoed =
      check &&
      v.reports.some(
        (r) => r.by === me && r.target === i && r.kind === (check.hit ? 'mafia' : 'clear'),
      );
    if (check && !known && !echoed)
      tags.push({
        text: check.hit ? 'Is Mafia' : 'Innocent',
        tone: check.hit ? 'bad' : 'good',
      });
    if (mine && !over)
      tags.push({
        text: mine.seat === me ? 'Your pick' : `${name(mine.seat)}'s pick`,
        tone: 'hold',
      });
    if (!over)
      for (const r of told(i))
        tags.push({
          text: `${TOLD[r.kind]} · ${name(r.by)}`,
          tone: r.kind === 'mafia' ? 'bad' : r.kind === 'clear' ? 'good' : undefined,
        });
    if (acting && v.phase === 'talk') {
      if (d.stance?.target === i)
        tags.push({
          text: d.stance.kind === 'suspect' ? 'You suspect' : 'You trust',
          tone: 'draft',
        });
      for (const r of d.reports)
        if (r.target === i) tags.push({ text: `Say: ${TOLD[r.kind]}`, tone: 'draft' });
    }
    const claimed = i === me && acting && v.phase === 'talk' ? claim : s.claim;
    const roleLine = known ? ROLE_NAMES[known] : claimed ? `Says ${SHORT[claimed]}` : '';
    const won = over && !!v.winner && !!s.role && sideOf(s.role) === v.winner;

    return {
      id: known ?? undefined,
      art: known ? <Icon name={known} /> : undefined,
      color: known === 'mafia' ? 'var(--z-bad)' : undefined,
      role: roleLine,
      note: line,
      out: !!s.out,
      now: speaking,
      done: ready && line !== 'Ready' && line !== 'Voted' && (night ? 'ready' : 'voted'),
      heat: over ? 0 : heat,
      won,
      tags,
    };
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
    <Board className="mafia">
      <RoleHeader
        title={
          <>
            {!over && <Icon name={night ? 'night' : 'day'} />}
            {title}
          </>
        }
        step={step}
        prompt={hint}
        active={active}
        beat={beat}
        news={over ? `${news} ${hint}` : news}
        secret={secret}
        goal={
          role &&
          `${GOALS[role]}${role === 'mafia' && crew.length ? ` With ${crew.join(' and ')}.` : ''}`
        }
        role={role && SHORT[role]}
        art={role && <Icon name={role} />}
        tone={role === 'mafia' ? 'bad' : undefined}
        cover={cover}
      />

      <Roster
        seat={tile}
        beat={beat}
        onPick={(i) => set({ pick: d.pick === i ? null : i })}
        canPick={canChoose}
        picked={d.pick}
        dim={night}
        realNames
      />

      {!over && (
        <section className="m-act" aria-label="Your move">
          <Steady height={me === null ? undefined : 96}>
            {covered && (
              <Button primary onClick={cover.show}>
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
              <Talk<Claim>
                about={d.pick}
                stance={d.stance}
                onStance={
                  d.pick !== null && canVote(v, me, d.pick)
                    ? (stance) => set({ stance, pick: null })
                    : undefined
                }
                claims={CLAIMS.map((c) => ({ value: c, label: SHORT[c] }))}
                claim={claim}
                claimed={!!had}
                onClaim={chooseClaim}
                said={summary.join(' ')}
                onSay={(some) =>
                  send(() =>
                    move(
                      'speak',
                      some ? { claim: d.claim, stance: d.stance, reports: d.reports } : {},
                    ),
                  )
                }
                onClear={() => setD(BLANK)}
              >
                {d.pick !== null &&
                  offer(d.pick).map((k) => (
                    <Button key={k} data-kind={k} onClick={() => report(k)}>
                      {k === 'mafia'
                        ? 'Checked: Mafia'
                        : k === 'clear'
                          ? 'Checked: clear'
                          : 'I guarded them'}
                    </Button>
                  ))}
              </Talk>
            )}
          </Steady>
        </section>
      )}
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

function phrase(r: Report, who: string) {
  if (r.kind === 'guarded') return `I guarded ${who}.`;
  return `I checked ${who}: ${r.kind === 'mafia' ? 'Mafia' : 'clear'}.`;
}
