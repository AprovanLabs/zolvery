import {
  BigText,
  Board,
  Button,
  Controls,
  Covered,
  countOf,
  defineGame,
  type EntryCard,
  EntryField,
  EntryList,
  groupEntries,
  Heading,
  HideButton,
  Scorecard,
  Stat,
  Stats,
  Steady,
  SureButton,
  seatOrder,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  CLUE,
  type Clue,
  clueProblem,
  end,
  GUESS,
  guess,
  REWRITES,
  type RoundSeen,
  scoreOf,
  setup,
  turn,
  view,
  write,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Twins Out',
  description: 'Write one-word clues together. Matching clues cancel out.',
  seats: [3, 8],
  serverHosted: true,
  setup: ({ seats, random }) => setup(seats, random),
  turn,
  moves: {
    clue: (s, word: string, { seat, random }) => write(s, seat, word, random),
    guess: (s, word: string | null, { seat }) => guess(s, seat, word),
  },
  view,
  end,
  bot: (v, { strength, random }) => choose(v, strength, random),
});

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Standing clues one by one, then twins gathered on one crossed-out card. */
function cardsOf(clues: readonly Clue[]): EntryCard[] {
  const up: EntryCard[] = clues.filter((c) => !c.out).map((c) => ({ text: c.word, seat: c.seat }));
  const out = groupEntries(clues.filter((c) => c.out).map((c) => ({ seat: c.seat, vote: c.word })));
  return [...up, ...out.map((g) => ({ text: g.entry, seats: g.seats, struck: true }))];
}

export default function View({ state: v, me, myTurn, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const recap = useRecap(v.rounds.length);
  const send = useSend();
  const done = v.rounds.length;
  const past = recap.at === null || result ? null : v.rounds[recap.at];
  const score = scoreOf(past ? v.rounds.slice(0, recap.at! + 1) : v.rounds);
  const key = `${done}:${v.phase}`;
  const [error, setError] = useDraft<string | null>(null, key);
  const cover = useCover(true, done);
  useKeepFocus(past ? `recap${recap.at}` : false);
  useKeys(
    past
      ? (k) => {
          if (k !== 'Enter') return;
          recap.next();
          return true;
        }
      : undefined,
  );

  const told = (r: RoundSeen) => {
    if (r.got) return `${table.name(r.guesser)} got it. One point for the team.`;
    if (r.guess) return `${table.say(r.guesser, 'guessed', 'guessed')} “${r.guess}”.`;
    if (me !== null && r.clues.every((c) => c.out)) return 'Every clue had a twin.';
    if (me === null) return 'No point this round.';
    return `${table.say(r.guesser, 'passed', 'passed')}.`;
  };

  const writers = v.seats - 1;
  const compact = writers > 4;
  const rows = Math.ceil(writers / 2);
  const room = compact ? rows * 58 - 8 : rows * 74 - 10;

  if (result) {
    const last = recap.at === null ? null : v.rounds[done - 1];
    const won = result.winners.length === v.seats && result.forfeit === undefined;
    return (
      <Board width={560} accent="sea" className="twins">
        <Heading
          detail={
            result.forfeit !== undefined ? 'The game ended early.' : `The team needed ${v.goal}.`
          }
        >
          {result.forfeit !== undefined ? 'Game over' : won ? 'You won together' : 'Not this time'}
        </Heading>
        {last && (
          <div className="g-word" data-got={last.got ? 'yes' : 'no'}>
            <small>{told(last)}</small>
            <BigText text={cap(last.word)} most={48} />
          </div>
        )}
        {last && last.clues.length > 0 && (
          <EntryList
            id="last"
            label="Last clues"
            columns={2}
            compact={compact}
            entries={cardsOf(last.clues)}
          />
        )}
        <Scorecard
          rows={[
            ...v.rounds.map((r) => ({ label: cap(r.word), value: r.got ? '✓' : '–' })),
            {
              label: 'Total',
              value: `${score} / ${v.total}`,
              total: true,
              tone: won ? 'good' : undefined,
            },
          ]}
        />
      </Board>
    );
  }

  const at = past ? recap.at! : done;
  const guessing = me === v.guesser;
  const writing = v.phase === 'write' || v.phase === 'rewrite';
  const solving = !past && guessing && v.phase === 'guess';
  const secret = !past && me !== null && !guessing;
  const waiting = v.writers.filter((s) => !v.ready[s]).length;
  const left = `Waiting for ${countOf(waiting, 'clue')}`;

  let title: string;
  let detail: string;
  let label: string;
  let word: string;
  let cards: EntryCard[];
  let id: string;
  let status = '';
  let controls = null;

  const slots = (seats: number[]): EntryCard[] =>
    seats.map((s) => ({
      seat: s,
      text: s === me && v.mine ? v.mine : undefined,
      sealed: v.ready[s],
    }));

  if (past) {
    title = past.got ? 'Correct!' : 'Missed';
    detail = told(past);
    label = 'The word was';
    word = cap(past.word);
    cards = cardsOf(past.clues);
    id = `${at}:open`;
    status =
      score >= v.goal
        ? 'Goal reached. Keep going for a better score.'
        : `${countOf(v.goal - score)} to go`;
    controls = (
      <Button primary onClick={recap.next}>
        Next round
      </Button>
    );
  } else if (me === null) {
    title = writing ? 'Writing clues' : 'Guessing';
    detail = `${table.name(v.guesser)} is guessing. Clues stay with the players.`;
    label = 'Secret word';
    word = '?';
    cards = writing ? slots(v.writers) : [];
    id = key;
    status = writing ? left : 'One guess to come';
  } else if (guessing) {
    label = 'Your turn to guess';
    word = '?';
    if (writing) {
      title = v.phase === 'write' ? 'Your clues are coming' : 'Twins! Hold on';
      detail =
        v.phase === 'write'
          ? 'Everyone else is writing one word to help you.'
          : 'Some clues matched, so the team used a rewrite.';
      cards = slots(v.writers);
      id = `${key}:wait`;
      status = left;
    } else {
      title = 'What is the word?';
      detail = v.out
        ? `${countOf(v.out, 'matching clue')} went out. You get one guess.`
        : 'Every clue made it through. You get one guess.';
      label = 'Your clues';
      cards = v.shown.map((text) => ({ text }));
      id = `${at}:open`;
      status = 'Type your one guess';
      controls = (
        <>
          <EntryField
            id={key}
            label="Your guess"
            button="Guess"
            limits={GUESS}
            onError={setError}
            onSend={(t) => move('guess', t)}
          />
          <SureButton sure="Sure?" onSure={() => send(() => move('guess', null))}>
            Pass
          </SureButton>
        </>
      );
    }
  } else {
    label = 'Secret word';
    word = cap(v.word!);
    const who = table.name(v.guesser);
    if (v.phase === 'write') {
      title = myTurn ? `Write a clue for ${who}` : 'Clue sent';
      detail = 'One word. If someone else writes the same, both are out.';
      cards = slots(seatOrder(v.seats).filter((s) => s !== v.guesser));
      id = `${key}:wait`;
      status = myTurn ? 'Avoid the most obvious word' : left;
    } else if (v.phase === 'rewrite') {
      title = myTurn ? 'Twins! Try again' : 'Twins!';
      detail = myTurn
        ? 'Your clue matched. The team used a rewrite.'
        : 'The team used a rewrite for the matching clues.';
      cards = [...slots(v.writers), ...cardsOf(v.clues)];
      id = `${key}:wait`;
      status = myTurn ? 'Choose a word nobody has written' : left;
    } else {
      title = `${who} is guessing`;
      detail = v.out
        ? `${countOf(v.out, 'matching clue')} went out.`
        : 'Every clue made it through.';
      cards = cardsOf(v.clues);
      id = `${at}:open`;
      status = 'One guess to come';
    }
    if (writing && myTurn)
      controls = (
        <EntryField
          id={key}
          cover={cover}
          label="Your clue"
          limits={CLUE}
          check={(t) => clueProblem(t, v.answers, v.clues)}
          onError={setError}
          onSend={(t) => move('clue', t)}
        />
      );
  }

  return (
    <Board width={560} accent="sea" className="twins">
      <Stats>
        <Stat label="Round" value={`${at + 1}/${v.total}`} />
        <Stat
          label="Score"
          value={`${score}/${v.goal}`}
          tone={score >= v.goal ? 'good' : undefined}
        />
        <Stat
          label="Rewrites"
          value={
            past ? REWRITES - v.rounds.slice(0, at + 1).filter((r) => r.rewrote).length : v.rewrites
          }
        />
      </Stats>
      <Heading detail={detail}>{title}</Heading>
      <Steady className="g-stage" height={`calc(var(--g-word) + var(--g-gap) + ${room}px)`}>
        {solving ? (
          <div className="g-word g-solve">
            <small>{label}</small>
            <EntryList id={id} label="Clues" columns={2} compact={compact} entries={cards} />
          </div>
        ) : (
          <div className="g-secret" data-secret={secret || undefined}>
            <Covered cover={secret && cover} className="g-held">
              <div className="g-word" data-got={past ? (past.got ? 'yes' : 'no') : undefined}>
                <small>{label}</small>
                <BigText text={word} most={56} />
              </div>
              <EntryList
                id={id}
                label="Clues"
                columns={2}
                compact={compact}
                entries={cards}
                empty={past ? 'Clues stay with the players' : 'The clues are in'}
              />
            </Covered>
            {secret && <HideButton cover={cover} shortcut={!controls} />}
          </div>
        )}
      </Steady>
      <Controls className="g-controls" status={status} error={past ? null : error} height={96}>
        {controls}
      </Controls>
    </Board>
  );
}
