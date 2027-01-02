import {
  defineMini,
  type MiniIcon,
  type MiniReport,
  type MiniSaid,
  miniCouncil,
  miniSays,
  miniWho,
  suspectCount,
} from 'zolvery';
import {
  CLAIMS,
  type Claim,
  canPick,
  canReport,
  canVote,
  findingsLeft,
  type ReportKind,
  ROLE_NAMES,
  type Role,
  strikes,
  type View,
} from './rules';

const SHORT: Record<Role, string> = { ...ROLE_NAMES, town: 'Town' };
const A_ROLE: Record<Role, string> = {
  mafia: 'Mafia',
  detective: 'the Detective',
  doctor: 'the Doctor',
  town: 'a Townsperson',
};
const GOALS: Record<Role, string> = {
  mafia: 'outnumber the town',
  detective: 'find the Mafia for the town',
  doctor: 'keep the town alive',
  town: 'find the Mafia',
};
const ART = { mafia: 'moon', detective: 'eye', doctor: 'heart', town: 'house' } as const;
const TOLD: Record<ReportKind, string> = { mafia: 'Mafia', clear: 'clear', guarded: 'guarded' };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function nightVerb(
  v: View,
  role: Role | null,
): { ask: string; does: string; icon: MiniIcon; also: string[] } {
  const quiet = !strikes(v);
  if (role === 'detective')
    return {
      ask: 'Choose someone to investigate',
      does: 'Investigate {who}',
      icon: 'choose',
      also: ['check {who}', 'inspect {who}', 'look at {who}'],
    };
  if (role === 'mafia' && !quiet)
    return {
      ask: 'Choose whom the Mafia take out tonight',
      does: 'Take out {who}',
      icon: 'attack',
      also: ['take {who} out', 'kill {who}', 'eliminate {who}', 'target {who}'],
    };
  if (role === 'doctor' && !quiet)
    return {
      ask: 'Choose someone to protect tonight',
      does: 'Protect {who}',
      icon: 'defend',
      also: ['save {who}', 'guard {who}', 'heal {who}'],
    };
  if (role === 'mafia')
    return {
      ask: 'The Mafia lie low tonight. Size someone up',
      does: 'Size up {who}',
      icon: 'choose',
      also: ['size {who} up', 'pick {who}'],
    };
  return {
    ask: 'The town sleeps. Whom do you suspect?',
    does: 'Suspect {who}',
    icon: 'challenge',
    also: ['i suspect {who}', 'mark {who}'],
  };
}

export default defineMini<View>({
  accent: 'lilac',
  players: 6,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const role = ctx.watching ? null : v.seats[me].role;
    const night = v.phase === 'night' && !ctx.result;
    const last = v.past[v.past.length - 1];
    const voted = !!last && (v.phase === 'night' || v.past.length === v.day);
    const fate = (i: number) => {
      const r = v.seats[i].role;
      return r && (v.reveal || !v.winner) ? `, ${A_ROLE[r]}` : '';
    };
    const news = voted
      ? last.out === null
        ? 'The vote took nobody out'
        : `${miniSays(last.out, 'were', 'was')} voted out${fate(last.out)}`
      : v.phase === 'night'
        ? `${v.mafia === 1 ? 'One player is' : `${v.mafia} players are`} secretly Mafia`
        : v.victim !== null
          ? `${miniSays(v.victim, 'were', 'was')} taken out in the night${fate(v.victim)}`
          : strikes(v)
            ? 'Everyone survived the night'
            : 'A quiet night. Everyone is still in';

    const deed = v.deeds[v.deeds.length - 1];
    let secret = '';
    if (deed && !voted && v.phase !== 'night' && deed.day === v.day) {
      if (role === 'detective') secret = `{${deed.target}} is ${deed.hit ? 'Mafia' : 'innocent'}`;
      if (role === 'doctor' && deed.hit)
        secret = `you saved ${deed.target === me ? 'yourself' : `{${deed.target}}`}`;
      if (role === 'mafia' && strikes(v) && !deed.hit) secret = `the Doctor saved {${deed.target}}`;
    }
    const crew = v.seats.flatMap((s, i) => (i !== me && s.role === 'mafia' ? [i] : []));
    const stances = v.seats.map((s) => s.stance);

    const c = miniCouncil(ctx, {
      at: `${v.day}-${v.phase}`,
      role: role && {
        name: SHORT[role],
        says: A_ROLE[role],
        art: { name: ART[role], tone: role === 'mafia' ? 'bad' : 'accent' },
        bad: role === 'mafia',
        goal: `${GOALS[role]}${role === 'mafia' && crew.length ? `, with ${miniWho(crew)}` : ''}`,
        secret,
      },
      stats: [
        {
          label: night ? 'Night' : 'Day',
          value: v.day,
          a11y: `${night ? 'Night' : 'Day'} ${v.day}`,
        },
      ],
      seat(i, { over }) {
        const s = v.seats[i];
        const shown = s.role && (over || (s.out && v.reveal)) ? s.role : null;
        if (over)
          return {
            role: shown && SHORT[shown],
            note:
              v.winner &&
              (!s.out ? 'survived' : `out ${s.out.how === 'night' ? 'night' : 'day'} ${s.out.day}`),
            out: !!s.out,
            on: shown === 'mafia',
          };
        let note = '';
        if (voted) {
          const t = last.votes[i];
          if (!s.out || (s.out.how === 'vote' && s.out.day === v.past.length))
            note = t === null ? 'skipped the vote' : `voted for {${t}}`;
        }
        const check = role === 'detective' ? v.deeds.find((x) => x.target === i) : undefined;
        const mine = v.picks.find((p) => p.vote === i);
        const heat = suspectCount(stances, i);
        const told = v.reports
          .filter((r) => r.target === i && (r.kind !== 'guarded' || r.day === v.day))
          .reverse()
          .map((r) =>
            r.kind === 'guarded'
              ? `{${r.by}} said they guarded them`
              : `{${r.by}} reported them ${TOLD[r.kind]}`,
          );
        return {
          role: shown ? SHORT[shown] : s.claim && `says ${SHORT[s.claim]}`,
          secret:
            !shown && i !== me && s.role
              ? SHORT[s.role]
              : check && !shown && (check.hit ? 'is Mafia' : 'innocent'),
          stance: !voted && s.stance ? s.stance : null,
          note,
          about: [heat > 0 && `${heat} suspecting`, ...told],
          secrets: [!!mine && (mine.seat === me ? 'your pick' : `{${mine.seat}'s} pick`)],
          done: v.phase !== 'talk' && s.done && (night ? 'ready' : 'voted'),
          out: !!s.out,
          on: v.speaker === i,
        };
      },
    });

    if (c.over) {
      const end = !v.winner
        ? 'The game ended early'
        : v.winner === 'none'
          ? 'Nobody won'
          : v.winner === 'town'
            ? 'The town wins'
            : 'The Mafia win';
      return c.view({ prompt: end, about: end, news });
    }

    const alive = v.seats.filter((s) => !s.out).length;
    const waiting = `Waiting for ${plural(v.seats.filter((s) => !s.out && !s.done).length, 'player')}`;
    const common = {
      about: `${night ? 'Night' : 'Day'} ${v.day}, ${alive} still in`,
      news,
      facts: [`${v.mafia} Mafia in the game`],
    };
    const idle = !ctx.watching && v.seats[me].out ? "You're out. Watch how it ends" : waiting;

    if (night) {
      const verb = nightVerb(v, role);
      const step = c.vote({
        vote: (i) => ['act', i],
        can: (i) => canPick(v, me, i),
        does: verb.does,
        icon: verb.icon,
        aliases: verb.also,
        prompt: verb.ask,
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : idle,
        secret: true,
        covered: 'Show your role to act tonight',
      });
    }

    if (v.phase === 'vote') {
      const step = c.vote({
        vote: (i) => ['vote', i],
        can: (i) => canVote(v, me, i),
        does: 'Vote out {who}',
        aliases: ['vote for {who}', 'vote {who}', 'accuse {who}', 'eliminate {who}'],
        icon: 'challenge',
        caution: "Your vote can't be changed",
        skip: { label: 'Skip vote', move: ['vote', null] },
        prompt: v.talk ? 'Vote in secret for someone to take out' : 'Talk it over, then vote',
      });
      return c.view({ ...common, ...step, prompt: c.acting ? step.prompt : idle });
    }

    const had = ctx.watching ? null : v.seats[me].claim;
    const reports = (s: MiniSaid<Claim, ReportKind>): MiniReport<ReportKind>[] => {
      const claim = s.claim ?? had;
      const can = (kind: ReportKind) => (target: number) =>
        canReport(v, me, claim, { kind, target });
      const truth = (i: number, kind: ReportKind) => {
        if (!c.open || role !== claim) return [];
        const d = kind === 'guarded' ? deed : v.deeds.find((x) => x.target === i);
        const real = d && d.target === i && (kind === 'guarded' || d.hit === (kind === 'mafia'));
        return [!!real && 'what really happened'];
      };
      if (claim === 'doctor')
        return [
          {
            is: 'guarded',
            label: 'I guarded them',
            tag: 'Guarded',
            says: 'Say you guarded {who}',
            can: can('guarded'),
            group: 'guard',
            icon: 'defend',
            aliases: ['i guarded {who}', 'i protected {who}', 'say you protected {who}'],
            about: (i) => truth(i, 'guarded'),
          },
        ];
      if (claim !== 'detective') return [];
      const most = findingsLeft(v, me);
      return (['mafia', 'clear'] as const).map((kind) => ({
        is: kind,
        label: `Checked: ${TOLD[kind]}`,
        tag: kind === 'mafia' ? 'Mafia' : 'Clear',
        says: `Report {who} as ${TOLD[kind]}`,
        can: can(kind),
        group: 'check',
        most,
        icon: kind === 'mafia' ? 'challenge' : 'defend',
        aliases:
          kind === 'mafia'
            ? ['{who} is mafia', 'say {who} is mafia', 'i checked {who}, mafia']
            : [
                '{who} is clear',
                'say {who} is clear',
                '{who} is innocent',
                'report {who} as innocent',
              ],
        about: (i) => truth(i, kind),
      }));
    };
    const step = c.talk<Claim, ReportKind>({
      combine: true,
      stances: (i) => canVote(v, me, i),
      claimed: had,
      claims: CLAIMS.map((k) => ({
        is: k,
        label: SHORT[k],
        says: `Claim to be ${A_ROLE[k]}`,
        aliases: [SHORT[k], `claim ${k}`, `i'm ${A_ROLE[k]}`, `i am ${A_ROLE[k]}`, ROLE_NAMES[k]],
      })),
      reports,
      prompt: 'Speak about a player or claim a role',
      say: (s) => [
        'speak',
        Object.keys(s).length
          ? {
              claim: s.claim ?? null,
              stance: s.stance ?? null,
              reports: (s.reports ?? []).map((f) => ({ kind: f.is, target: f.target })),
            }
          : {},
      ],
    });
    return c.view({
      ...common,
      ...step,
      prompt: c.acting ? step.prompt : `{${v.speaker}} is speaking`,
    });
  },
});
