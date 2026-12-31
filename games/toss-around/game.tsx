import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  BigText,
  Board,
  Button,
  countOf,
  DeckPicker,
  defineGame,
  Figure,
  type FigureName,
  Heading,
  MIXED_DECK,
  type Outcome,
  PartyChoice,
  PartyOptions,
  PartyScores,
  type PromptBank,
  partyResult,
  promptBank,
  type RosterChoice,
  RosterSetup,
  Row,
  SoundSwitch,
  SureButton,
  seatColor,
  TurnRecap,
  useCountdown,
  useCue,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  bank,
  begin,
  deal,
  FEWEST,
  finish,
  finished,
  gotBy,
  holder,
  LIMITS,
  leftIn,
  type Mode,
  offLimits,
  other,
  record,
  SKIPS,
  type Start,
  type State,
  starter,
  swap,
  TARGETS,
  used,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Toss Around',
  description: 'Describe the word and pass the screen on before the hidden timer runs out.',
  setup: begin,
  moves: {
    deal: (s, arg: Start, { random }) => deal(s, arg, random),
    record: (s, marks: string) => record(s, marks),
    swap: (s) => swap(s),
    finish: (s) => finish(s),
  },
  end: (s) => (s.phase === 'over' ? partyResult(s.roster) : null),
  bot(s, { random }) {
    if (s.phase === 'play') return ['record', '1'.repeat(random.int(2, 9))];
    if (finished(s)) return ['finish'];
    return ['deal', { deck: MIXED_DECK, target: 3 }];
  },
});

const HOW: Record<Mode, string> = {
  classic:
    'Describe the word without saying it. When your team guesses, pass the screen to the other team.',
  sidestep: 'Describe the word without saying it or any of the four words under it.',
};
const WORDS = { got: 'Guessed', pass: 'Skipped', foul: 'Slipped' };

let sideBank: PromptBank | null = null;
/** The cards with off-limits words, for choosing a deck. */
function bankFor(mode: Mode): PromptBank {
  if (mode === 'classic') return bank;
  sideBank ??= promptBank(
    bank.decks.map((d) => ({
      id: d.id,
      name: d.name,
      hint: d.hint,
      figure: d.figure,
      prompts: d.ids.filter((p) => offLimits(p).length).map((p) => bank.text(p)),
    })),
    { mix: { figure: 'flame' } },
  );
  return sideBank;
}

/** How long the hand-over shows between teams. */
const HANDOVER = 900;

function Round({ s, onDone }: { s: State; onDone: (marks: string) => Promise<Outcome> }) {
  const room = useRoom();
  const cue = useCue();
  const clock = useCountdown(s.fuse, { ready: 3, ticks: true });
  const first = starter(s);
  const side = s.mode === 'sidestep';
  const [marks, setMarks] = useState('');
  const [passing, setPassing] = useState(false);
  const [failed, setFailed] = useState(false);
  const held = useRef({ marks: '', until: 0, sent: false });

  const skips = used(first, marks);
  const at = holder(first, marks);
  const slipped = skips[at] > SKIPS;
  const over = clock.over || slipped || marks.length >= s.stack.length;
  const live = clock.count === 0 && !over && !passing;
  const left = Math.max(0, SKIPS - skips[at]);

  const send = () => {
    held.current.sent = true;
    setFailed(false);
    onDone(held.current.marks).then(
      (o) => !o.ok && setFailed(true),
      () => setFailed(true),
    );
  };
  const sendNow = useRef(send);
  sendNow.current = send;
  useEffect(() => {
    if (!over) return;
    clock.pause();
    const t = setTimeout(() => !held.current.sent && sendNow.current(), 1800);
    return () => clearTimeout(t);
  }, [over]);
  useEffect(() => {
    if (!passing) return;
    const t = setTimeout(() => setPassing(false), HANDOVER);
    return () => clearTimeout(t);
  }, [passing]);

  const answer = (m: '1' | '0' | 'x') => {
    const h = held.current;
    const now = Date.now();
    if (!live || now < h.until || h.sent) return;
    const spent = used(first, h.marks)[holder(first, h.marks)] >= SKIPS;
    if (m === '0' && spent) return;
    if (m === 'x' && !side) return;
    h.marks += m;
    h.until = now + (m === '1' ? HANDOVER : 300);
    cue(m === '1' ? 'got' : m === 'x' ? 'foul' : 'pass');
    setMarks(h.marks);
    if (m === '1') setPassing(true);
  };
  useKeys((k, e) => {
    const m =
      k === 'ArrowRight' || k === 'ArrowDown' || k === ' '
        ? '1'
        : k === 'ArrowLeft' || k === 'ArrowUp'
          ? '0'
          : side && (k === 'x' || k === 'X')
            ? 'x'
            : null;
    if (!m) return;
    if (!e.repeat) answer(m);
    return true;
  });

  const names = s.roster.names;
  const card = s.stack[Math.min(marks.length, s.stack.length - 1)];
  const tone = over ? 'over' : clock.count > 0 ? 'count' : passing ? 'pass' : 'card';
  const tall = Math.max(300, Math.min(680, room.height - 32));
  const wide = !room.portrait && tall < 440;

  return (
    <div
      className="t-round"
      data-wide={wide || undefined}
      data-short={tall < 520 || undefined}
      style={{ height: tall, '--t-team': seatColor(at) } as CSSProperties}
    >
      <div className="t-card" data-tone={tone}>
        <div className="t-bar">
          <b>{names[at]}</b>
          <span className="t-fuse" aria-label="Hidden timer" role="img">
            <Figure name="flame" size={28} />
          </span>
        </div>
        {tone === 'card' ? (
          <>
            <BigText text={bank.text(card)} most={side ? 72 : 120} />
            {side && (
              <div className="t-off">
                <small>Don't say</small>
                <ul aria-label="Off-limits words">
                  {offLimits(card).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <BigText
            text={
              tone === 'over'
                ? slipped
                  ? 'Out of skips!'
                  : "Time's up!"
                : tone === 'count'
                  ? String(clock.count)
                  : `Pass to ${names[at]}`
            }
            most={tone === 'pass' ? 64 : 120}
          />
        )}
        <p className="t-hint" aria-live="polite">
          {failed
            ? 'The round was not saved.'
            : over
              ? `${names[other(at)]} scores`
              : tone === 'count'
                ? `${names[at]} starts`
                : tone === 'pass'
                  ? 'Nice one!'
                  : side && !left
                    ? 'No skips left. Another slip loses the round.'
                    : bank.home(card).name}
        </p>
      </div>
      <div className="t-buttons">
        {failed ? (
          <Button primary onClick={send}>
            Try again
          </Button>
        ) : (
          <>
            <Button disabled={!live || !left} onClick={() => answer('0')}>
              Skip <small>{left}</small>
            </Button>
            {side && (
              <Button disabled={!live} onClick={() => answer('x')}>
                Slip
              </Button>
            )}
            <Button primary className="t-got" disabled={!live} onClick={() => answer('1')}>
              Got it
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export default function View({ state: s, seq, result, myTurn, move }: ViewProps<typeof game>) {
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const [roster, setRoster] = useState<RosterChoice>({ kind: 'teams', count: 2 });
  const [mode, setMode] = useState<Mode>(s.mode);
  const [target, setTarget] = useState(s.target);
  const [deck, setDeck] = useState(s.deck);
  const [picking, setPicking] = useState(false);
  const [going, setGoing] = useState<number | null>(null);
  const cue = useCue();

  const n = s.rounds.length;
  const last = s.rounds[n - 1];
  const screen = result
    ? 'over'
    : going !== null && seq > going && s.phase === 'play'
      ? 'play'
      : picking
        ? 'pick'
        : last
          ? 'recap'
          : 'setup';
  useKeepFocus(myTurn && screen !== 'play' && `${screen}${seq}`);
  const shown = bankFor(mode);
  const d = bank.deck(deck)!;

  const start = (arg: Start) => {
    cue('tick');
    send(async () => {
      setGoing(seq);
      const o = await move('deal', arg);
      if (!o.ok) setGoing(null);
      return o;
    });
  };
  const frame = (body: ReactNode, width = 480) => (
    <Board accent="sand" width={width} fill={false} className="t-game">
      {body}
      {error && <p role="alert">{error}</p>}
    </Board>
  );

  if (screen === 'play')
    return frame(
      <Round
        key={seq}
        s={s}
        onDone={async (marks) => {
          const o = await move('record', marks);
          if (o.ok) setGoing(null);
          return o;
        }}
      />,
      720,
    );

  if (screen === 'over')
    return frame(
      <>
        <Heading kicker={`${countOf(n, 'round')} played`}>Final scores</Heading>
        <PartyScores roster={s.roster} />
      </>,
    );

  if (screen === 'pick')
    return frame(
      <>
        <Heading>Pick a deck</Heading>
        <DeckPicker
          bank={shown}
          fewest={FEWEST}
          noun="word"
          onPick={(id) => {
            setDeck(id);
            setPicking(false);
          }}
        />
      </>,
      760,
    );

  if (screen === 'recap') {
    const names = s.roster.names;
    const done = finished(s);
    const got = gotBy(last.who, last.marks);
    const caught = names[other(last.winner)];
    const more = leftIn(s, s.deck) >= FEWEST;
    return frame(
      <>
        <Heading
          key="recap"
          kicker={`Round ${n} · First to ${s.target}`}
          detail={
            last.swapped
              ? 'You moved this point.'
              : last.slipped
                ? `${caught} slipped with no skips left.`
                : last.open >= 0
                  ? `${caught} was stuck on “${bank.text(last.open)}”.`
                  : `${caught} was holding the screen.`
          }
        >
          {names[last.winner]} scores!
        </Heading>
        <PartyScores roster={s.roster} strip turn={last.winner} />
        <Row className="t-actions">
          {done ? (
            <Button primary onClick={() => send(() => move('finish'))}>
              See final scores
            </Button>
          ) : (
            <Button primary disabled={!myTurn} onClick={() => start({ deck: s.deck })}>
              Next round
            </Button>
          )}
        </Row>
        <p className="t-note">
          {done
            ? `${names[last.winner]} wins the game.`
            : `${names[starter(s)]} starts next${more ? '.' : ', with words from every deck.'}`}
        </p>
        <button type="button" className="t-link" onClick={() => send(() => move('swap'))}>
          Give this point to {caught}
        </button>
        {last.prompts.length > 0 && (
          <>
            <h3 className="t-sub">{countOf(got[0] + got[1], 'word')} guessed</h3>
            <TurnRecap turn={{ ...last, open: -1 }} text={bank.text} words={WORDS} />
          </>
        )}
        {!done && (
          <Row className="t-actions">
            <SureButton onSure={() => send(() => move('finish'))}>End game</SureButton>
          </Row>
        )}
      </>,
    );
  }

  return frame(
    <>
      <Heading key="setup" kicker="Two teams, one screen">
        Get ready
      </Heading>
      <div className="t-how">
        <Figure name={(d.figure || 'flame') as FigureName} size={52} />
        <p>{HOW[mode]}</p>
        <small>
          {mode === 'sidestep'
            ? `Each team gets ${SKIPS} skips a round. A slip uses one.`
            : 'The team holding it when time runs out loses the round.'}
        </small>
      </div>
      <PartyOptions>
        <PartyChoice
          label="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'classic', label: 'Classic' },
            { value: 'sidestep', label: 'Sidestep' },
          ]}
        />
        <PartyChoice label="First to" value={target} onChange={setTarget} options={TARGETS} />
      </PartyOptions>
      <button type="button" className="t-deck" onClick={() => setPicking(true)}>
        <span>Deck</span>
        <b>{d.name}</b>
        <span>Change</span>
      </button>
      <RosterSetup value={roster} onChange={setRoster} limits={LIMITS} />
      <Row className="t-actions">
        <Button primary disabled={!myTurn} onClick={() => start({ deck, roster, mode, target })}>
          Start round
        </Button>
      </Row>
      <SoundSwitch />
    </>,
  );
}
