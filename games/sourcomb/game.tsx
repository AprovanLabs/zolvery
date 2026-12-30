import {
  Badge,
  Board,
  Button,
  Choice,
  Controls,
  Council,
  defineGame,
  discussionSetting,
  Meter,
  Panel,
  Reveal,
  RoleHeader,
  Roster,
  type RosterSeat,
  type RosterTag,
  Row,
  SIDE_WINS,
  type Stance,
  suspectCount,
  Talk,
  Tile,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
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
  type Phase,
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
    guard: { type: 'toggle', label: 'Guard and Mimic', default: false },
    shade: { type: 'toggle', label: 'Shade, a wasp the Scout can’t see', default: false },
    stray: { type: 'toggle', label: 'Stray, a wasp on its own', default: false },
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
  scout: 'You see the wasps. Steer the hive, but stay hidden from the Stinger.',
  guard: 'One of the two you see is the Scout. Shield them.',
  wasp: 'Sour three combs without giving yourself away.',
  stinger: 'Sour three combs. If the bees fill three, you get one guess at the Scout.',
  mimic: 'Sour three combs. The Guard may take you for the Scout.',
  shade: 'Sour three combs. The Scout can’t see you.',
  stray: 'Sour three combs. You and the other wasps don’t know each other.',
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
const STEPS: Record<Phase, string> = {
  pick: 'Choose crew',
  talk: 'Discussion',
  vote: 'Vote',
  fill: 'Crew at work',
  guess: 'Last chance',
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
  const [d, setD] = useDraft(BLANK, `${v.rounds.length}-${v.phase}`);
  const set = (next: Partial<Draft>) => setD({ ...d, ...next });
  const [error, setError] = useDraft('', `${v.rounds.length}-${v.phase}`);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeys((key) => {
    if (key === 'Escape') set({ pick: null, many: [] });
  });

  const n = v.seats.length;
  const over = !!result;
  const open = cover.open;
  const role = me === null ? null : (v.seats[me].seen as Role);
  const active = myTurn && !over && me !== null;
  const covered = active && v.phase === 'fill' && !open;
  const acting = active && !covered;
  useKeepFocus(acting && `${v.rounds.length}-${v.phase}`);

  const obj = (i: number) => (i === me ? 'you' : table.name(i));
  const crewWords = (crew: number[]) => list(crew.map(obj));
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

  // What just happened.
  let news: string;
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
  else if (!last) news = `${wasps} of these ${n} players are wasps in disguise.`;
  else if (v.phase === 'fill') news = `The crew was approved, ${tallyOf(last)}.`;
  else if (last.cards) news = outcome(n, last);
  else news = `${table.whose(last.leader)} crew was turned down, ${tallyOf(last)}.`;

  let secret = '';
  if (role && !over) {
    const known = v.seats.flatMap((s, i) => (i !== me && s.seen ? [table.name(i)] : []));
    if (hunting) {
      if (role === 'scout') secret = 'Keep a straight face.';
    } else if (v.phase === 'fill' && v.ballot !== null)
      secret = v.ballot ? 'You played a sour card.' : 'You played honey.';
    else if (known.length)
      secret =
        role === 'guard'
          ? `The Scout is ${known.join(' or ')}.`
          : `${isWasp(role) ? 'With you' : known.length > 1 ? 'Wasps' : 'Wasp'}: ${list(known)}.`;
  }
  const goal =
    role === 'scout' && v.special.includes('shade')
      ? 'You see every wasp but the Shade. Stay hidden from the Stinger.'
      : role && GOALS[role];

  const waiting = v.seats.filter(
    (s, i) => !s.done && (v.phase !== 'fill' || v.crew.includes(i)),
  ).length;
  let hint: string;
  if (over) hint = v.ending ? 'Every role is revealed.' : '';
  else if (me === null) hint = 'You are watching the hive.';
  else if (covered) hint = 'Show your role to play your card.';
  else if (v.phase === 'pick')
    hint = acting
      ? d.many.length < size
        ? `You lead. Pick a crew of ${size}, yourself included if you like.`
        : 'Your crew is ready.'
      : `${table.name(v.leader)} is choosing a crew of ${size}…`;
  else if (hunting)
    hint = acting
      ? 'Who is the Scout? Guess right and the wasps win.'
      : `${table.name(stinger)} is hunting for the Scout…`;
  else if (!acting)
    hint =
      v.phase === 'fill' && !v.crew.includes(me)
        ? 'The crew is at work…'
        : `${v.phase === 'vote' && v.ballot !== null ? `You ${v.ballot ? 'approved' : 'rejected'}. ` : ''}Waiting for ${plural(waiting, 'player')}…`;
  else if (v.phase === 'fill')
    hint = isWasp(role!) ? 'Play one card in secret.' : 'Bees always bring honey.';
  else if (v.phase === 'vote')
    hint =
      tries === TRIES - 1
        ? 'Last try. If this crew fails, the wasps win.'
        : v.talk
          ? 'Send this crew out?'
          : 'Talk it over, then vote.';
  else if (naming)
    hint =
      d.many.length < want
        ? `Name ${d.claim === 'guard' ? 'the 2 who may be the Scout' : plural(want, 'wasp')}.`
        : 'Say it, or change whom you name.';
  else if (d.pick !== null) hint = `What do you think of ${table.name(d.pick)}?`;
  else hint = 'Weigh in on the crew, or pick a player to talk about.';

  const stances = v.seats.map((s) => s.stance);
  const showVotes = !over && !!last && (v.phase === 'fill' || (v.phase === 'pick' && !last.passed));
  const onCrew = !over && v.phase !== 'pick' && !hunting;

  const tile = (i: number): RosterSeat => {
    const s = v.seats[i];
    const seen = open || hunting ? s.seen : null;
    const foe = !!seen && seenWasp(s);
    const tags: RosterTag[] = [];
    if (!over) {
      if (seen && s.claim) tags.push({ text: `Says ${ROLE_NAMES[s.claim]}` });
      v.seats.forEach((o, by) => {
        if (o.claim && o.named.includes(i))
          tags.push({
            text: `${o.claim === 'guard' ? 'Scout?' : 'Wasp'} · ${table.name(by)}`,
            tone: o.claim === 'guard' ? undefined : 'bad',
          });
      });
      if (s.lean !== null && s.stance)
        tags.push({ text: s.lean ? 'Backs crew' : 'Doubts crew', tone: s.lean ? 'good' : 'bad' });
      if (acting && v.phase === 'talk' && d.stance?.target === i)
        tags.push({
          text: d.stance.kind === 'suspect' ? 'You suspect' : 'You trust',
          tone: 'draft',
        });
    }
    let note = '';
    if (over) note = v.guess === i ? 'Stung' : '';
    else if (s.stance) note = stanceWords(s.stance);
    else if (s.lean !== null) note = s.lean ? 'Backs crew' : 'Doubts crew';
    else if (v.phase === 'pick' && i === v.leader) note = 'Choosing…';
    const leads = !over && !hunting && i === v.leader;
    const member = onCrew && v.crew.includes(i);
    return {
      id: seen ?? undefined,
      art: seen ? <Emblem of={seen} /> : undefined,
      color: seen ? 'light' : undefined,
      tone: foe && (over || hunting) ? 'bad' : undefined,
      role: seen ? seenName(seen) : s.claim && !over ? `Says ${ROLE_NAMES[s.claim]}` : '',
      note,
      now: !over && ((v.phase === 'pick' && leads) || (hunting && i === stinger)),
      done: !over && s.done && (v.phase === 'talk' ? 'spoke' : 'chose'),
      heat: over ? 0 : suspectCount(stances, i),
      mark: leads ? 'Lead' : member ? 'Crew' : undefined,
      team: member,
      vote: showVotes ? last!.votes[i] : null,
      won: !!result?.winners.includes(i),
      tags,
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
  if (!over && (v.phase === 'talk' || v.phase === 'vote'))
    history.push({
      title: c + 1,
      by: v.leader,
      team: v.crew,
      label: `Comb ${c + 1}: ${table.name(v.leader)} proposes ${crewWords(v.crew)}`,
    });

  const filling = !over && v.phase === 'fill';
  const sealed = filling ? v.crew.filter((i) => v.seats[i].done).length : 0;
  const title = over
    ? !v.ending
      ? 'Game over'
      : me === null
        ? winnerOf(v.ending) === 'bees'
          ? 'Bees win'
          : 'Wasps win'
        : result.winners.includes(me)
          ? 'You win'
          : 'You lose'
    : hunting
      ? 'The Sting'
      : `Comb ${c + 1}`;

  return (
    <Board className="sourcomb" accent="sand" width={1040}>
      <Council
        side={
          <>
            <VoteHistory
              rounds={history}
              most={6}
              title="Crews and votes"
              empty="Every crew and vote will show here."
              legend={['Led', 'On the crew']}
            />
            <Cast v={v} />
          </>
        }
      >
        <RoleHeader
          title={title}
          step={over ? '' : STEPS[v.phase]}
          news={news}
          secret={secret}
          goal={hunting ? '' : goal}
          role={role && ROLE_NAMES[role]}
          art={role && <Emblem of={role} />}
          tone={role ? (isWasp(role) ? 'bad' : 'accent') : undefined}
          cover={cover}
        />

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
          <div className="sc-tally">
            <span>
              <b>{tally.good}</b> full · <b>{tally.bad}</b> sour
            </span>
            {!over && !hunting && !filling && (
              <Meter label="Turned down" value={tries} max={TRIES} tone="bad" />
            )}
            {!over && !hunting && need === 2 && <Badge tone="bad">Takes 2 sour cards</Badge>}
          </div>
          {(filling || latest) && (
            <div className="sc-cards">
              <p>
                {filling
                  ? `At work: ${crewWords(v.crew)}`
                  : `Comb ${latest!.comb + 1}: ${crewWords(latest!.crew)}`}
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
        </section>

        <Roster
          seat={tile}
          onPick={pick}
          canPick={canPick}
          picked={choosing || naming ? d.many : d.pick}
        />

        <Controls status={hint} error={error || null}>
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
              {d.many.length < size ? `Picked ${d.many.length} of ${size}` : 'Propose crew'}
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
    <Panel title="In the hive" aside={<Badge tone="bad">{waspsFor(n)} wasps</Badge>}>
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
    </Panel>
  );
}
