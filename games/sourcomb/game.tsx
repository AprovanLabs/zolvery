import {
  type Beat,
  Board,
  Button,
  Choice,
  Controls,
  Council,
  defineGame,
  discussionSetting,
  Reference,
  Reveal,
  RoleHeader,
  Roster,
  type RosterSeat,
  Row,
  recordSetting,
  SIDE_WINS,
  type Stance,
  Steady,
  Talk,
  Tile,
  useBeat,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecord,
  useSend,
  useStanceBeat,
  useStanceWords,
  useTable,
  type ViewProps,
  VoteButtons,
  VoteHistory,
  type VoteRound,
} from 'zolvery';
import { Comb, Drop, Emblem } from './art';
import { choose } from './bot';
import {
  type Claim,
  cast,
  claimsIn,
  combNow,
  crewSizes,
  type Ending,
  fill,
  filled,
  guess,
  isWasp,
  namesFor,
  needed,
  propose,
  ROLE_NAMES,
  type Role,
  type Round,
  rejected,
  type View as Seen,
  type Sign,
  type Statement,
  score,
  seenWasp,
  setup,
  soured,
  speak,
  spoiled,
  TRIES,
  turn,
  view,
  vote,
  waspsFor,
  winnerOf,
} from './rules';
import './style.css';

const ENDINGS: Record<Ending, string> = {
  filled: 'The bees filled three combs',
  soured: 'The wasps soured three combs',
  stalled: 'Five crews turned down: the wasps win',
  caught: 'The Stinger found the Scout',
};

export const game = defineGame({
  name: 'Sourcomb',
  description:
    'Wasps hide in the hive. Choose crews to fill the combs before winter, and find the traitors among you.',
  seats: [5, 10],
  serverHosted: true,
  settings: {
    talk: discussionSetting(),
    guard: {
      type: 'toggle',
      label: 'Guard and Mimic',
      description:
        'Adds a bee who sees the Scout and the Mimic, a wasp, without knowing which is which.',
      default: false,
    },
    shade: {
      type: 'toggle',
      label: 'Shade',
      description: "Adds a wasp the Scout can't see.",
      default: false,
    },
    stray: {
      type: 'toggle',
      label: 'Stray',
      description: "Adds a wasp who doesn't know the other wasps, and whom they don't know.",
      default: false,
    },
    record: recordSetting('Show past votes during play'),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    propose: (s, crew: number[]) => propose(s, crew),
    speak: (s, said: Statement, { seat }) => speak(s, seat, said),
    vote: (s, yes: boolean, { seat }) => vote(s, seat, yes),
    fill: (s, sour: boolean, { seat, random }) => fill(s, seat, sour, random),
    guess: (s, target: number) => guess(s, target),
  },
  view,
  end: (s) => (s.ending ? cast.win(s.roles, winnerOf(s.ending), ENDINGS[s.ending]) : null),
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: { wins: SIDE_WINS },
});

const GOALS: Record<Role, string> = {
  bee: 'Fill three combs. Work out who the wasps are.',
  scout: 'Steer the hive, but stay hidden from the Stinger.',
  guard: 'Shield the real Scout.',
  wasp: 'Sour three combs without giving yourself away.',
  stinger: 'Sour three combs, or find the Scout at the end.',
  mimic: 'Sour three combs. The Guard may take you for the Scout.',
  shade: 'Sour three combs. The Scout can’t see you.',
  stray: 'Sour three combs. You don’t know the other wasps.',
};
const ABOUT: Record<Role, string> = {
  bee: 'Knows only their own role.',
  scout: 'Sees the wasps and must stay hidden.',
  guard: 'Sees the Scout and the Mimic, not which is which.',
  wasp: 'Knows the other wasps.',
  stinger: 'Guesses the Scout if the bees fill three combs.',
  mimic: 'Looks like the Scout to the Guard.',
  shade: 'Hidden from the Scout.',
  stray: 'Unknown to the other wasps.',
};
const seenName = (s: Role | Sign) =>
  s === 'foe' ? 'Wasp' : s === 'maybe' ? 'Scout?' : ROLE_NAMES[s];
const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Draft {
  pick: number | null;
  many: number[];
  lean: boolean | null;
  stance: Stance | null;
  claim: Claim | null;
}
const BLANK: Draft = { pick: null, many: [], lean: null, stance: null, claim: null };

function outcome(n: number, r: Round) {
  const f = soured(r);
  if (spoiled(n, r)) return `Comb ${r.comb + 1} was soured${f > 1 ? ` by ${f} cards` : ''}.`;
  return f ? `Comb ${r.comb + 1} held, despite one sour card.` : `Comb ${r.comb + 1} is full.`;
}

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const stanceWords = useStanceWords();
  const cover = useCover();
  const record = useRecord();
  const [d, setD] = useDraft(BLANK, `${v.rounds.length}-${v.phase}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const [error, setError] = useDraft('', `${v.rounds.length}-${v.phase}`);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeys((key) => {
    if (key === 'Escape') set({ pick: null, many: [] });
  });

  const n = v.seats.length;
  const obj = (i: number) => (i === me ? 'you' : table.name(i));
  const crewWords = (crew: number[]) => list(crew.map(obj));
  const stanceBeat = useStanceBeat();
  const beat = useBeat(v, (a, b) => {
    if (a.lot !== b.lot) return null;
    const out: Beat[] = [];
    const r = b.rounds[b.rounds.length - 1];
    const voted = b.rounds.length > a.rounds.length;
    if (a.phase === 'pick' && (b.phase !== 'pick' || voted) && a.leader !== me) {
      const crew = voted ? r.crew : b.crew;
      out.push({
        by: a.leader,
        at: crew,
        text: `${table.say(a.leader, 'propose', 'proposes')} ${list(crew.map((i) => (i === a.leader ? 'themselves' : obj(i))))}.`,
        detail: `A crew of ${crew.length} for comb ${combNow(a) + 1}.`,
        mark: 'Lead',
        hit: 'Crew',
      });
    }
    if (a.phase === 'talk' && !voted) {
      const ended = b.phase !== 'talk';
      b.seats.forEach((s, i) => {
        const o = a.seats[i];
        if (i === me || o.done || !(s.done || ended)) return;
        const moved =
          s.stance && (s.stance.kind !== o.stance?.kind || s.stance.target !== o.stance.target);
        const lean =
          s.lean === null
            ? ''
            : `${s.lean ? table.say(i, 'back', 'backs') : table.say(i, 'doubt', 'doubts')} the crew.`;
        const stance = moved ? stanceBeat(i, s.stance) : null;
        if (s.claim && (s.claim !== o.claim || s.named.join() !== o.named.join())) {
          const guard = s.claim === 'guard';
          out.push({
            by: i,
            at: s.named,
            text: `${table.say(i, 'claim', 'claims')} to be the ${ROLE_NAMES[s.claim]}.`,
            detail: guard
              ? `Says the Scout is ${s.named.map(obj).join(' or ')}.`
              : `Names ${crewWords(s.named)} as ${s.named.length > 1 ? 'wasps' : 'a wasp'}.`,
            mark: ROLE_NAMES[s.claim],
            hit: guard ? 'Scout?' : 'Named',
            tone: guard ? 'hold' : 'bad',
            long: true,
          });
        } else if (stance) out.push({ ...stance, detail: lean || undefined });
        else if (lean)
          out.push({
            by: i,
            text: lean,
            mark: s.lean ? 'Backs' : 'Doubts',
            tone: s.lean ? 'good' : 'hold',
          });
      });
    }
    if (voted) {
      const left = TRIES - rejected(b);
      out.push({
        at: r.crew,
        text: `The crew was ${r.passed ? 'approved' : 'turned down'}, ${tallyOf(r)}.`,
        detail: r.passed
          ? `${list(r.crew.map(table.name))} ${r.crew.length > 1 ? 'go' : 'goes'} out to fill comb ${r.comb + 1}.`
          : left
            ? `${left === 1 ? 'Last try' : `${left} tries left`}. ${table.say(b.leader, 'lead', 'leads')} next.`
            : 'Five crews turned down.',
        hit: r.passed ? 'Goes' : 'Stays',
        tone: r.passed ? 'good' : 'hold',
        long: true,
      });
    }
    if (filled(b).length > filled(a).length) {
      const bad = spoiled(n, r);
      const t = score(b, n);
      out.push({
        at: r.crew,
        text: outcome(n, r),
        detail:
          `${t.good} full, ${t.bad} sour. ${b.phase === 'guess' ? 'The wasps drop their disguise.' : ''}`.trim(),
        hit: bad ? 'Soured' : 'Filled',
        tone: bad ? 'bad' : 'good',
        long: true,
      });
    }
    if (b.guess !== null && a.guess === null) {
      const by = b.seats.findIndex((s) => s.seen === 'stinger');
      out.push({
        by,
        at: b.guess,
        text: `${table.say(by, 'sting', 'stings')} ${obj(b.guess)}.`,
        detail: b.ending === 'caught' ? 'That was the Scout!' : 'That was not the Scout.',
        mark: 'Stings',
        hit: 'Stung',
        tone: 'bad',
        long: true,
      });
    }
    return out;
  });
  const over = !!result && !beat.busy;
  const open = cover.open;
  const role = me === null ? null : (v.seats[me].seen as Role);
  const active = myTurn && !result && !beat.busy && me !== null;
  const covered = active && v.phase === 'fill' && !open;
  const acting = active && !covered;
  useKeepFocus(acting && `${v.rounds.length}-${v.phase}`);

  const c = combNow(v);
  const sizes = crewSizes(n);
  const size = sizes[Math.min(c, 4)];
  const need = needed(n, c);
  const tries = rejected(v);
  const done = filled(v);
  const last = v.rounds[v.rounds.length - 1] as Round | undefined;
  const latest = done[done.length - 1] as Round | undefined;
  const tally = score(v, n);
  const wasps = waspsFor(n);
  const hunting = v.phase === 'guess' && !over;
  const stinger = v.seats.findIndex((s) => s.seen === 'stinger');

  const naming = acting && v.phase === 'talk' && d.claim !== null;
  const want = d.claim ? namesFor(n, v.special, d.claim) : 0;
  const choosing = acting && v.phase === 'pick';
  const limit = choosing ? size : want;

  const canPick = (i: number) => {
    if (!acting) return false;
    if (choosing) return d.many.includes(i) || d.many.length < size;
    if (naming) return i !== me && (d.many.includes(i) || d.many.length < want);
    if (v.phase === 'talk') return i !== me;
    if (v.phase === 'guess') return !seenWasp(v.seats[i]);
    return false;
  };
  const pick = (i: number) => {
    if (choosing || naming) {
      if (d.many.includes(i)) set({ many: d.many.filter((k) => k !== i) });
      else if (d.many.length < limit) set({ many: [...d.many, i] });
    } else set({ pick: d.pick === i ? null : i });
  };

  const filling = !over && v.phase === 'fill';
  const crewLine = `${table.say(v.leader, 'propose', 'proposes')} ${crewWords(v.crew)}.`;

  // The latest thing that happened.
  let news = '';
  if (over) {
    const g = v.guess;
    if (v.ending === 'caught')
      news = `${g === me ? 'You were' : `${table.name(g!)} was`} the Scout. The wasps win.`;
    else if (v.ending === 'filled')
      news = `The Stinger guessed ${obj(g!)} and missed. The bees win.`;
    else if (v.ending === 'soured') news = 'Three combs are sour. The wasps win.';
    else if (v.ending === 'stalled') news = 'Five crews were turned down. The wasps win.';
    else news = 'The game ended early.';
  } else if (hunting) news = 'Three combs are full, and the wasps drop their disguise.';
  else if (filling) news = `The crew was approved, ${tallyOf(last!)}.`;
  else if (v.phase !== 'pick')
    news =
      tries === TRIES - 1
        ? `${crewLine} If this crew fails, the wasps win.`
        : need === 2
          ? `${crewLine} This comb takes 2 sour cards.`
          : crewLine;
  else if (!last) news = `${wasps} of these ${n} players are wasps in disguise.`;
  else if (last.cards) news = outcome(n, last);
  else
    news = `${table.whose(last.leader)} crew was turned down, ${tallyOf(last)}. ${
      tries === TRIES - 1 ? 'Last try.' : `${TRIES - tries} tries left.`
    }`;

  let secret = '';
  if (role && !over) {
    const known = v.seats.flatMap((s, i) => (i !== me && s.seen ? [table.name(i)] : []));
    if (hunting) {
      if (role === 'scout') secret = 'Keep a straight face.';
    } else if (filling && v.ballot !== null)
      secret = v.ballot ? 'You played a sour card.' : 'You played honey.';
    else if (known.length)
      secret =
        role === 'guard'
          ? `The Scout is ${known.join(' or ')}.`
          : `${isWasp(role) ? 'With you' : known.length > 1 ? 'Wasps' : 'Wasp'}: ${list(known)}.`;
  }
  const goal = hunting
    ? ''
    : role === 'scout' && v.special.includes('shade')
      ? 'You can’t see the Shade. Stay hidden from the Stinger.'
      : role && GOALS[role];

  const waiting = v.seats.filter(
    (s, i) => !s.done && (v.phase !== 'fill' || v.crew.includes(i)),
  ).length;
  let hint: string;
  if (me === null) hint = 'You are watching the hive.';
  else if (covered) hint = 'Show your role to play your card.';
  else if (v.phase === 'pick')
    hint = acting
      ? d.many.length < size
        ? `You lead. Pick ${size - d.many.length} ${d.many.length ? 'more ' : ''}${size - d.many.length === 1 ? 'player' : 'players'} for your crew.`
        : 'Propose your crew.'
      : `${table.name(v.leader)} is choosing a crew of ${size}…`;
  else if (hunting)
    hint = acting
      ? 'Who is the Scout? Guess right to win.'
      : `${table.name(stinger)} is hunting for the Scout…`;
  else if (!acting)
    hint =
      v.phase === 'fill' && !v.crew.includes(me)
        ? 'The crew is filling the comb…'
        : `${v.phase === 'vote' && v.ballot !== null ? `You ${v.ballot ? 'approved' : 'rejected'}. ` : ''}Waiting for ${plural(waiting, 'player')}…`;
  else if (v.phase === 'fill')
    hint = isWasp(role!) ? 'Fill the comb or sour it, in secret.' : 'Add your honey to the comb.';
  else if (v.phase === 'vote')
    hint = v.talk ? 'Should this crew go out?' : 'Talk it over. Should this crew go out?';
  else if (naming)
    hint =
      d.many.length < want
        ? `Name ${d.claim === 'guard' ? 'the 2 who may be the Scout' : plural(want, 'wasp')}.`
        : 'Say it, or change whom you name.';
  else if (d.pick !== null) hint = `What do you think of ${table.name(d.pick)}?`;
  else if (d.lean !== null || d.stance) hint = 'Add more, or say it.';
  else hint = 'What do you think of this crew?';

  const showVotes = !over && !!last && (filling || (v.phase === 'pick' && !last.passed));
  const onCrew = !over && v.phase !== 'pick' && !hunting;

  const tile = (i: number): RosterSeat => {
    const s = v.seats[i];
    const leads = !over && !hunting && i === v.leader;
    const member = onCrew && v.crew.includes(i);
    const shown = over || (hunting && seenWasp(s));
    if (shown) {
      const seen = s.seen;
      return {
        id: seen ?? undefined,
        art: seen ? <Emblem of={seen} /> : undefined,
        tone: seen && seenWasp(s) ? 'bad' : undefined,
        role: seen ? seenName(seen) : '',
        note: over && v.guess === i ? 'Stung' : '',
        now: hunting && i === stinger,
        won: over && !!result?.winners.includes(i),
      };
    }
    const hidden = open && i !== me && !result ? s.seen : null;
    // One line each: what they said about this crew comes first.
    let note = '';
    if (s.lean !== null) note = s.lean ? 'Backs the crew' : 'Doubts the crew';
    else if (s.stance) note = stanceWords(s.stance);
    return {
      id: hidden ?? undefined,
      art: hidden ? <Emblem of={hidden} /> : undefined,
      secret: hidden ? seenName(hidden) : '',
      role: s.claim
        ? `“I'm ${ROLE_NAMES[s.claim]}. ${s.claim === 'guard' ? `Scout: ${s.named.map(obj).join(' or ')}` : `Wasps: ${s.named.map(obj).join(', ')}`}”`
        : '',
      note,
      now: v.phase === 'pick' && leads,
      done: s.done && (v.phase === 'talk' ? 'spoke' : 'chose'),
      mark: member ? (leads ? 'Lead · Crew' : 'Crew') : leads ? 'Lead' : undefined,
      team: member,
      vote: showVotes ? last!.votes[i] : null,
    };
  };

  const said: string[] = [];
  if (d.claim)
    said.push(
      `I'm the ${ROLE_NAMES[d.claim]}.${
        d.many.length
          ? d.claim === 'guard'
            ? ` The Scout is ${d.many.map(obj).join(' or ')}.`
            : ` I see ${d.many.length > 1 ? 'wasps' : 'a wasp'}: ${crewWords(d.many)}.`
          : ''
      }`,
    );
  if (d.lean !== null) said.push(d.lean ? 'I back this crew.' : 'I doubt this crew.');
  if (d.stance) said.push(`I ${d.stance.kind} ${obj(d.stance.target)}.`);

  const history: VoteRound[] = v.rounds.map((r) => {
    const bad = spoiled(n, r);
    const f = soured(r);
    const head = `Comb ${r.comb + 1}: ${table.name(r.leader)} proposed ${crewWords(r.crew)}, ${
      r.passed ? 'approved' : 'turned down'
    } ${tallyOf(r)}`;
    return {
      title: r.comb + 1,
      by: r.leader,
      team: r.crew,
      votes: r.votes,
      passed: r.passed,
      outcome: r.cards
        ? {
            tone: bad ? 'bad' : 'accent',
            text: `${bad ? 'Soured' : 'Filled'}, ${plural(f, 'sour card')}`,
            art: <Drop sour={bad || f > 0} />,
          }
        : undefined,
      label: r.cards ? `${head}. ${outcome(n, r)}` : head,
    };
  });
  const fresh = !over && v.phase === 'pick' && !!last?.cards;
  const sealed = filling ? v.crew.filter((i) => v.seats[i].done).length : 0;
  const title = over
    ? !v.ending
      ? 'Game over'
      : me === null
        ? winnerOf(v.ending) === 'bees'
          ? 'Bees win'
          : 'Wasps win'
        : result!.winners.includes(me)
          ? 'You win'
          : 'You lose'
    : hunting
      ? 'The Sting'
      : `Comb ${Math.min(c, 4) + 1} · ${tally.good} full, ${tally.bad} sour`;
  const showing = record && !(result && !over);

  return (
    <Board className="sourcomb" accent="sand" width={showing ? 1040 : 680}>
      <Council
        head={
          <RoleHeader
            title={title}
            prompt={hint}
            error={error || null}
            active={active}
            beat={beat}
            news={news}
            secret={secret}
            goal={goal}
            role={role && ROLE_NAMES[role]}
            art={role && <Emblem of={role} />}
            tone={role ? (isWasp(role) ? 'bad' : 'accent') : undefined}
            cover={cover}
          />
        }
        side={
          showing && (
            <VoteHistory
              rounds={history}
              most={8}
              title="Crews and votes"
              empty="Every crew and vote will show here."
              legend={['Led', 'On the crew']}
            />
          )
        }
      >
        <section className="sc-hive" aria-label="Combs">
          <ol className="sc-combs">
            {sizes.map((k, i) => {
              const r = done[i];
              const state = r
                ? spoiled(n, r)
                  ? 'bad'
                  : 'good'
                : i === c && !over && !hunting
                  ? 'now'
                  : 'empty';
              const two = needed(n, i) === 2;
              return (
                <li
                  key={`${i}-${state}`}
                  data-state={state}
                  className={r || state === 'now' ? 'z-appear' : undefined}
                  aria-label={`Comb ${i + 1}, crew of ${k}${two ? ', takes two sour cards' : ''}: ${
                    { good: 'full', bad: 'soured', now: 'in play', empty: 'empty' }[state]
                  }`}
                >
                  <Comb state={state} size={k} />
                  {two && <small aria-hidden="true">×2</small>}
                </li>
              );
            })}
          </ol>
          {!over && (
            <Steady className="sc-tray" height={68}>
              {!filling && !fresh && (
                <p className="sc-wait">
                  {hunting
                    ? 'The Stinger has one guess.'
                    : onCrew
                      ? `Proposed crew: ${crewWords(v.crew)}`
                      : `Comb ${c + 1} needs a crew of ${size}`}
                </p>
              )}
              {(filling || fresh) && (
                <div className="sc-cards">
                  <p>
                    {filling ? `At work: ${crewWords(v.crew)}` : `From ${crewWords(latest!.crew)}`}
                  </p>
                  <Reveal
                    id={filling ? `f${c}` : `r${c}`}
                    label={filling ? 'Cards played' : `Cards in comb ${latest!.comb + 1}`}
                    cards={
                      filling
                        ? []
                        : latest!.cards!.map((sour) => ({
                            art: <Drop sour={sour} />,
                            label: sour ? 'sour' : 'honey',
                            tone: sour ? 'bad' : 'accent',
                          }))
                    }
                    sealed={sealed}
                    waiting={filling ? v.crew.length - sealed : 0}
                  />
                </div>
              )}
            </Steady>
          )}
        </section>

        <Roster
          seat={tile}
          beat={beat}
          onPick={pick}
          canPick={canPick}
          picked={choosing || naming ? d.many : d.pick}
        />

        <Controls height={me !== null ? 154 : undefined}>
          {covered && (
            <Button primary onClick={cover.show}>
              Show my role
            </Button>
          )}
          {choosing && (
            <Button
              primary
              disabled={d.many.length < size}
              onClick={() => send(() => move('propose', d.many))}
            >
              Propose crew
            </Button>
          )}
          {acting && v.phase === 'vote' && (
            <VoteButtons onVote={(yes) => send(() => move('vote', yes))} />
          )}
          {acting && v.phase === 'fill' && (
            <Row className="sc-play">
              <Tile
                tone="accent"
                caption="Honey"
                label="Fill the comb"
                onClick={() => send(() => move('fill', false))}
              >
                <Drop sour={false} />
                Fill
              </Tile>
              {isWasp(role!) && (
                <Tile
                  tone="bad"
                  caption="Spoil it"
                  label="Sour the comb"
                  onClick={() => send(() => move('fill', true))}
                >
                  <Drop sour />
                  Sour
                </Tile>
              )}
            </Row>
          )}
          {acting && hunting && (
            <Button
              primary
              disabled={d.pick === null}
              onClick={() => send(() => move('guess', d.pick!))}
            >
              {d.pick === null ? 'Pick a player' : `Sting ${table.name(d.pick)}`}
            </Button>
          )}
          {acting && v.phase === 'talk' && (
            <Talk<Claim>
              about={d.pick}
              stance={d.stance}
              onStance={(stance) => set({ stance, pick: null })}
              claims={claimsIn(v.special).map((k) => ({ value: k, label: ROLE_NAMES[k] }))}
              claim={d.claim}
              onClaim={(claim) => set({ claim: claim === d.claim ? null : claim, many: [] })}
              said={said.join(' ')}
              ready={!d.claim || d.many.length === want}
              onSay={(some) =>
                send(() =>
                  move(
                    'speak',
                    some
                      ? {
                          lean: d.lean,
                          stance: d.stance,
                          ...(d.claim ? { claim: d.claim, named: d.many } : {}),
                        }
                      : {},
                  ),
                )
              }
              onClear={() => setD(BLANK)}
            >
              {d.pick === null && (
                <Choice
                  label="About this crew"
                  options={[
                    { value: 'back', label: 'Back crew' },
                    { value: 'doubt', label: 'Doubt crew' },
                  ]}
                  value={d.lean === null ? null : d.lean ? 'back' : 'doubt'}
                  onChange={(o) => {
                    const lean = o === 'back';
                    set({ lean: d.lean === lean ? null : lean });
                  }}
                />
              )}
            </Talk>
          )}
        </Controls>
        {!over && <Cast v={v} />}
      </Council>
    </Board>
  );
}

const tallyOf = (r: Round) => {
  const yes = r.votes.filter(Boolean).length;
  return `${yes}–${r.votes.length - yes}`;
};

/** The roles in this game, which everyone knows. */
function Cast({ v }: { v: Seen }) {
  const n = v.seats.length;
  const wasps = v.special.filter(isWasp);
  const bees = v.special.filter((r) => !isWasp(r));
  const rows: [Role, number][] = [
    ...bees.map((r): [Role, number] => [r, 1]),
    ['bee', n - waspsFor(n) - bees.length],
    ...wasps.map((r): [Role, number] => [r, 1]),
    ['wasp', waspsFor(n) - wasps.length],
  ];
  return (
    <Reference title={`Roles in play · ${waspsFor(n)} wasps`}>
      <ul className="sc-cast">
        {rows
          .filter(([, k]) => k > 0)
          .map(([r, k]) => (
            <li key={r} data-wasp={isWasp(r) || undefined}>
              <span>
                <Emblem of={r} />
              </span>
              <p>
                <b>{k > 1 ? `${k} ${ROLE_NAMES[r]}s` : ROLE_NAMES[r]}</b> {ABOUT[r]}
              </p>
            </li>
          ))}
      </ul>
    </Reference>
  );
}
