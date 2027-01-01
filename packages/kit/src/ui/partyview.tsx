// The whole view of a game made by `partyGame`.
import { type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Outcome } from '../api';
import {
  countMarks,
  countOf,
  MIXED_DECK,
  type PartyChoices,
  type PartyGame,
  type PartyState,
  type PartyTurn,
  partyRoster,
  type RosterChoice,
  seenPrompts,
  type TurnPlan,
  turnTaker,
} from '../play/party';
import { useMatch } from '../view/context';
import { useRoom } from '../view/room';
import { useTilt } from '../view/tilt';
import { Button, cx } from './base';
import { SoundSwitch, wakeCues } from './cues';
import { Figure, type FigureName } from './figure';
import { Board, Choice } from './frame';
import { useKeepFocus } from './keys';
import {
  BigText,
  DeckPicker,
  Handoff,
  PartyChoice,
  PartyOptions,
  PartyScores,
  RosterSetup,
  SureButton,
  TimedTurn,
  type TurnFace,
  TurnRecap,
  type TurnWords,
} from './party';
import { type Accent, Heading, Row, Tile } from './pieces';
import { useSend } from './table';

type Words<X extends object> = ReactNode | ((choices: PartyChoices, s: PartyState<X>) => ReactNode);
const say = <X extends object>(w: Words<X> | undefined, c: PartyChoices, s: PartyState<X>) =>
  typeof w === 'function' ? w(c, s) : w;

const LEVELS = ['Easy', 'Medium', 'Hard'];

/**
 * Every screen of a `partyGame`: decks, setup, the private look, the timed
 * turn, the recap, and final scores. Pass the view's `move`.
 */
export function PartyView<X extends object>({
  party,
  move,
  accent = 'sky',
  intro,
  how,
  getReady,
  noun = 'prompt',
  words,
  levels = LEVELS,
  peek,
  ready,
  tilt,
  face,
  recap,
  finale,
  className,
}: {
  party: PartyGame<X>;
  move: (name: any, ...args: any[]) => Promise<Outcome>;
  accent?: Accent;
  /** One sentence above the decks. */
  intro?: string;
  /** How to play a turn, shown before it starts. */
  how?: Words<X>;
  /** Shown during the get-ready count. */
  getReady?: Words<X>;
  noun?: string;
  words?: TurnWords;
  /** Names of the levels, from level 1. */
  levels?: readonly string[];
  /** Shows the first prompt privately before the clock starts. */
  peek?: boolean | ((choices: PartyChoices) => boolean);
  /** Seconds of get-ready count. */
  ready?: number;
  /** Offers tilt controls. */
  tilt?: boolean;
  /** Draws the live prompt in place of large text. */
  face?: (face: TurnFace, s: PartyState<X>) => ReactNode;
  /** More to show in a turn's recap. */
  recap?: (turn: PartyTurn, s: PartyState<X>) => ReactNode;
  /** More to show with the final scores. */
  finale?: (s: PartyState<X>) => ReactNode;
  className?: string;
}): JSX.Element {
  const match = useMatch();
  const s = match.state as PartyState<X>;
  const { seq, result } = match;
  const myTurn = match.me !== null && match.turn.includes(match.me) && !result;
  const { bank } = party;
  const [error, setError] = useState('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  const room = useRoom();
  const low = room.landscape || (!room.portrait && room.height < 480);
  const [picked, setPicked] = useState<string | null>(null);
  const [choices, setChoices] = useState<PartyChoices>(s.choices);
  const [draft, setDraft] = useState<RosterChoice>(party.roster.start);
  // The move after which this view's turn begins.
  const [going, setGoing] = useState<number | null>(null);
  const [begun, setBegun] = useState<{ seq: number; pick: number } | null>(null);
  const [tiltOn, setTiltOn] = useState(true);
  const sensor = useTilt(undefined);

  const n = s.turns.length;
  const seen = useMemo(() => seenPrompts(s.turns), [s.turns]);
  const mixed = party.mixed();
  const only = !mixed && bank.decks.length === 1 ? bank.decks[0].id : null;
  const more = !party.done(s);
  const deck = picked ?? (s.phase === 'play' ? s.deck : s.phase === 'pick' && more ? only : null);
  const last = s.turns[n - 1];
  const plan = party.plan(s.choices, s.roster);
  const offering = offers(plan);
  const peeking = offering || (typeof peek === 'function' ? peek(s.choices) : !!peek);
  const screen = result
    ? 'over'
    : going !== null && seq > going && s.phase === 'play'
      ? peeking && begun?.seq !== seq
        ? 'peek'
        : 'play'
      : deck
        ? 'ready'
        : s.phase === 'recap'
          ? 'recap'
          : 'pick';
  useKeepFocus(myTurn && screen !== 'play' && `${screen}${seq}`);
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    top.current?.scrollIntoView({ block: 'nearest' });
  }, [screen]);

  const roster = n ? s.roster : partyRoster(draft);
  const now = n ? { ...s.choices, ...pickOpen(party, choices) } : choices;
  const ahead = party.plan(now, roster);
  const rotating = roster.names.length > 1;
  const next = roster.names[turnTaker(roster, n)];
  const total = party.length({ ...s, roster, choices: now });
  const count = `Turn ${n + 1}${total ? ` of ${total}` : ''}`;
  const kicker = rotating ? `${count} · ${next}` : count;
  const tilting = !!tilt && sensor.status === 'ready' && tiltOn;
  const text = (p: number) => bank.text(p);
  const deckName = (id: string) => bank.deck(id)?.name ?? '';

  const start = () => {
    if (!deck) return;
    wakeCues();
    const sent: PartyChoices = {};
    for (const k of Object.keys(party.options)) sent[k] = now[k];
    send(async () => {
      setGoing(seq);
      const o = await move(
        'deal',
        n ? { deck, choices: sent } : { deck, choices: sent, roster: draft },
      );
      if (!o.ok) setGoing(null);
      return o;
    });
  };
  const back = () => {
    setPicked(null);
    if (s.phase !== 'pick') send(() => move('leave'));
  };
  const endButton = n > 0 && (
    <SureButton onSure={() => send(() => move('finish'))}>End game</SureButton>
  );
  const scores = (strip?: boolean) => (
    <PartyScores
      roster={s.roster}
      goal={party.goal}
      strip={strip}
      turn={turnTaker(s.roster, n)}
      rows={s.turns.map((t, i) => ({
        label: isOne(plan)
          ? text(t.prompts[0] ?? t.open)
          : only
            ? `Turn ${i + 1}`
            : `${i + 1}. ${deckName(t.deck)}`,
        value: party.points(s, t),
      }))}
    />
  );
  const frame = (width: number, body: ReactNode) => (
    <Board accent={accent} width={width} fill={false} className={cx('z-party', className)}>
      <div ref={top} className="z-party-top" />
      {body}
      {error && (
        <p className="z-party-error" role="alert">
          {error}
        </p>
      )}
    </Board>
  );

  if (screen === 'peek') {
    const begin = (pick: number) => {
      wakeCues();
      setBegun({ seq, pick });
    };
    return frame(
      480,
      <>
        <Heading key="peek" kicker={count}>
          {offering ? `Pick a ${noun}` : `Your ${noun}`}
        </Heading>
        <Handoff
          to={rotating ? next : undefined}
          id={seq}
          title={rotating ? undefined : 'Take a private look'}
          done={offering ? false : 'Ready, start'}
          onDone={() => begin(0)}
        >
          {offering ? (
            <div className="z-party-offers">
              {s.stack.map((p, i) => (
                <Tile
                  key={p}
                  caption={
                    plan.levels
                      ? `${levels[bank.level(p) - 1] ?? `Level ${bank.level(p)}`} · ${countOf(party.worth(s, p))}`
                      : undefined
                  }
                  onClick={() => begin(i)}
                >
                  {text(p)}
                </Tile>
              ))}
            </div>
          ) : (
            <BigText text={text(s.stack[0])} most={64} />
          )}
        </Handoff>
      </>,
    );
  }

  if (screen === 'play') {
    const pick = begun?.seq === seq ? begun.pick : 0;
    const prompts = offering ? [s.stack[pick]] : s.stack;
    return frame(
      960,
      <TimedTurn
        key={seq}
        prompts={prompts}
        text={text}
        seconds={Number(s.choices.seconds)}
        plan={plan}
        ready={ready}
        words={words}
        tilt={tilting}
        getReady={say(getReady, s.choices, s)}
        thief={s.roster.names[turnTaker(s.roster, n + 1)]}
        hint={(p) => (s.deck === MIXED_DECK ? bank.home(p).name : (bank.deck(s.deck)?.hint ?? ''))}
        face={face && ((f) => face(f, s))}
        onDone={async (marks) => {
          const o = await move('record', offering ? { marks, pick } : marks);
          if (o.ok) {
            setGoing(null);
            setPicked(null);
          }
          return o;
        }}
      />,
    );
  }

  if (screen === 'over')
    return frame(
      480,
      <>
        <Heading key="over" kicker={`${countOf(n, 'turn')} played`}>
          Final scores
        </Heading>
        {scores()}
        {finale?.(s)}
      </>,
    );

  if (screen === 'ready' && deck) {
    const d = bank.deck(deck)!;
    const keys = Object.keys(party.options).filter((k) => !n || party.options[k].anytime);
    return frame(
      low ? 760 : 480,
      <div className="z-party-setup" data-low={low || undefined}>
        <Heading key="ready" kicker={kicker} detail={only ? (n ? d.hint : intro) : d.hint}>
          {only ? (rotating ? `${next}'s turn` : 'Get ready') : d.name}
        </Heading>
        <div className="z-party-how">
          <Figure name={(d.figure || 'question') as FigureName} size={56} />
          <p>{say(how, now, s) ?? `Tap ${words?.got ?? 'Got it'} when someone guesses.`}</p>
          {tilt && sensor.status === 'ask' && (
            <Button onClick={sensor.ask}>Use tilt controls</Button>
          )}
          {tilt && sensor.status === 'ready' && (
            <Choice
              label="Controls"
              value={tiltOn ? 'tilt' : 'tap'}
              onChange={(v) => setTiltOn(v === 'tilt')}
              options={[
                { value: 'tilt', label: 'Tilt and tap' },
                { value: 'tap', label: 'Tap only' },
              ]}
            />
          )}
          {!face && (
            <small className="z-party-keys">
              Keys: → {(words?.got ?? 'Got it').toLowerCase()}
              {ahead.passes !== 0 &&
                !offers(ahead) &&
                `, ← ${(words?.pass ?? 'Pass').toLowerCase()}`}
              , H hide
            </small>
          )}
        </div>
        <PartyOptions>
          {!n && <RosterSetup value={draft} onChange={setDraft} limits={party.roster} />}
          {keys.map((k) => (
            <PartyChoice
              key={k}
              label={party.options[k].label}
              options={party.options[k].options}
              value={now[k]}
              onChange={(v) => setChoices({ ...now, [k]: v })}
            />
          ))}
        </PartyOptions>
        <Row className="z-party-actions">
          {!only && <Button onClick={back}>Other deck</Button>}
          <Button primary disabled={!myTurn} onClick={start}>
            Start turn
          </Button>
        </Row>
        <SoundSwitch />
        {n > 0 && only && (
          <>
            {scores(true)}
            <Row className="z-party-actions">{endButton}</Row>
          </>
        )}
      </div>,
    );
  }

  if (screen === 'recap' && last) {
    const again = more && bank.count(last.deck, { seen }) >= party.fewest;
    const got = countMarks(last.marks);
    const pts = party.points(s, last);
    const stolen = last.marks.includes('s');
    const title = stolen
      ? `${s.roster.names[turnTaker(s.roster, last.who + 1)]} stole it`
      : isOne(plan) && !got && !pts
        ? 'No points'
        : countOf(pts);
    return frame(
      480,
      <>
        <Heading
          key="recap"
          kicker={[rotating ? s.roster.names[last.who] : `Turn ${n}`, !only && deckName(last.deck)]
            .filter(Boolean)
            .join(' · ')}
          detail={
            last.prompts.length || isOne(plan)
              ? `Tap a ${noun} to fix a mistake.`
              : `No ${noun}s were answered.`
          }
        >
          {title}
        </Heading>
        <Row className="z-party-actions">
          {more && !only && (
            <Button primary={!again} onClick={back}>
              Other deck
            </Button>
          )}
          {again && (
            <Button primary onClick={() => setPicked(last.deck)}>
              {rotating ? `Next: ${next}` : 'Next turn'}
            </Button>
          )}
          {(!more || (only && !again)) && (
            <Button primary onClick={() => send(() => move('finish'))}>
              See final scores
            </Button>
          )}
        </Row>
        <TurnRecap
          turn={last}
          text={text}
          plan={plan}
          words={words}
          onFix={(i) => send(() => move('fix', i))}
        />
        {recap?.(last, s)}
        {(n > 1 || s.roster.kind !== 'together' || party.goal !== undefined) && (
          <>
            <h3 className="z-party-sub">Scores</h3>
            {scores()}
          </>
        )}
        {more && <Row className="z-party-actions">{endButton}</Row>}
      </>,
    );
  }

  return frame(
    760,
    <>
      <Heading
        key="pick"
        kicker={kicker}
        detail={n ? `${noun[0].toUpperCase()}${noun.slice(1)}s you have seen stay out.` : intro}
      >
        Pick a deck
      </Heading>
      {n > 0 && <Row className="z-party-actions">{endButton}</Row>}
      <DeckPicker
        bank={bank}
        seen={seen}
        fewest={party.fewest}
        mix={mixed}
        noun={noun}
        disabled={!more}
        onPick={setPicked}
      />
    </>,
  );
}

const offers = (p: TurnPlan) => !!(p.levels?.length || p.choose);
const isOne = (p: TurnPlan) => offers(p) || p.limit === 1;

function pickOpen<X extends object>(party: PartyGame<X>, c: PartyChoices): PartyChoices {
  const out: PartyChoices = {};
  for (const k of Object.keys(party.options)) if (party.options[k].anytime) out[k] = c[k];
  return out;
}
