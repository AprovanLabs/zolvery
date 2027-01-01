import { type CSSProperties, type ReactNode, useRef, useSyncExternalStore } from 'react';
import {
  Board,
  Button,
  Choice,
  Controls,
  Covered,
  countOf,
  defineGame,
  Heading,
  HideButton,
  playSound,
  SeatTag,
  seatOrder,
  ToolButton,
  useAwake,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useReveal,
  useRoom,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Mark } from './art';
import { said, ValleyMap } from './map';
import {
  BEST,
  carryOn,
  draw,
  end,
  PAR,
  type Round,
  SHORTEST,
  scoreOf,
  setup,
  turn,
  view,
} from './rules';
import { COLS, ROWS } from './valley';
import './style.css';

export const game = defineGame({
  name: 'Wrongpond',
  description:
    'Talk your friends along a secret route out loud. Their map has a few landmarks wrong. Play together in one room or on a call.',
  seats: [2, 6],
  onlineOnly: true,
  coop: true,
  settings: {
    mistakes: {
      type: 'choice',
      label: 'Mistakes on the map',
      description: 'How many landmarks are missing, moved, or doubled.',
      options: [
        { value: 'mix', label: '2 or 3' },
        { value: '2', label: '2' },
        { value: '3', label: '3' },
      ],
      default: 'mix',
    },
    length: {
      type: 'choice',
      label: 'Length',
      description: 'A full game gives everyone a turn as guide, or two turns each for two players.',
      options: [
        { value: 'short', label: '2 rounds' },
        { value: 'full', label: 'Full' },
      ],
      default: 'full',
    },
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    draw: (s, route: number[], { seat, random }) => draw(s, seat, route, random),
  },
  view,
  carryOn: { after: 240, play: (s, _absent, { random }) => carryOn(s, random) },
  end,
});

/** Presses this soon after the maps are laid together are taken for a double tap. */
const SETTLE_MS = 600;

interface Sketch {
  route: number[];
  /** Earlier routes, for Undo. */
  back: number[][];
  stroke?: number;
}

/** Room kept on a phone for everything around the map. */
const AROUND = 262;
const SIDE = 340;
const BROAD = '(min-width: 760px)';
const onResize = (l: () => void) => {
  addEventListener('resize', l);
  return () => removeEventListener('resize', l);
};

const verdict = (n: number) =>
  n >= BEST
    ? 'A perfect match'
    : n >= PAR
      ? 'Nicely done'
      : n >= 4
        ? 'Close enough'
        : 'Lost the way';

export default function View({ state: v, me, myTurn, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const room = useRoom();
  const done = v.rounds.length;
  const recap = useRecap(done);
  const cover = useCover(true, done);
  const [error, setError] = useDraft<string | null>(null, done);
  const [sketch, setSketch] = useDraft<Sketch>({ route: [v.start], back: [] }, done, 'route');
  const [look, setLook] = useDraft<number | null>(null, done);
  const [whose, setWhose] = useDraft<number | null>(null, `${done}:${look}`);
  const send = useSend((o) => {
    if (!o.ok) setError(o.reason);
  });
  const opened = useRef({ done, at: 0 });
  if (opened.current.done !== done) opened.current = { done, at: Date.now() };

  const at = result ? (done ? (look ?? done - 1) : null) : recap.at;
  const past: Round | null = at === null ? null : v.rounds[at];
  const here = past ? past.drawn.filter((d) => d.route.length) : [];
  const shown = here.find((d) => d.seat === (whose ?? me)) ?? here[0];
  const fresh = !!past && recap.at !== null && look === null;
  const grown = useReveal(shown ? shown.route.length : 0, done, 40, 1);

  const guides = !past && !result && me === v.guide;
  const drawing = !past && !result && myTurn;
  const screen = result ? 'over' : past ? 'recap' : guides ? 'guide' : drawing ? 'draw' : 'wait';
  useAwake(!result && me !== null);
  useKeepFocus(`${screen}${done}`);
  useSound(done, (was, now) => {
    if (now <= was || now >= v.total) return null;
    return v.rounds[now - 1].points >= PAR ? 'good' : 'oops';
  });
  const ready = v.ready.filter(Boolean).length;
  useSound(ready, (was, now) => (now > was ? 'tok' : null));

  const route = sketch.route[0] === v.start ? sketch.route : [v.start];
  // A quick drag can add several steps before the view redraws.
  const latest = useRef(sketch);
  latest.current = sketch;
  const change = (next: number[], stroke?: number) => {
    const was = latest.current;
    const same = stroke !== undefined && stroke === was.stroke;
    latest.current = {
      route: next,
      back: same ? was.back : [...was.back.slice(-30), was.route],
      stroke,
    };
    setSketch(latest.current);
  };
  const undo = () => {
    if (route.length < 2 && !sketch.back.length) return;
    playSound('erase', { force: 0.4 });
    setError(null);
    const back = sketch.back.length ? sketch.back[sketch.back.length - 1] : route.slice(0, -1);
    setSketch({ route: back, back: sketch.back.slice(0, -1) });
  };
  const short = route.length - 1 < SHORTEST;
  const finish = () => {
    if (short) return setError('Draw a longer route first.');
    send(() => move('draw', route));
  };
  const next = () => {
    if (Date.now() - opened.current.at < SETTLE_MS) return;
    recap.next();
  };
  const flip = (by: number) =>
    setWhose(here[(here.indexOf(shown) + by + here.length) % here.length].seat);
  useKeys(
    past
      ? (k) => {
          if (k === 'Enter' && screen === 'recap') next();
          else if (here.length > 1 && (k === 'ArrowLeft' || k === 'ArrowRight'))
            flip(k === 'ArrowLeft' ? -1 : 1);
          else return;
          return true;
        }
      : undefined,
  );

  const score = scoreOf(past && !result ? v.rounds.slice(0, at! + 1) : v.rounds);
  const followers = seatOrder(v.seats, v.guide).slice(1);
  const left = followers.length - ready;
  const pair = v.seats === 2;
  const wrongs = `${v.mistakes} landmarks`;
  const roster = pair ? (
    'Waiting for their route'
  ) : (
    <span className="wp-ready" role="img" aria-label={`${ready} of ${followers.length} ready`}>
      {followers.map((s) => (
        <span key={s} data-ready={v.ready[s] || undefined}>
          <SeatTag seat={s}>{`${table.name(s)}${v.ready[s] ? ' ✓' : ''}`}</SeatTag>
        </span>
      ))}
    </span>
  );

  let kicker = `Round ${(at ?? done) + 1} of ${v.total} · ${score} of ${countOf(v.goal)}`;
  let title: string;
  let detail: ReactNode;
  let status: ReactNode = '';
  let controls: ReactNode = null;
  const wrongsShown = past && (
    <span className="wp-wrongs">
      <span className="z-hidden">Mistakes on the map:</span>
      {past.valley.mistakes.map((m, i) => (
        <span key={m.kind}>
          <b>{i + 1}</b>
          <Mark kind={m.kind} size={22} />
          {said(m)}
        </span>
      ))}
    </span>
  );
  const turnTo = (by: number) => (
    <button
      type="button"
      aria-label={by < 0 ? 'Previous route' : 'Next route'}
      onClick={() => flip(by)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={by < 0 ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'} />
      </svg>
    </button>
  );
  const picker = here.length > 1 && (
    <fieldset className="wp-pick" aria-label="Whose route">
      {turnTo(-1)}
      <span aria-live="polite">
        <b>{table.name(shown.seat)}</b>
        <span>{`${countOf(shown.points)} · ${here.indexOf(shown) + 1} of ${here.length}`}</span>
      </span>
      {turnTo(1)}
    </fieldset>
  );

  if (past) {
    title = `${past.points} out of ${BEST}`;
    detail = shown ? (
      <>
        {here.length > 1
          ? `${verdict(past.points)}. Average of ${here.length} routes.`
          : `${verdict(past.points)}. ${table.say(past.guide, 'guided', 'guided')} this round.`}
        <span className="wp-key">
          <span data-line="true">True route</span>
          <span data-line="drawn">
            {picker ? 'Drawn route' : `${table.whose(shown.seat)} route`}
          </span>
        </span>
      </>
    ) : (
      'Nobody drew a route this round.'
    );
    if (result) {
      if (done < v.total) kicker = `Round ${at! + 1} · The game ended early`;
    } else {
      status = wrongsShown;
      controls = (
        <>
          {picker}
          <Button primary onClick={next}>
            Next round
          </Button>
        </>
      );
    }
  } else if (result) {
    kicker = 'Game over';
    title = 'The game ended early';
    detail = 'No routes were finished.';
  } else if (guides) {
    title = 'Talk them along this route';
    detail = `Guide out loud by landmarks, without counting steps. ${pair ? 'Their map has' : 'Their maps have'} ${wrongs} wrong.`;
    status = !pair
      ? roster
      : done === 0
        ? 'Talk in the same room or on a call.'
        : 'Only you can see this route.';
    controls = <HideButton cover={cover} />;
  } else if (drawing) {
    title = 'Draw the route you hear';
    detail = `Listen to ${table.name(v.guide)} and ask questions. Your map has ${wrongs} wrong.`;
    status =
      route.length < 2
        ? 'Drag from the start, or tap where to go.'
        : ready
          ? `Tap your route to cut it back. ${ready} of ${followers.length} ready.`
          : 'Tap your route to cut it back.';
    controls = (
      <>
        <ToolButton tool="undo" disabled={!sketch.back.length} onClick={undo} />
        <ToolButton
          tool="clear"
          disabled={route.length < 2}
          onClick={() => {
            playSound('erase');
            setError(null);
            change([v.start]);
          }}
        />
        <Button primary disabled={short} onClick={finish}>
          Done
        </Button>
      </>
    );
  } else if (me === null) {
    title = `${table.name(v.guide)} is guiding`;
    detail = `This is the map the others draw on, with ${wrongs} wrong.`;
    status = left === 1 ? 'Waiting for 1 route' : `Waiting for ${left} routes`;
  } else {
    title = 'Your route is in';
    detail = 'Keep it to yourself until everyone is done.';
    status = roster;
  }

  const broad = useSyncExternalStore(onResize, () => matchMedia(BROAD).matches);
  const wide = broad && !room.portrait;
  const tall = wide ? room.height - 40 : room.height - AROUND;
  const most = wide ? Math.min(76, (innerWidth - SIDE - 60) / COLS) : 64;
  const cell = Math.floor(Math.max(34, Math.min(most, tall / ROWS)));

  return (
    <Board
      width={wide ? cell * COLS + SIDE + 60 : Math.max(cell * COLS, 400) + 24}
      fill={false}
      accent="leaf"
      material="paper"
      className="wp"
    >
      <div
        className="wp-play"
        data-wide={wide || undefined}
        style={{ '--wp-map': `${cell * COLS}px` } as CSSProperties}
      >
        <Heading kicker={kicker} detail={detail}>
          {title}
        </Heading>
        <Covered cover={guides && cover} note="Your route is safe." className="wp-held">
          {past ? (
            <ValleyMap
              key={`past${at}`}
              cell={cell}
              seed={past.valley.route[0] * 7 + at!}
              start={past.valley.route[0]}
              marks={past.valley.marks}
              truth={past.valley.route}
              drawn={shown ? (fresh ? shown.route.slice(0, grown) : shown.route) : null}
              mistakes={past.valley.mistakes}
            />
          ) : (
            <ValleyMap
              key={`now${done}`}
              cell={cell}
              seed={v.start * 7 + done}
              start={v.start}
              marks={v.marks}
              truth={v.route}
              drawn={v.mine}
              pen={drawing ? { route, set: change, undo, done: finish, say: setError } : undefined}
            />
          )}
        </Covered>
        <div className="wp-side">
          {result && wrongsShown}
          {result && picker}
          {result && done > 1 && (
            <div className="wp-rounds">
              <span aria-hidden="true">Round</span>
              <Choice
                label="Round"
                value={at}
                onChange={setLook}
                options={v.rounds.map((_, i) => ({ value: i, label: i + 1 }))}
              />
            </div>
          )}
          {!result && (
            <Controls status={status} error={drawing ? error : null} height={104}>
              {controls}
            </Controls>
          )}
        </div>
      </div>
    </Board>
  );
}
