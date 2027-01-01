import { type CSSProperties, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  countOf,
  defineGame,
  Figure,
  Grid,
  Handoff,
  Heading,
  PartyChoice,
  PartyOptions,
  PartyScores,
  partyResult,
  RosterSetup,
  Row,
  rosterLimits,
  Stat,
  Stats,
  turnTaker,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  BONUS,
  bank,
  begin,
  blank,
  bonusFor,
  FEWEST,
  guess,
  link,
  MOST,
  next,
  PACE,
  PACES,
  ROSTER,
  SIZE,
  type Start,
  type State,
  scoreOf,
  turnsFor,
  verdict,
} from './links';
import './style.css';

const CELLS = Array.from({ length: SIZE }, (_, i) => i);
const NONE: number[] = [];
const START = rosterLimits(ROSTER).start;

export const game = defineGame({
  name: 'Link a Few',
  description:
    'Secretly pick a few words and link them with one spoken clue. Everyone else tries to find them.',
  coop: true,
  setup: (): State => blank(),
  moves: {
    begin(s, arg: Start, { random }) {
      begin(s, arg, random);
    },
    link(s, cells: number[]) {
      link(s, cells);
    },
    guess(s, cells: number[]) {
      guess(s, cells);
    },
    next(s, _, { random }) {
      next(s, random);
    },
  },
  end: (s) =>
    s.phase === 'over' ? partyResult(s.roster!, { goal: s.target, label: verdict(s) }) : null,
  bot(s, { random }) {
    if (s.phase === 'setup') return ['begin', { roster: START, pace: PACE }];
    if (s.phase === 'pick') return ['link', random.shuffle(CELLS).slice(0, random.int(2, 4))];
    if (s.phase === 'guess') {
      const others = random.shuffle(CELLS.filter((c) => !s.picks.includes(c)));
      return ['guess', s.picks.map((c, i) => (random.next() < 0.8 ? c : others[i]))];
    }
    return s.phase === 'reveal' ? ['next'] : null;
  },
});

const MARKS = {
  found: { sign: '✓ ', text: 'Found', tone: 'good' },
  wrong: { sign: '✕ ', text: 'Wrong', tone: 'bad' },
  missed: { sign: '', text: 'Missed', tone: 'soft' },
} as const;

const GAP = 6;
/** Height of everything in the frame besides the board. */
const FRAME = 136;
/** Height of everything around the frame. */
const AROUND = 140;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const css = (o: Record<string, string | number>) => o as CSSProperties;

/** Roughly how wide a word is, in ems. */
function breadth(word: string) {
  let w = 0;
  for (const c of word)
    w += /[mwMW]/.test(c) ? 0.95 : /[iljtfI]/.test(c) ? 0.34 : /[A-Z]/.test(c) ? 0.72 : 0.6;
  return Math.max(4.6, w);
}

export default function View({ state: s, move, myTurn, seq }: ViewProps<typeof game>) {
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const room = useRoom();
  const [draft, setDraft] = useState(START);
  const [pace, setPace] = useState(PACE);
  const [chosen, setChosen] = useDraft(NONE);
  useKeepFocus(myTurn && seq);

  const shown = s.phase === 'reveal';
  const n = s.picks.length;
  const most = s.phase === 'pick' ? MOST : n;
  const k = chosen.length;
  const ready = myTurn && (s.phase === 'pick' ? k >= FEWEST : s.phase === 'guess' && k === n);

  const toggle = (i: number) => {
    if (chosen.includes(i)) setChosen(chosen.filter((c) => c !== i));
    else if (k < most) setChosen([...chosen, i]);
  };
  const go = () => {
    if (!myTurn) return;
    if (shown) send(() => move('next'));
    else if (ready) send(() => move(s.phase === 'pick' ? 'link' : 'guess', chosen));
  };
  useKeys((key) => {
    if (key === 'Enter' && (ready || shown)) {
      go();
      return true;
    }
    if (key === 'Escape' && k) {
      setChosen(NONE);
      return true;
    }
  });

  const problem = error && (
    <p className="z-party-error" role="alert">
      {error}
    </p>
  );

  const r = s.roster;
  if (!r) {
    const turns = turnsFor(draft.count);
    return (
      <Board accent="sky" width={480} fill={false} className="z-party">
        <div className="z-party-setup">
          <Heading kicker={`${turns} turns together`}>Who is playing?</Heading>
          <div className="z-party-how">
            <Figure name="bulb" size={48} />
            <p>Secretly pick a few words and link them with one spoken clue.</p>
            <Stats>
              {[2, 3, 4].map((c) => (
                <Stat key={c} label={`All ${c} found`} value={`${c + BONUS[c]} pts`} />
              ))}
            </Stats>
          </div>
          <PartyOptions>
            <RosterSetup value={draft} onChange={setDraft} limits={ROSTER} />
            <PartyChoice
              label="Target score"
              value={pace}
              onChange={setPace}
              options={PACES.map((p) => ({ value: p, label: p * turns }))}
            />
          </PartyOptions>
          <Row className="z-party-actions">
            <Button
              primary
              disabled={!myTurn}
              onClick={() => send(() => move('begin', { roster: draft, pace }))}
            >
              Start game
            </Button>
          </Row>
          {problem}
        </div>
      </Board>
    );
  }

  const score = r.scores[0];
  if (s.phase === 'over') {
    return (
      <Board accent="sky" width={480} fill={false} className="z-party">
        <Heading key="over" kicker={`${countOf(s.turns, 'turn')} played`}>
          {score >= s.target ? 'You did it!' : 'Good try'}
        </Heading>
        <PartyScores
          roster={r}
          goal={s.target}
          rows={s.played.map((t, i) => ({
            label: (
              <span className="l-past">
                <small>{r.names[turnTaker(r, i)]}</small>
                {t.words.map((w) => bank.text(w)).join(', ')}
              </span>
            ),
            value: scoreOf(t),
          }))}
        />
      </Board>
    );
  }

  const turn = shown ? s.played.length - 1 : s.played.length;
  const giver = turnTaker(r, turn);
  const who = r.names[giver];
  const last = s.played[s.played.length - 1];

  const cell = (i: number): Cell => {
    const word = bank.text(s.board[i]);
    const picked = s.picks.includes(i);
    const guessed = s.guesses.includes(i);
    const mark = !shown
      ? null
      : picked
        ? MARKS[guessed ? 'found' : 'missed']
        : guessed
          ? MARKS.wrong
          : null;
    const content = (
      <span className="l-face" style={css({ '--l-em': breadth(word) })}>
        <b>{word}</b>
        {mark && (
          <small className="z-appear">
            {mark.sign}
            {mark.text}
          </small>
        )}
      </span>
    );
    if (shown)
      return {
        content,
        label: mark ? `${word}, ${mark.text.toLowerCase()}` : word,
        tone: mark?.tone,
        className: mark === MARKS.missed ? 'l-missed' : undefined,
        dim: !mark,
        disabled: true,
      };
    const on = chosen.includes(i);
    return {
      content,
      label: word,
      selected: on,
      tone: on ? 'accent' : undefined,
      disabled: !myTurn || (!on && k >= most),
    };
  };

  const wide = !room.portrait;
  const columns = wide ? 4 : 3;
  const rows = SIZE / columns;
  const tall = Math.round(clamp((room.height - FRAME - AROUND) / rows - GAP - 3, 50, 112));
  const across = wide ? Math.round(clamp(tall * 1.7, 130, 190)) : 160;
  const stage = rows * (tall + GAP + 3) - GAP + FRAME;
  const board = (
    <Grid
      className="l-words"
      label="Words"
      columns={columns}
      rows={rows}
      look="raised"
      gap={GAP}
      maxCell={across}
      motion={false}
      style={css({ '--l-tall': `${tall}px` })}
      cell={cell}
      onCell={toggle}
    />
  );

  let title = 'Pick 2 to 4 words';
  let detail =
    k < FEWEST
      ? 'Choose words one clue can link.'
      : `Worth ${countOf(k + BONUS[k])} if all ${k} are found.`;
  let action = 'Hide my picks';
  if (s.phase === 'pick' && k >= FEWEST) action = `Hide my ${k} picks`;
  if (s.phase === 'guess') {
    title = `Find ${n} words`;
    detail = 'Listen for the one-word clue.';
    action = k < n ? `Choose ${n - k} more` : 'Lock in';
  }
  if (shown) {
    const bonus = bonusFor(last);
    title = bonus
      ? `All ${n} found! +${scoreOf(last)}`
      : `${last.found} of ${n} found · +${last.found}`;
    detail = bonus
      ? `${countOf(last.found)} and a bonus of ${bonus}.`
      : score >= s.target
        ? 'You have reached the target.'
        : `${countOf(s.target - score)} to go.`;
    action =
      s.played.length >= s.turns ? 'See final score' : `Next: ${r.names[turnTaker(r, turn + 1)]}`;
  }
  const inside = (
    <>
      <Heading detail={detail}>{title}</Heading>
      {board}
    </>
  );
  return (
    <Board
      accent="sky"
      width={wide ? columns * across + 3 * GAP + 60 : 560}
      fill={false}
      className="z-party links"
    >
      <div className="l-top">
        <span>
          Turn {turn + 1} of {s.turns}
        </span>
        <PartyScores roster={r} goal={s.target} strip />
      </div>
      <Handoff
        names={r.names}
        who={giver}
        id={turn}
        detail="Only the clue-giver looks. Make sure nobody else can see the screen."
        ready={ready}
        done={action}
        height={stage}
        onDone={go}
        after={
          error && (
            <Button primary onClick={go}>
              Try again
            </Button>
          )
        }
        shared={
          s.phase !== 'pick' && {
            label: `Clue from ${who}`,
            content: inside,
            actions: (
              <Button
                primary
                disabled={!myTurn || (!ready && !shown)}
                onClick={(e) => {
                  // The second press of a double click must not skip the result.
                  if (!(shown && e.detail > 1)) go();
                }}
              >
                {action}
              </Button>
            ),
          }
        }
      >
        {inside}
      </Handoff>
      {problem}
    </Board>
  );
}
