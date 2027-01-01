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
  GameRecord,
  Handoff,
  Heading,
  nameOf,
  PartyScores,
  placeOf,
  Roster,
  Row,
  Scorecard,
  SoundSwitch,
  SureButton,
  seatOrder,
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
  caught,
  change,
  current,
  deal,
  finish,
  GROUP,
  gain,
  headline,
  isStray,
  LAPS,
  leftOf,
  looked,
  MOST_ROUNDS,
  namesOf,
  outside,
  type Round,
  SETTINGS,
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
    'Everyone shares a secret word except the Stray. Give one-word clues out loud and catch the odd one out.',
  settings: SETTINGS,
  setup: ({ group, settings, random }): State => begin(group, settings, random),
  group: {
    ...GROUP,
    anytime: ['timer', 'two'],
    hold: (s) => s.phase !== 'reveal' && 'Finish this round first',
    change: (s, { group }, { settings }) => change(s, group, settings),
  },
  moves: {
    deal(s, deck: string | null, { random }) {
      deal(s, deck, random);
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
    if (s.phase === 'look') return ['looked'];
    if (s.phase === 'clues') return ['talk'];
    if (s.phase === 'vote') return ['accuse', random.int(0, s.roster.names.length - 1)];
    return s.rounds.length < 2 ? ['deal', null] : ['finish'];
  },
});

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
  const first = placeOf(s.roster, r.first);
  const speaker = (k: number) => (first + k) % n;
  const who = speaker(at);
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
          const k = (i - first + n) % n;
          const spoken = k < at % n;
          const upNext = !last && i === speaker(at + 1);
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
  const picked = nameOf(s.roster, r.pick);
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
  const n = s.rounds.length;
  const [picking, setPicking] = useDraft(false, n);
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
  const start = (deck?: string) => send(() => move('deal', deck ?? null));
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
    return frame(
      <>
        <Heading key="themes" kicker={`Round ${n + 1}`} detail="Pairs you have played stay out.">
          Pick a theme
        </Heading>
        <DeckPicker
          bank={bank}
          noun="pair"
          seen={[...outside(s.choices.level), ...s.rounds.map((x) => x.pair)]}
          onPick={start}
        />
        <Row className="z-party-actions">
          <Button onClick={() => setPicking(false)}>Back</Button>
        </Row>
      </>,
      560,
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
          {({ who }) => <Secret r={r} who={s.roster.ids[who]} />}
        </Handoff>
        <SoundSwitch />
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
            if (o.ok) cue(isStray(r, s.roster.ids[p]) ? 'got' : 'pass');
            return o;
          })
        }
      />,
    );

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
          <Button primary onClick={() => start()}>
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
        seat={(i) => {
          const id = s.roster.ids[i];
          const stray = isStray(r, id);
          const got = gain(r, id);
          return {
            id: stray ? 'stray' : 'group',
            role: stray ? 'Stray' : undefined,
            art: stray ? 'ghost' : undefined,
            note: got ? `+${got}` : undefined,
            mark: id === r.pick ? 'Accused' : undefined,
            tone: stray ? 'accent' : undefined,
            value: s.roster.scores[i],
          };
        }}
      />
      {more && (
        <Row className="z-party-actions">
          <SureButton onSure={end}>End game</SureButton>
        </Row>
      )}
    </>,
  );
}
