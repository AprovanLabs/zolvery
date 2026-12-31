import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Badge,
  BigText,
  Board,
  Button,
  Countdown,
  countOf,
  DeckPicker,
  defineGame,
  Figure,
  type FigureName,
  GameRecord,
  Handoff,
  Heading,
  PartyChoice,
  PartyOptions,
  PartyScores,
  Roster,
  type RosterChoice,
  RosterSetup,
  Row,
  Scorecard,
  SoundSwitch,
  SureButton,
  seatOrder,
  turnTaker,
  useAwake,
  useCue,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  accuse,
  bank,
  begin,
  type Choices,
  CROWD,
  caught,
  current,
  type DealArgs,
  deal,
  finish,
  gains,
  headline,
  isStray,
  LAPS,
  LIMITS,
  leftOf,
  looked,
  MOST_ROUNDS,
  namesOf,
  outside,
  type Round,
  START,
  type State,
  talk,
  verdict,
  wordFor,
  wordsOf,
} from './round';
import './style.css';

export const game = defineGame({
  name: 'Stray Word',
  description:
    'Everyone shares a secret word except the Stray. Give one-word clues out loud and catch the odd one out. For 4 to 10 players on one device.',
  setup: (): State => begin(),
  moves: {
    deal(s, arg: DealArgs, { random }) {
      deal(s, arg, random);
    },
    looked(s) {
      looked(s);
    },
    talk(s) {
      talk(s);
    },
    accuse(s, p: number) {
      accuse(s, p);
    },
    finish(s) {
      finish(s);
    },
  },
  end: verdict,
  bot(s, { random }) {
    if (s.phase === 'setup') return ['deal', { roster: LIMITS.start }];
    if (s.phase === 'look') return ['looked'];
    if (s.phase === 'clues') return ['talk'];
    if (s.phase === 'vote') return ['accuse', random.int(0, s.roster.names.length - 1)];
    return s.rounds.length < 2 ? ['deal', {}] : ['finish'];
  },
});

const LEVEL_CHOICES = [
  { value: 0, label: 'Mixed' },
  { value: 1, label: 'Easy' },
  { value: 2, label: 'Hard' },
];
const TIMER_CHOICES = [
  { value: 0, label: 'Off' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
];

/** What one player sees in private. Both sides share one shape and color. */
function Secret({ r, who }: { r: Round; who: number }) {
  const stray = isStray(r, who);
  const two = r.strays.length > 1;
  return (
    <>
      <Badge tone="accent" figure={stray ? 'ghost' : 'face'}>
        {stray ? (two ? 'You are a Stray' : 'You are the Stray') : 'You are in the group'}
      </Badge>
      <BigText text={wordFor(r, who)} most={60} />
      <p className="sw-goal">
        {stray
          ? two
            ? 'One other Stray shares this word. Blend in so neither of you gets caught.'
            : 'Everyone else has a similar word. Blend in and survive the vote.'
          : two
            ? 'Two Strays have a similar word. Catch either one to win.'
            : 'One Stray has a similar word. Catch them to win.'}
      </p>
    </>
  );
}

function Clues({ s, r, onDone }: { s: State; r: Round; onDone: () => void }) {
  const { names } = s.roster;
  const n = names.length;
  const [at, setAt] = useState(0);
  const who = turnTaker(s.roster, at, r.first);
  const lap = Math.floor(at / n);
  const last = at === n * LAPS - 1;
  const next = () => (last ? onDone() : setAt(at + 1));
  useKeys((k, e) => {
    if (k === 'ArrowRight') {
      if (!e.repeat) next();
      return true;
    }
    if (k === 'ArrowLeft' && at > 0) {
      setAt(at - 1);
      return true;
    }
  });
  return (
    <>
      <Heading
        kicker={`Round ${s.rounds.length} · ${lap ? 'Second' : 'First'} time around`}
        detail={
          lap
            ? 'Give a new one-word clue about your word.'
            : 'Say one word about your secret word. No saying the word itself.'
        }
      >
        {names[who]}, your clue
      </Heading>
      <Roster
        names={names}
        label="Speaking order"
        seat={(i) => {
          const k = (i - r.first + n) % n;
          const spoken = k < at % n;
          const upNext = !last && i === turnTaker(s.roster, at + 1, r.first);
          return {
            now: i === who,
            art: k + 1,
            note: i === who ? 'Speaking' : upNext ? 'Up next' : spoken ? 'Done ✓' : 'Waiting',
          };
        }}
      />
      <Row className="z-party-actions sw-actions">
        <Button onClick={() => setAt(at - 1)} disabled={at === 0}>
          Back
        </Button>
        <Button primary onClick={next}>
          {last ? 'Talk it over' : 'Next clue'}
        </Button>
      </Row>
      <button type="button" className="sw-quiet" onClick={onDone}>
        Skip to the vote
      </button>
    </>
  );
}

function Vote({ s, r, onPick }: { s: State; r: Round; onPick: (p: number) => void }) {
  const { names } = s.roster;
  const [pick, setPick] = useState<number | null>(null);
  const two = r.strays.length > 1;
  return (
    <>
      <Heading
        kicker={`Round ${s.rounds.length} · Vote`}
        detail={`Talk it over, then agree on ${two ? 'one suspect. Catching either Stray wins.' : 'one suspect together.'}`}
      >
        {two ? 'Who is a Stray?' : 'Who is the Stray?'}
      </Heading>
      {s.choices.timer > 0 && <Countdown seconds={s.choices.timer} auto label="Time to talk" />}
      <Roster names={names} label="Suspects" picked={pick} onPick={setPick} />
      <Row className="z-party-actions sw-actions">
        <Button primary disabled={pick === null} onClick={() => pick !== null && onPick(pick)}>
          {pick === null ? 'Pick a suspect' : `Accuse ${names[pick]}`}
        </Button>
      </Row>
    </>
  );
}

function told(s: State, r: Round) {
  const who = namesOf(s, r.strays);
  const picked = s.roster.names[r.pick];
  if (r.strays.length > 1)
    return caught(r)
      ? `You caught ${picked}. ${who} were the Strays.`
      : `${picked} was innocent. ${who} were the Strays.`;
  return caught(r) ? `You caught ${who}.` : `${picked} was innocent. ${who} was the Stray.`;
}

function Words({ r }: { r: Round }) {
  const [ours, theirs] = wordsOf(r);
  return (
    <div className="sw-words z-rise">
      <div>
        <span>Group</span>
        <b>{ours}</b>
      </div>
      <div data-stray>
        <span>{r.strays.length > 1 ? 'Strays' : 'Stray'}</span>
        <b>{theirs}</b>
      </div>
    </div>
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const cue = useCue();
  const room = useRoom();
  const [draft, setDraft] = useState<RosterChoice>(LIMITS.start!);
  const [choices, setChoices] = useState<Choices>(START);
  const [picking, setPicking] = useDraft(false);
  const n = s.rounds.length;
  const r = current(s);
  const screen = result ? 'over' : picking ? 'themes' : s.phase;
  useKeepFocus(myTurn && `${screen}${seq}`);
  useAwake(screen === 'look' || screen === 'clues' || screen === 'vote');

  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    top.current?.scrollIntoView({ block: 'nearest' });
  }, [screen]);

  const frame = (body: ReactNode, width = 520) => (
    <Board accent="clay" width={width} fill={false} className="z-party stray">
      <div ref={top} className="z-party-top" />
      {body}
    </Board>
  );
  const start = (arg: DealArgs) => send(() => move('deal', arg));
  const end = () => send(() => move('finish'));

  if (screen === 'over')
    return frame(
      <>
        <Heading key="over" kicker={`${countOf(n, 'round')} played`}>
          Final scores
        </Heading>
        <PartyScores roster={s.roster} />
        <GameRecord>
          <h3 className="z-party-sub">Rounds</h3>
          <Scorecard
            className="sw-record"
            rows={s.rounds.map((x) => ({
              label: (
                <>
                  {wordsOf(x).join(' / ')}
                  <small>
                    {x.strays.length > 1 ? 'Strays' : 'Stray'}: {namesOf(s, x.strays)}
                  </small>
                </>
              ),
              value: caught(x) ? 'Caught' : 'Escaped',
            }))}
          />
        </GameRecord>
      </>,
    );

  if (screen === 'themes') {
    const level = n ? s.choices.level : choices.level;
    return frame(
      <>
        <Heading
          key="themes"
          kicker={`Round ${n + 1}`}
          detail={n ? 'Pairs you have played stay out.' : 'Every round draws from this theme.'}
        >
          Pick a theme
        </Heading>
        <DeckPicker
          bank={bank}
          noun="pair"
          seen={[...outside(level), ...s.rounds.map((x) => x.pair)]}
          onPick={(deck) => {
            if (n) start({ deck });
            else {
              setChoices({ ...choices, deck });
              setPicking(false);
            }
          }}
        />
        <Row className="z-party-actions">
          <Button onClick={() => setPicking(false)}>Back</Button>
        </Row>
      </>,
      560,
    );
  }

  if (screen === 'setup') {
    const set = (c: Partial<Choices>) => setChoices({ ...choices, ...c });
    const crowded = draft.count >= CROWD;
    const theme = bank.deck(choices.deck)!;
    return frame(
      <div className="z-party-setup">
        <Heading
          key="setup"
          kicker="4 to 10 players, one device"
          detail="Add names in the order you are sitting."
        >
          Who's playing?
        </Heading>
        <div className="sw-sides">
          <div>
            <b>The group</b>
            <span>Share a word. Catch the Stray.</span>
          </div>
          <div data-stray>
            <b>{crowded && choices.two ? 'Two Strays' : 'The Stray'}</b>
            <span>Hold a similar word. Blend in.</span>
          </div>
        </div>
        <PartyOptions>
          <RosterSetup value={draft} onChange={setDraft} limits={LIMITS} names="open" />
          <PartyChoice
            label="Words"
            options={LEVEL_CHOICES}
            value={choices.level}
            onChange={(level) => set({ level })}
          />
          {crowded && (
            <PartyChoice
              label="Strays"
              options={[1, 2]}
              value={choices.two ? 2 : 1}
              onChange={(v) => set({ two: v === 2 })}
            />
          )}
          <span>Theme</span>
          <Button className="sw-theme" onClick={() => setPicking(true)}>
            <Figure name={(theme.figure || 'question') as FigureName} size={22} />
            {theme.name}
          </Button>
          <PartyChoice
            label="Talk timer"
            options={TIMER_CHOICES}
            value={choices.timer}
            onChange={(timer) => set({ timer })}
          />
        </PartyOptions>
        <Row className="z-party-actions">
          <Button
            primary
            disabled={!myTurn}
            onClick={() => start({ ...choices, two: crowded && choices.two, roster: draft })}
          >
            Deal words
          </Button>
        </Row>
        <SoundSwitch />
      </div>,
    );
  }

  if (screen === 'look') {
    const go = () => send(() => move('looked'));
    return frame(
      <>
        <Heading
          key="look"
          kicker={`Round ${n}`}
          detail={
            r.strays.length > 1
              ? 'Two of you are Strays this round.'
              : 'One of you is the Stray this round.'
          }
        >
          Learn your word
        </Heading>
        <Handoff
          names={s.roster.names}
          order={seatOrder(s.roster.names.length)}
          id={n}
          height={Math.max(280, Math.min(380, room.height - 260))}
          onDone={go}
          after={
            <div className="sw-wait">
              {error && (
                <Button primary onClick={go}>
                  Start clues
                </Button>
              )}
            </div>
          }
        >
          {({ who }) => <Secret r={r} who={who} />}
        </Handoff>
      </>,
    );
  }

  if (screen === 'clues')
    return frame(<Clues key={n} s={s} r={r} onDone={() => send(() => move('talk'))} />);

  if (screen === 'vote')
    return frame(
      <Vote
        key={n}
        s={s}
        r={r}
        onPick={(p) =>
          send(async () => {
            const o = await move('accuse', p);
            if (o.ok) cue(isStray(r, p) ? 'got' : 'pass');
            return o;
          })
        }
      />,
    );

  const got = gains(r, s.roster.names.length);
  const more = n < MOST_ROUNDS;
  const again = more && leftOf(s) > 0;
  return frame(
    <>
      <Heading key="reveal" kicker={`Round ${n} · ${bank.home(r.pair).name}`} detail={told(s, r)}>
        {headline(r)}
      </Heading>
      <Words r={r} />
      <Row className="z-party-actions">
        {more && (
          <Button primary={!again} onClick={() => setPicking(true)}>
            Other theme
          </Button>
        )}
        {again && (
          <Button primary onClick={() => start({})}>
            Next round
          </Button>
        )}
        {!more && (
          <Button primary onClick={end}>
            See final scores
          </Button>
        )}
      </Row>
      <Roster
        names={s.roster.names}
        label="Scores"
        marks
        seat={(i) => ({
          id: isStray(r, i) ? 'stray' : 'group',
          role: isStray(r, i) ? 'Stray' : undefined,
          art: isStray(r, i) ? 'ghost' : undefined,
          note: got[i] ? `+${got[i]}` : undefined,
          mark: i === r.pick ? 'Accused' : undefined,
          tone: isStray(r, i) ? 'accent' : undefined,
          value: s.roster.scores[i],
        })}
      />
      {more && (
        <Row className="z-party-actions">
          <SureButton onSure={end}>End game</SureButton>
        </Row>
      )}
    </>,
  );
}
