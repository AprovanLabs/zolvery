import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  countOf,
  defineGame,
  Handoff,
  Heading,
  PartyOptions,
  PartyScores,
  type RosterChoice,
  RosterSetup,
  Row,
  rosterLimits,
  SoundSwitch,
  useAwake,
  useCue,
  useDraft,
  useKeepFocus,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  again,
  begin,
  CLOSE,
  DEAD_ON,
  endsOf,
  giver,
  guess,
  LENGTH,
  LIMITS,
  lastHit,
  next,
  pointsOf,
  rating,
  result,
  reveal,
  type State,
  start,
  swap,
  TURNS,
  worth,
} from './rules';
import { type Band, Slider } from './slider';
import './style.css';

const FIRST = rosterLimits(LIMITS).start;

export const game = defineGame({
  name: 'Where It Lands',
  description:
    'Give one clue that points to a hidden spot between two opposites, and see if your friends can find it.',
  coop: true,
  setup: ({ random }): State => begin(random),
  moves: {
    start: (s, choice: RosterChoice) => start(s, choice),
    swap: (s) => swap(s),
    guess: (s, at: number) => guess(s, at),
    again: (s) => again(s),
    reveal: (s) => reveal(s),
    next: (s, _, { random }) => next(s, random),
  },
  end: result,
  bot(s, { random }) {
    if (s.phase === 'setup') return ['start', FIRST];
    if (s.phase === 'guess') return ['guess', random.int(0, LENGTH)];
    if (s.phase === 'missed') return ['again'];
    return ['next'];
  },
});

const bandsAt = (spot: number, tries: number): Band[] => {
  const w = worth(tries);
  return [
    { from: spot - CLOSE, to: spot + CLOSE, label: String(w.close) },
    { from: spot - DEAD_ON, to: spot + DEAD_ON, label: String(w.dead), strong: true },
  ];
};

/** Takes over keyboard focus from the button that opened the private panel. */
function TakeFocus({ on }: { on: boolean }) {
  const here = useRef<HTMLElement>(null);
  useEffect(() => {
    if (on)
      here.current?.parentElement
        ?.querySelector<HTMLElement>('button[data-primary]')
        ?.focus({ preventScroll: true });
  }, [on]);
  return <i ref={here} hidden />;
}

export default function View({ state: s, move, myTurn, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const room = useRoom();
  const cue = useCue();
  const upright = room.portrait;
  const low = !upright && room.height < 480;
  const [choice, setChoice] = useState<RosterChoice>(FIRST);
  const n = s.past.length;
  const t = s.turn;
  const tries = t.guesses.length;
  // Later looks at the spot in this turn, each opening the handoff again.
  const [look, setLook] = useState({ n: 0, k: 0 });
  const k = look.n === n ? look.k : 0;
  const [resumed] = useState(() => (tries ? n : -1));
  const [at, setAt] = useDraft<number | null>(t.guesses[0] ?? null, `${n}:${tries}`);
  // A turn resumed after its first guess skips the handoff until someone looks again.
  const handed = n !== resumed || k > 0;
  const [left, setLeft] = useState(0);
  const screen = `${seq}:${left}`;
  const changed = useRef({ screen, at: 0 });
  if (changed.current.screen !== screen) changed.current = { screen, at: Date.now() };
  // A second tap meant for the last button must not press this one.
  const settled = () => Date.now() - changed.current.at >= 350;
  const go = (f: Parameters<typeof send>[0]) => {
    if (settled()) send(f);
  };
  useKeepFocus(myTurn && screen);
  const keyed = useRef(false);
  useAwake(myTurn && s.phase !== 'setup' && s.phase !== 'over');

  const heard = useRef(s.phase);
  useEffect(() => {
    if (heard.current === s.phase) return;
    heard.current = s.phase;
    if (s.phase === 'missed') cue('pass');
    else if (s.phase === 'shown') cue(pointsOf(t) ? 'got' : 'pass');
    else if (s.phase === 'over') cue('end');
  });

  if (s.phase === 'setup') {
    return (
      <Board accent="clay" width={low ? 760 : 520} fill={false} className="lands">
        <div className="w-setup" data-low={low || undefined}>
          <Heading detail="Take turns giving clues and share one score over eight turns.">
            Who's playing?
          </Heading>
          <div className="w-sample">
            <Slider
              ends={['Chore', 'Hobby']}
              value={63}
              bands={bandsAt(62, 1)}
              upright={false}
              label="Example"
            />
            <p>“Gardening” lands dead on.</p>
          </div>
          <div className="w-choose">
            <PartyOptions>
              <RosterSetup value={choice} onChange={setChoice} limits={LIMITS} />
            </PartyOptions>
            <Row className="z-party-actions">
              <Button primary disabled={!myTurn} onClick={() => send(() => move('start', choice))}>
                Start game
              </Button>
            </Row>
            <SoundSwitch />
          </div>
        </div>
      </Board>
    );
  }

  if (s.phase === 'over') {
    return (
      <Board accent="clay" width={520} fill={false} className="lands">
        <Heading kicker="Eight turns played">{rating(s.roster.scores[0])}</Heading>
        <PartyScores
          roster={s.roster}
          rows={s.past.map((p) => ({
            label: endsOf(p).join(' – '),
            value: pointsOf(p),
            tone: lastHit(p) === 'dead' ? ('accent' as const) : undefined,
          }))}
        />
      </Board>
    );
  }

  const ends = endsOf(t);
  const label = `${ends[0]} to ${ends[1]}`;
  const who = giver(s);
  const name = s.roster.names[who];
  const retry = s.phase === 'guess' && tries === 1;
  const ghost = tries === 2 || retry ? { at: t.guesses[0], label: 'First try' } : undefined;
  const height = upright
    ? Math.max(480, Math.min(780, room.height - 28))
    : low
      ? Math.max(310, room.height - 28)
      : Math.max(440, Math.min(500, room.height - 28));

  const table = () => {
    const ready = at !== null && at !== t.guesses[0];
    const lock = () => {
      if (ready) go(() => move('guess', at));
    };
    let title: string;
    let detail: string;
    let actions: ReactNode;
    if (s.phase === 'guess') {
      title = retry ? 'Try once more' : 'Where does it land?';
      detail = retry
        ? `Hear a second clue from ${name}, then move the marker.`
        : `Hear a clue from ${name}, then agree on a place.`;
      actions = (
        <>
          {retry && (
            <Button
              onClick={() => {
                if (!settled()) return;
                setLook({ n, k: k + 1 });
              }}
            >
              Look again
            </Button>
          )}
          <Button primary disabled={!ready} onClick={lock}>
            Lock in
          </Button>
        </>
      );
    } else if (s.phase === 'missed') {
      title = 'Missed';
      detail = 'A second clue earns up to 2 points.';
      actions = (
        <>
          <Button onClick={() => go(() => move('reveal'))}>Reveal spot</Button>
          <Button primary onClick={() => go(() => move('again'))}>
            Second clue
          </Button>
        </>
      );
    } else {
      const hit = lastHit(t);
      title = hit === 'dead' ? 'Dead on!' : hit === 'close' ? 'Close!' : 'Missed';
      detail = hit === 'miss' ? 'No points this turn.' : `+${countOf(pointsOf(t))}`;
      actions = (
        <Button primary onClick={() => go(() => move('next'))}>
          {n + 1 < TURNS ? 'Next turn' : 'See final score'}
        </Button>
      );
    }
    return (
      <div className="w-table">
        <Heading detail={detail}>{title}</Heading>
        <Slider
          key={n}
          ends={ends}
          max={LENGTH}
          value={s.phase === 'guess' ? at : t.guesses[tries - 1]}
          onChange={s.phase === 'guess' && myTurn ? setAt : undefined}
          onEnter={lock}
          bands={s.phase === 'shown' ? bandsAt(t.spot, tries) : []}
          ghost={ghost}
          upright={upright}
          label={label}
        />
        <Row className="z-party-actions">{actions}</Row>
      </div>
    );
  };

  const body = (
    <Handoff
      names={s.roster.names}
      who={who}
      id={`${n}:${k}`}
      detail={
        tries
          ? 'Only the clue-giver may look at the spot again.'
          : 'You give the clue. Only you may see the spot.'
      }
      peek="Show the spot"
      done={false}
      height={low ? 200 : 280}
      onDone={() => setLeft(left + 1)}
      after={table()}
    >
      {({ done }) => (
        <>
          <TakeFocus on={keyed.current} />
          <p className="w-ask">
            {retry
              ? 'Think of another thing that belongs here.'
              : 'Think of one thing that belongs here.'}
          </p>
          <Slider
            ends={ends}
            max={LENGTH}
            value={null}
            bands={bandsAt(t.spot, tries + 1)}
            ghost={ghost}
            upright={upright}
            label={label}
          />
          <Row className="z-party-actions">
            {!retry && (
              <Button disabled={s.swapped} onClick={() => send(() => move('swap'))}>
                Swap pair
              </Button>
            )}
            <Button primary onClick={done}>
              Hide spot
            </Button>
          </Row>
        </>
      )}
    </Handoff>
  );

  return (
    <Board accent="clay" width={upright ? 480 : 820} fill={false} className="lands">
      <div
        className="w-play"
        data-upright={upright || undefined}
        data-low={low || undefined}
        style={{ height }}
        onKeyDownCapture={() => (keyed.current = true)}
        onPointerDownCapture={() => (keyed.current = false)}
      >
        <div className="w-bar">
          <span>
            Turn {n + 1} of {TURNS}
          </span>
          <PartyScores roster={s.roster} strip />
        </div>
        {handed ? body : table()}
      </div>
    </Board>
  );
}
