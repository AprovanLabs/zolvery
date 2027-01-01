import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  BigText,
  Board,
  Button,
  Controls,
  coopResult,
  DrawingView,
  defineGame,
  EntryField,
  EntryList,
  Heading,
  Meter,
  SeatTag,
  SketchPad,
  SureButton,
  Tile,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  useSketchPad,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  carryOn,
  type DrawMove,
  draw,
  ending,
  GUESS,
  guess,
  MAX_SEATS,
  MIN_SEATS,
  next,
  OWN,
  PROMPT,
  type Shown,
  setup,
  skip,
  stepsOf,
  THEMES,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Doodles Astray',
  description:
    'Draw a prompt, pass it on, and guess what the next drawing shows. Then see how far each idea wandered.',
  seats: [MIN_SEATS, MAX_SEATS],
  onlineOnly: true,
  serverHosted: true,
  settings: {
    theme: {
      type: 'choice',
      label: 'Prompts',
      options: [
        { value: 'mix', label: 'Mix of everything' },
        ...THEMES,
        { value: OWN, label: 'Write your own' },
      ],
      default: 'mix',
    },
    length: {
      type: 'choice',
      label: 'Length',
      options: [
        { value: 'short', label: 'Short' },
        { value: 'standard', label: 'Standard' },
        { value: 'long', label: 'Long' },
      ],
      default: 'standard',
    },
  },
  coop: true,
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    draw: (s, args: DrawMove, { seat }) => draw(s, seat, args),
    guess: (s, text: string, { seat }) => guess(s, seat, text),
    next: (s, from: number) => next(s, from),
    skip: (s) => skip(s),
  },
  view,
  carryOn: { play: (s, absent, { random }) => carryOn(s, absent, random) },
  end: (s) => (s.phase === 'over' ? coopResult(s.starts.length, 'done', ending(s)) : null),
});

/** Height of the pad's tools and the gap above them. */
const TOOLS = 52;
/** Room kept for the heading, the controls, and the gaps between. */
const AROUND = 230;
/** How long a reveal may sit still before anyone can move it on. */
const IDLE_MS = 20_000;
/** Presses this soon after a new step are taken for a double tap. */
const SETTLE_MS = 450;

function Wander() {
  return (
    <svg className="da-wander" viewBox="0 0 60 60" aria-hidden="true">
      <path d="M30 6c-18 8 18 14 0 22s16 12 0 24" />
      <path d="M20 43l10 10 10-10" />
    </svg>
  );
}

function Doodle() {
  return (
    <svg className="da-doodle" viewBox="0 0 48 48" aria-hidden="true">
      <path className="da-fill" d="M12 36l3-10L31 10l7 7-16 16z" />
      <path d="M27 14l7 7M12 36l3-10 7 7z" />
      <path d="M8 42c6-4 8 3 14 0s8-3 12 0 5 1 7-1" />
    </svg>
  );
}

function By({ seat, did }: { seat: number; did: string }) {
  const table = useTable();
  return (
    <span className="da-by">
      <SeatTag seat={seat}>{table.name(seat)}</SeatTag> {did}
    </span>
  );
}

/** The drawing on show at `step` of a reveal, the words it was drawn from, and its guess. */
function momentOf(chain: Shown, step: number) {
  const d = step - 1 - ((step - 1) % 2);
  return {
    from: d ? chain.links[d - 1].text : chain.start,
    drawn: chain.links[d],
    said: step % 2 ? undefined : chain.links[d + 1],
  };
}

/** One moment of a chain's reveal. */
function Moment({
  chain,
  step,
  length,
  own,
}: {
  chain: Shown;
  step: number;
  length: number;
  own: boolean;
}) {
  const { links, start, owner } = chain;
  if (step === 0)
    return (
      <div className="da-card da-fill-card z-rise" key="start">
        <By seat={owner} did={chain.dealt ? 'was given' : own ? 'wrote' : 'picked'} />
        <BigText text={start} most={56} />
      </div>
    );
  if (step > links.length)
    return (
      <div className="da-card da-fill-card da-drift z-rise" key="end">
        <span className="da-by">It started as</span>
        <BigText text={start} most={44} />
        <Wander />
        <span className="da-by">and ended up as</span>
        <BigText text={links[links.length - 1].text} most={44} />
      </div>
    );
  const { drawn, said } = momentOf(chain, step);
  return (
    <div className="da-moment" key={Math.floor((step - 1) / 2)}>
      <div className="da-frame z-rise">
        <DrawingView drawing={drawn.text} label="The drawing" />
      </div>
      <div className="da-line" data-open={!said || undefined}>
        {said ? (
          <div className="z-appear">
            <By seat={said.by} did="guessed" />
            <b data-long={said.text.length > 36 || undefined}>{said.text}</b>
          </div>
        ) : (
          <span className="da-by">
            {step < length ? 'What will the next player see?' : 'Nobody guessed this one'}
          </span>
        )}
      </div>
    </div>
  );
}

/** A whole chain, start to end. */
function Whole({ chain }: { chain: Shown }) {
  const pairs = chain.links.filter((_, i) => i % 2 === 0);
  return (
    <ol className="da-whole z-rise" data-pairs={pairs.length}>
      {pairs.map((l, i) => {
        const said = chain.links[i * 2 + 1];
        return (
          <li key={i}>
            <DrawingView drawing={l.text} label={`Drawing ${i + 1}`} />
            <By seat={l.by} did="drew" />
            <div className="da-said">
              {said ? (
                <>
                  <By seat={said.by} did="guessed" />
                  <b>{said.text}</b>
                </>
              ) : (
                <span className="da-by">Nobody guessed this one</span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function View({ state: v, move, me, seats, result }: ViewProps<typeof game>) {
  const table = useTable();
  const room = useRoom();
  const [error, setError] = useDraft<string | null>(null, `${v.phase}${v.round}${v.step}`);
  const send = useSend((o) => {
    if (!o.ok && v.phase !== 'reveal') setError(o.reason);
  });
  const pad = useSketchPad({ size: v.room, key: v.round });
  const [pick, setPick] = useDraft<number | string | null>(null, v.round, 'pick');
  const [drafted, setDrafted] = useDraft('', v.round, 'drafted');
  const [look, setLook] = useState<number | null>(null);

  const n = seats.length;
  const playing = v.phase === 'draw' || v.phase === 'guess';
  const stopped = !!result && v.phase !== 'over';
  const ready = v.ready.filter(Boolean).length;
  const first = v.round === 0;
  const screen = stopped
    ? 'stopped'
    : me === null
      ? 'watch'
      : v.phase === 'over'
        ? 'over'
        : v.phase === 'reveal'
          ? 'reveal'
          : v.mine !== null
            ? 'wait'
            : v.phase === 'guess'
              ? 'guess'
              : first && pick === null
                ? 'pick'
                : 'draw';
  useKeepFocus(screen);

  // The reveal moves on when the chain's owner says so, or anyone after a pause.
  const chain = v.chains[0];
  const per = stepsOf(v.length);
  const step = v.within;
  const [idle, setIdle] = useState(-1);
  const since = useRef(0);
  useEffect(() => {
    if (screen !== 'reveal') return;
    since.current = Date.now();
    const t = setTimeout(() => setIdle(v.step), IDLE_MS);
    return () => clearTimeout(t);
  }, [screen, v.step]);
  const leads = screen === 'reveal' && (chain.owner === me || idle === v.step);
  const advance = () => {
    if (Date.now() - since.current < SETTLE_MS) return;
    send(() => move('next', v.step));
  };
  useKeys(
    leads
      ? (k) => {
          if (k !== 'ArrowRight' && k !== ' ') return;
          advance();
          return true;
        }
      : undefined,
  );

  const sendDrawing = () => {
    const drawing = pad.take();
    send(() => move('draw', first ? { drawing, prompt: pick! } : { drawing }));
  };

  const height = Math.round(Math.max(320, Math.min(640, room.height - AROUND)));
  const side = height - TOOLS;
  const style = { '--da-side': `${side}px`, '--da-stage': `${height}px` } as CSSProperties;

  const left = n - ready;
  const waiting = `Waiting for ${left} ${left === 1 ? 'player' : 'players'}…`;
  const doing = v.phase === 'draw' ? 'Drawing' : 'Guessing';
  const roster = (
    <EntryList
      id={v.round}
      label="Players"
      columns={2}
      compact={n > 6}
      entries={v.ready.map((sealed, seat) => ({ seat, sealed }))}
    />
  );
  const prompt = v.chose ?? v.given ?? (typeof pick === 'number' ? v.offers[pick] : (pick ?? ''));
  const round = `Round ${v.round + 1} of ${v.rounds}`;

  let kicker = round;
  let title: ReactNode = '';
  let status: string | undefined;
  let body = null;
  let buttons = null;

  if (screen === 'stopped') {
    kicker = 'Game over';
    title = 'The game stopped early';
    body = (
      <div className="da-card">
        <Doodle />
        <p>These doodles wandered off before the reveal.</p>
      </div>
    );
  } else if (screen === 'watch') {
    title = playing ? `Everyone is ${doing.toLowerCase()}` : 'The reveal';
    if (!playing) kicker = `${v.total} ${v.total === 1 ? 'chain' : 'chains'}`;
    if (playing) status = 'Only players at this table see the drawings.';
    body = playing ? (
      <div className="da-watch">{roster}</div>
    ) : (
      <div className="da-card">
        <Doodle />
        <p>Only players at this table see the drawings.</p>
      </div>
    );
  } else if (screen === 'pick') {
    kicker = `${round} · Draw`;
    title = v.own ? 'Make up something to draw' : 'Pick something to draw';
    body = v.own ? (
      <div className="da-card">
        <Doodle />
        <p>Write a short scene. You'll draw it next.</p>
        <EntryField
          label="Your prompt"
          initial={drafted}
          limits={PROMPT}
          button="Draw it"
          placeholder="A cat driving a bus"
          onError={setError}
          onSend={(t) => {
            setDrafted(t);
            setPick(t);
          }}
        />
      </div>
    ) : (
      <div className="da-offers">
        {v.offers.map((o, i) => (
          <Tile key={o} onClick={() => setPick(i)}>
            {o}
          </Tile>
        ))}
      </div>
    );
  } else if (screen === 'draw') {
    kicker = `${round} · Draw this`;
    title = prompt;
    body = <SketchPad pad={pad} hint="Draw here. No letters or numbers." height={height} />;
    buttons = (
      <>
        {first && pad.empty && (
          <Button onClick={() => setPick(null)}>{v.own ? 'Edit prompt' : 'Change prompt'}</Button>
        )}
        <Button primary disabled={pad.empty} onClick={sendDrawing}>
          I'm ready
        </Button>
      </>
    );
  } else if (screen === 'guess') {
    kicker = `${round} · Guess`;
    title = "What's this drawing?";
    body = (
      <div className="da-guess">
        <DrawingView drawing={v.given!} label="The drawing to guess" className="z-rise" />
      </div>
    );
    buttons = (
      <EntryField
        id={v.round}
        label="Your guess"
        limits={GUESS}
        button="I'm ready"
        placeholder="Type your guess"
        onError={setError}
        onSend={(t) => move('guess', t)}
      />
    );
  } else if (screen === 'wait') {
    title = "You're ready";
    status = waiting;
    body = (
      <div className="da-wait z-rise">
        <div className="da-mine">
          {v.phase === 'draw' ? (
            <>
              <DrawingView drawing={v.mine!} label="Your drawing" crop />
              <span>
                <small>You drew</small>
                <b>{prompt}</b>
              </span>
            </>
          ) : (
            <>
              <DrawingView drawing={v.given!} label="The drawing you guessed" crop />
              <span>
                <small>You guessed</small>
                <b>{v.mine}</b>
              </span>
            </>
          )}
        </div>
        {roster}
      </div>
    );
  } else if (screen === 'reveal') {
    const count = `Chain ${v.at + 1} of ${v.total}`;
    kicker = count;
    title = `${table.whose(chain.owner)} chain`;
    if (step > 0 && step <= v.length) {
      const m = momentOf(chain, step);
      kicker = `${count} · ${table.name(m.drawn.by)} drew this`;
      title = m.from;
    } else if (step > v.length) title = 'How far it wandered';
    body = <Moment key={v.at} chain={chain} step={step} length={v.length} own={v.own} />;
    const last = step === per - 1;
    const label = !last
      ? step === 0
        ? 'Show the drawing'
        : step === v.length
          ? 'How far did it go?'
          : step % 2
            ? 'Show the guess'
            : 'Next drawing'
      : v.at + 1 < v.total
        ? 'Next chain'
        : 'Finish';
    if (!leads) status = `${table.name(chain.owner)} is leading this reveal.`;
    if (leads)
      buttons = (
        <>
          {!(last && v.at + 1 === v.total) && (
            <SureButton sure="Tap again to skip" onSure={() => send(() => move('skip'))}>
              Skip reveal
            </SureButton>
          )}
          <Button primary onClick={advance}>
            {label}
          </Button>
        </>
      );
  } else {
    const at =
      look ??
      Math.max(
        0,
        v.chains.findIndex((x) => x.owner === me),
      );
    const c = v.chains[at];
    kicker = `Chain ${at + 1} of ${v.total} · ${table.whose(c.owner)} chain began with`;
    title = c.start;
    body = (
      <div className="da-browse">
        <div className="da-thumbs">
          {v.chains.map((x, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === at}
              aria-label={`${table.whose(x.owner)} chain`}
              onClick={() => setLook(i)}
            >
              <DrawingView drawing={x.links[0].text} crop bare label="" />
            </button>
          ))}
        </div>
        <Whole key={at} chain={c} />
      </div>
    );
  }

  return (
    <Board
      accent="sand"
      width={screen === 'over' ? 760 : Math.max(480, side + 24)}
      fill={false}
      className="da"
      style={style}
    >
      <Heading kicker={kicker} className="da-head">
        {title}
      </Heading>
      <div className="da-stage" data-screen={screen}>
        {body}
      </div>
      {screen !== 'over' && screen !== 'stopped' && (
        <Controls
          key={screen === 'reveal' ? 'r' : 'p'}
          height={screen === 'reveal' ? 48 : 92}
          error={error}
          status={
            screen === 'draw' || screen === 'guess' || screen === 'pick' ? (
              <Meter label="Ready" value={ready} max={n} tone="accent" />
            ) : (
              status
            )
          }
        >
          {buttons}
        </Controls>
      )}
    </Board>
  );
}
