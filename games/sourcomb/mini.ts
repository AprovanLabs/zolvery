import { defineMini, miniCouncil, miniSays, miniWho } from 'zolvery';
import {
  type Claim,
  claimsIn,
  combNow,
  crewSizes,
  GOAL,
  isWasp,
  namesFor,
  needed,
  ROLE_NAMES,
  type Role,
  type Round,
  rejected,
  type Sign,
  score,
  seenWasp,
  soured,
  spoiled,
  TRIES,
  type View,
  waspsFor,
} from './rules';

const GOALS: Record<Role, string> = {
  bee: 'fill three combs and work out who the wasps are',
  scout: 'steer the hive, but stay hidden from the Stinger',
  guard: 'shield the real Scout',
  wasp: 'sour three combs without giving yourself away',
  stinger: 'sour three combs, or find the Scout at the end',
  mimic: 'sour three combs. The Guard may take you for the Scout',
  shade: 'sour three combs. The Scout can’t see you',
  stray: 'sour three combs. You don’t know the other wasps',
};
const seenName = (s: Role | Sign) =>
  s === 'foe' ? 'Wasp' : s === 'maybe' ? 'Scout?' : ROLE_NAMES[s];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const tallyOf = (r: Round) => {
  const yes = r.votes.filter(Boolean).length;
  return `${yes} to ${r.votes.length - yes}`;
};
function outcome(n: number, r: Round) {
  const f = soured(r);
  if (spoiled(n, r)) return `Comb ${r.comb + 1} was soured${f > 1 ? ` by ${f} cards` : ''}`;
  return f ? `Comb ${r.comb + 1} held, despite one sour card` : `Comb ${r.comb + 1} is full`;
}
const either = (seats: number[]) => seats.map((i) => `{${i}}`).join(' or ');
const naming = (c: Claim, seats: number[]) =>
  c === 'guard'
    ? `saying the Scout is ${either(seats)}`
    : `naming ${miniWho(seats)} as ${seats.length > 1 ? 'wasps' : 'a wasp'}`;

export default defineMini<View>({
  accent: 'sand',
  players: 5,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const n = v.seats.length;
    const role = ctx.watching ? null : (v.seats[me].seen as Role | null);
    const bad = !!role && isWasp(role);
    const comb = combNow(v);
    const size = crewSizes(n)[Math.min(comb, 4)];
    const tries = rejected(v);
    const last: Round | undefined = v.rounds[v.rounds.length - 1];
    const tally = score(v, n);
    const hunting = v.phase === 'guess' && !ctx.result;
    const filling = v.phase === 'fill' && !ctx.result;
    const onCrew = !ctx.result && v.phase !== 'pick' && !hunting;
    const stinger = v.seats.findIndex((s) => s.seen === 'stinger');
    const showVotes = !ctx.result && !!last && (filling || (v.phase === 'pick' && !last.passed));

    let secret = '';
    if (role) {
      const known = v.seats.flatMap((s, i) => (i !== me && s.seen ? [i] : []));
      if (hunting) {
        if (role === 'scout') secret = 'keep a straight face';
      } else if (filling && v.ballot !== null)
        secret = v.ballot ? 'you played a sour card' : 'you played honey';
      else if (known.length)
        secret =
          role === 'guard'
            ? `the Scout is ${either(known)}`
            : `${bad ? 'with you' : known.length > 1 ? 'wasps' : 'wasp'}: ${miniWho(known)}`;
    }

    const c = miniCouncil(ctx, {
      at: `${v.rounds.length}-${v.phase}`,
      role: role && {
        name: ROLE_NAMES[role],
        says:
          role === 'bee' || role === 'wasp' ? `a ${ROLE_NAMES[role]}` : `the ${ROLE_NAMES[role]}`,
        art: { name: 'bee', tone: bad ? 'bad' : 'accent' },
        bad,
        goal: hunting
          ? ''
          : role === 'scout' && v.special.includes('shade')
            ? 'you can’t see the Shade. Stay hidden from the Stinger'
            : GOALS[role],
        secret,
      },
      stats: [
        { label: 'Full', value: tally.good, of: GOAL, a11y: `${tally.good} of ${GOAL} combs full` },
        { label: 'Sour', value: tally.bad, of: GOAL, a11y: `${tally.bad} of ${GOAL} combs sour` },
      ],
      seat(i, { over }) {
        const s = v.seats[i];
        const past = v.rounds
          .slice(-2)
          .map(
            (r) =>
              `comb ${r.comb + 1}: ${r.leader === i ? 'led, ' : ''}${r.crew.includes(i) ? 'on the crew, ' : ''}voted ${r.votes[i] ? 'yes' : 'no'}`,
          );
        if (over || (hunting && seenWasp(s)))
          return {
            role: s.seen && seenName(s.seen),
            note: over && v.guess === i && 'stung',
            on: hunting ? i === stinger : seenWasp(s),
            past,
          };
        const leads = !hunting && i === v.leader;
        const member = onCrew && v.crew.includes(i);
        const vote = showVotes ? (last!.votes[i] ? 'voted yes' : 'voted no') : '';
        return {
          secret: i !== me && s.seen && seenName(s.seen),
          tag: member ? 'Crew' : leads ? 'Lead' : vote && (last!.votes[i] ? 'Yes' : 'No'),
          role: s.claim && `says ${ROLE_NAMES[s.claim]}`,
          note: [
            leads && 'leads',
            member && 'on the crew',
            s.lean !== null && (s.lean ? 'backs the crew' : 'doubts the crew'),
            vote,
          ]
            .filter(Boolean)
            .join(', '),
          stance: s.lean === null ? s.stance : null,
          about: [s.claim && naming(s.claim, s.named)],
          done: s.done && (v.phase === 'talk' ? 'spoke' : 'chose'),
          on: member || (v.phase === 'pick' && leads),
          past,
        };
      },
    });

    const standing = `${tally.good} combs full, ${tally.bad} sour`;
    const past = v.rounds.map(
      (r) =>
        `comb ${r.comb + 1}: {${r.leader}} proposed ${miniWho(r.crew)}, ${r.passed ? 'approved' : 'turned down'} ${tallyOf(r)}${r.cards ? `, ${plural(soured(r), 'sour card')}` : ''}`,
    );
    if (c.over) {
      const g = v.guess!;
      const end =
        v.ending === 'caught'
          ? `${miniSays(g, 'were', 'was')} the Scout. The wasps win`
          : v.ending === 'filled'
            ? `The Stinger guessed {${g}} and missed. The bees win`
            : v.ending === 'soured'
              ? 'Three combs are sour. The wasps win'
              : v.ending === 'stalled'
                ? 'Five crews were turned down. The wasps win'
                : 'The game ended early';
      return c.view({ prompt: end, about: end, facts: [standing], past });
    }

    const crew = `${miniSays(v.leader, 'propose')} ${miniWho(v.crew)}`;
    const news = hunting
      ? 'Three combs are full, and the wasps drop their disguise'
      : filling
        ? `The crew was approved, ${tallyOf(last!)}`
        : v.phase !== 'pick'
          ? crew
          : !last
            ? `${waspsFor(n)} of these ${n} players are wasps in disguise`
            : last.cards
              ? `${outcome(n, last)}, from ${miniWho(last.crew)}`
              : `{${last.leader}'s} crew was turned down, ${tallyOf(last)}`;
    const common = {
      about: hunting ? 'The Sting' : `Comb ${comb + 1}, ${standing}`,
      news,
      facts: [
        !hunting &&
          !filling &&
          tries === TRIES - 1 &&
          'last try: if this crew fails, the wasps win',
        !hunting && !filling && tries > 0 && tries < TRIES - 1 && `${TRIES - tries} tries left`,
        !hunting && needed(n, comb) === 2 && 'this comb takes 2 sour cards',
        `roles in play: ${v.special.map((r) => ROLE_NAMES[r]).join(', ')}`,
      ],
      past,
    };
    const waiting = `Waiting for ${plural(ctx.turn.length, 'player')}`;

    if (v.phase === 'pick') {
      const step = c.team({
        count: size,
        move: (seats) => ['propose', seats],
        does: 'Propose a crew',
        label: 'Propose crew',
        aliases: ['choose a crew', 'pick a crew', 'propose', 'crew'],
        prompt: `You lead. Pick ${plural(size, 'player')} for your crew`,
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : `{${v.leader}} is choosing a crew of ${size}`,
      });
    }
    if (hunting) {
      const step = c.vote({
        vote: (i) => ['guess', i],
        can: (i) => !seenWasp(v.seats[i]),
        does: 'Sting {who}',
        aliases: ['guess {who}', '{who} is the scout', 'accuse {who}'],
        icon: 'attack',
        caution: 'Your one guess decides the game',
        prompt: 'Who is the Scout? Guess right to win',
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : `{${stinger}} is hunting for the Scout`,
      });
    }
    if (filling) {
      const step = c.choose(
        [
          {
            label: 'Fill',
            says: 'Fill the comb',
            move: ['fill', false],
            mark: 'check',
            icon: 'build',
            aliases: ['fill', 'honey', 'play honey', 'add honey'],
          },
          bad && {
            label: 'Sour',
            says: 'Sour the comb',
            move: ['fill', true],
            mark: 'cross',
            icon: 'attack',
            aliases: ['sour', 'spoil it', 'sabotage', 'play sour'],
          },
        ],
        {
          label: 'Your card',
          prompt: bad ? 'Fill the comb or sour it, in secret' : 'Add your honey to the comb',
        },
      );
      return c.view({
        ...common,
        ...step,
        prompt: c.acting
          ? step.prompt
          : v.crew.includes(me) && !ctx.watching
            ? waiting
            : 'The crew is filling the comb',
        secret: true,
        covered: 'Show your role to play your card',
      });
    }
    if (v.phase === 'vote') {
      const step = c.approve({
        vote: (yes) => ['vote', yes],
        what: 'the crew',
        prompt: v.talk ? 'Should this crew go out?' : 'Talk it over. Should this crew go out?',
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting
          ? step.prompt
          : v.ballot !== null && !ctx.watching
            ? `You ${v.ballot ? 'approved' : 'rejected'}. ${waiting}`
            : waiting,
      });
    }

    const step = c.talk<Claim, boolean>({
      combine: true,
      prompt: 'What do you think of this crew?',
      remarks: [
        {
          is: true,
          group: 'lean',
          label: 'Back crew',
          says: 'Back the crew',
          icon: 'defend',
          aliases: ['back crew', 'i back this crew', 'support the crew', 'i like this crew'],
        },
        {
          is: false,
          group: 'lean',
          label: 'Doubt crew',
          says: 'Doubt the crew',
          icon: 'challenge',
          aliases: [
            'doubt crew',
            'i doubt this crew',
            "i don't trust this crew",
            'oppose the crew',
          ],
        },
      ],
      claims: claimsIn(v.special).map((k) => {
        const count = namesFor(n, v.special, k);
        return {
          is: k,
          label: ROLE_NAMES[k],
          names: {
            count,
            does: k === 'guard' ? 'Name {who} as a possible Scout' : 'Name {who} as a wasp',
            prompt:
              k === 'guard' ? 'Name the 2 who may be the Scout' : `Name ${plural(count, 'wasp')}`,
            says: (seats) => naming(k, seats),
          },
        };
      }),
      say: (s) => [
        'speak',
        Object.keys(s).length
          ? {
              lean: s.extra?.lean ?? null,
              stance: s.stance ?? null,
              ...(s.claim ? { claim: s.claim, named: s.named } : {}),
            }
          : {},
      ],
    });
    return c.view({ ...common, ...step, prompt: c.acting ? step.prompt : waiting });
  },
});
