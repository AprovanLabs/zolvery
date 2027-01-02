import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Beside,
  Board,
  Button,
  type Cell,
  Choice,
  Countdown,
  type CountdownClock,
  type CrossWord,
  CrosswordBoard,
  type CrosswordDraft,
  CrosswordTool,
  defineGame,
  Figure,
  type FigureLayers,
  type LaidTile,
  LetterRack,
  Meter,
  playSound,
  Seats,
  type Spelling,
  Status,
  useAwake,
  useCrossword,
  useKeepFocus,
  useKeys,
  useRealtime,
  useRoom,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import { useFit } from './fit';
import { Hold } from './hold';
import {
  COURSES,
  courseOf,
  DRAW,
  type Input,
  LONGEST,
  LONGEST_RACE,
  laidOn,
  MOST,
  PAUSE,
  pack,
  page,
  RATE,
  SHORTEST,
  SIZE,
  SPARE,
} from './page';
import { outcome, over, read, spare, start, step, words } from './rules';
import { raceSounds } from './sounds';
import './style.css';

export const game = defineGame({
  name: 'Inkwander',
  description: 'Race to join every ink blot on your page with one crossword.',
  seats: [2, 6],
  settings: {
    blots: {
      type: 'choice',
      label: 'Ink blots',
      description: 'More blots means more letters and a longer race.',
      default: '4',
      options: Object.keys(COURSES).map((value) => ({
        value,
        label: `${value} blots, ${COURSES[value].seconds / 60} min`,
      })),
    },
  },
  setup: ({ seats, settings, random }) => start(seats, courseOf(settings.blots), random),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: LONGEST_RACE * RATE,
    tick: (s, inputs: (Input | null)[], { random }) => step(s, inputs, random),
    bot: (s, { seat, strength, random }) => choose(s, seat, strength, random),
  },
  end: outcome,
});

const BLOT: FigureLayers = [
  'kM21 7c5-1.5 8 2.5 10.5 5 2 2 6.5 1.5 8 6 1.3 4-2 6.5-1.8 10 .2 4-1.5 8-6 8.7-3.5.5-5.5 3.8-10 3.3-4.5-.5-5-4.5-8.5-6C9.5 32.5 7 29.5 8 25c.8-3.5 4-4.5 4.2-8.5C12.5 12 16 8.5 21 7z',
  'kM39.5 4.5a3.5 3.5 0 1 0 .1 0z',
  'kM9 37.5a3 3 0 1 0 .1 0z',
  'kM40 38a2.3 2.3 0 1 0 .1 0z',
];

const HINT = 'Join every ink blot with one crossword. You may leave one letter unused.';
/** Steps to wait before telling the race again what it seems to have missed. */
const AGAIN = 20;

const up = (w: string) => w.toUpperCase();
const tilesOf = (b: string): LaidTile[] =>
  page.cells.filter((i) => b[i] !== '.').map((i) => [i, b[i]]);
const idle = () => undefined;

function fault(w: string) {
  if (w.length < SHORTEST) return `${up(w)} is too short.`;
  if (w.length > LONGEST) return `${up(w)} is too long.`;
  return `${up(w)} isn't in the word list.`;
}

/** Whether `w` is a word still being written, which may yet turn out right. */
function underway(w: CrossWord, d: CrosswordDraft) {
  if (w.way !== d.way || d.next < 0 || w.word.length >= LONGEST) return false;
  return page.next(w.cells[w.cells.length - 1], w.way) === d.next && words.begins(w.word);
}

export default function View({ me, seats, result }: ViewProps<typeof game>) {
  const sounds = useMemo(() => raceSounds(me), [me]);
  const run = useRealtime<typeof game>({ sounds, holdMs: 2000 });
  const table = useTable();
  const room = useRoom();
  const s = run.state;
  const mine = me === null ? null : s.p[me];
  const hand = mine?.hand ?? '';
  const ended = over(s) || !!result;
  const going = !run.hold && !run.over && !ended;
  const wait = mine ? Math.max(0, mine.wait - s.t) : 0;
  useAwake(going);

  // The page on screen leads, and the race hears of each change.
  const sent = useRef({ board: mine?.board ?? page.blank, n: mine?.n ?? 0, act: '', at: 0 });
  const [, redraw] = useState(0);
  const asking = !!mine && sent.current.n > mine.n;
  const swapping = asking && sent.current.act !== DRAW;
  const playing = !!mine && going && !wait && !swapping;

  const [miss, setMiss] = useState('');
  const [picking, setPicking] = useState(false);
  const [settled, setSettled] = useState('');
  const [undone, setUndone] = useState<LaidTile[] | null>(null);
  const [order, setOrder] = useState<number[]>([]);

  const send = (board = sent.current.board, act?: string) => {
    if (!mine) return;
    const o = sent.current;
    if (act) {
      o.n = Math.max(o.n, mine.n) + 1;
      o.act = act;
      redraw((k) => k + 1);
    } else if (board === o.board) return;
    o.board = board;
    o.at = s.t;
    run.input([pack(o.board), o.n, o.act]);
  };

  const draft = useCrossword(page, page.blank, hand, {
    words,
    line: false,
    listen: playing && !picking,
    onChange: (tiles) => {
      const b = page.lay(page.blank, tiles);
      setMiss('');
      if (b === sent.current.board) return;
      setUndone(null);
      send(b);
    },
    onEnter: (tiles) => setSettled(page.lay(page.blank, tiles)),
    onMiss: (why) => {
      playSound('nope');
      setMiss(`${why}.`);
    },
  });
  const board = draft.board;

  // A view opened in the middle of a race takes up the page it had.
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current || !mine) return;
    opened.current = true;
    if (laidOn(mine.board)) draft.load(tilesOf(mine.board));
  });

  // Tells the race again when another device dropped what it heard.
  const behind = !!mine && going && !wait && (mine.board !== sent.current.board || asking);
  useEffect(() => {
    const o = sent.current;
    if (!behind || s.t - o.at < AGAIN) return;
    o.at = s.t;
    run.input([pack(o.board), o.n, o.act]);
  });

  const seen = useMemo(() => read(board, s.blots), [board, s.blots]);
  const left = spare({ hand, board });
  const held = draft.onBoard!.held;
  const offer = mine?.next[0] ?? '';
  const ready = playing && !asking;
  const full = hand.length >= MOST;
  const canDraw = ready && !full && !picking;
  const canSwap = ready && !!left;

  const draw = () => {
    if (canDraw) send(undefined, DRAW);
  };
  const swap = (l: string) => {
    setPicking(false);
    setMiss('');
    if (canSwap && left.includes(l)) {
      setUndone(null);
      send(undefined, l);
    }
  };
  const askSwap = () => {
    if (picking) setPicking(false);
    else if (!canSwap) return;
    else if (held >= 0) swap(hand[held]);
    else if (left.length === 1) swap(left);
    else {
      setMiss('');
      setPicking(true);
    }
  };
  if (picking && !canSwap) setPicking(false);

  useKeys(
    playing
      ? (k) => {
          if (k === '+' || k === '=') draw();
          else if (k === '-' || k === '_') askSwap();
          else if (picking && /^[a-zA-Z]$/.test(k)) {
            const l = k.toLowerCase();
            if (left.includes(l)) swap(l);
            else playSound('nope');
          } else return;
          return true;
        }
      : undefined,
  );

  // Escape would take back every letter, which is too much to lose in a race.
  const letGo = useRef(idle);
  letGo.current = () => {
    if (picking) setPicking(false);
    else if (held >= 0) draft.drop(held);
    else setSettled(board);
  };
  useEffect(() => {
    const guard = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      letGo.current();
    };
    addEventListener('keydown', guard, true);
    return () => removeEventListener('keydown', guard, true);
  }, []);
  useKeepFocus(playing && 'play');

  // Letters keep their places in the rack as others come and go.
  const slots = useMemo(() => {
    const out = order.filter((i) => i < hand.length);
    for (let i = 0; i < hand.length; i++) if (!out.includes(i)) out.push(i);
    return out;
  }, [order, hand.length]);
  const rackBox = useRef<HTMLDivElement>(null);
  const shownHand = useRef(hand);
  useLayoutEffect(() => {
    const was = shownHand.current;
    shownHand.current = hand;
    if (was === hand) return;
    const els = rackBox.current?.querySelectorAll('.z-letter') ?? [];
    els.forEach((el, k) => {
      const i = slots[k];
      for (const a of el.getAnimations()) {
        if (was[i] === hand[i]) a.cancel();
        else a.effect?.updateTiming({ delay: 0 });
      }
    });
  }, [hand, slots]);

  const rack: Spelling = {
    ...draft,
    order: slots,
    add: (i) => (picking ? swap(hand[i]) : draft.add(i)),
    drop: (i) => !picking && draft.drop(i),
  };
  const tools: CrosswordDraft = {
    ...draft,
    shuffle: () => {
      const next = slots.slice();
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      playSound('shuffle', { force: 0.6 });
      setOrder(next);
    },
    clear: () => {
      const was = draft.laid;
      draft.clear();
      setUndone(was);
    },
  };

  const wrong = seen.wrong.filter((w) => settled === board || !underway(w, draft));
  const writing = seen.wrong.length > wrong.length;

  // Once the race is over, or for those watching, any page can be seen.
  const verdict = result ?? outcome(s);
  const leader = s.p.reduce(
    (a, p, i) => (p.got * 100 + p.used > s.p[a].got * 100 + s.p[a].used ? i : a),
    0,
  );
  const [chosen, setChosen] = useState<number | null>(null);
  const looking = ended || !mine;
  const shown = looking
    ? (chosen ?? (ended ? (verdict?.winners[0] ?? me ?? leader) : leader))
    : me!;
  const theirs = s.p[shown].board;
  const [box, size] = useFit(room.height, SIZE, ended && !!mine);

  const cell = (i: number, l: string): Cell | undefined => {
    if (!s.blots.includes(i)) return l ? { tone: 'accent' } : undefined;
    if (!l)
      return {
        label: 'ink blot',
        content: <Figure layers={BLOT} turn={(i * 70) % 360} still />,
        className: 'iw-spot',
      };
    const bad = !looking && wrong.some((w) => w.cells.includes(i));
    return { label: 'on an ink blot', tone: bad ? 'bad' : 'ink' };
  };

  const rest = hand.length - seen.used;
  let hint: string;
  if (ended) {
    const w = verdict?.winners ?? [];
    if (!over(s)) hint = 'The race ended early.';
    else if (s.won.length > 1) hint = 'A tie at the finish!';
    else if (s.won.length) hint = `${table.say(s.won[0], 'finish', 'finishes')} first!`;
    else if (w.length === 1) hint = `Time's up. ${table.say(w[0], 'win', 'wins')}.`;
    else hint = "Time's up. It's a draw.";
  } else if (!mine) hint = 'Watching the race.';
  else if (wait) hint = 'Your letters are paused.';
  else if (picking) hint = `Pick a letter to swap for ${up(offer)}.`;
  else if (miss) hint = miss;
  else if (undone) hint = 'Page cleared.';
  else if (wrong.length) hint = fault(wrong[0].word);
  else if (held >= 0) hint = `Tap a square for ${up(hand[held])}, or swap it.`;
  else if (!draft.laid.length) hint = 'Tap a square, then add letters.';
  else if (writing || seen.loose.length) hint = 'Finish that word.';
  else if (!seen.joined) hint = 'Join it all into one crossword.';
  else if (seen.whole && rest > SPARE)
    hint = `Use ${rest - SPARE} more ${rest - SPARE === 1 ? 'letter' : 'letters'} to finish.`;
  else if (seen.whole) hint = 'Every blot is joined!';
  else if (left.length <= SPARE) hint = 'Rearrange, or draw to reach further.';
  else hint = 'Tap a placed letter to lift it.';

  const total = s.end / RATE;
  const clockLeft = Math.max(0, Math.ceil((s.end - s.t) / RATE));
  const clock: CountdownClock = {
    count: 0,
    left: clockLeft,
    gone: total - clockLeft,
    total,
    running: going,
    over: ended,
    start: idle,
    pause: idle,
    reset: idle,
  };

  const seconds = Math.ceil(wait / RATE);
  const timer = (
    <Countdown
      className="iw-clock"
      clock={clock}
      label="Time left"
      middle={
        <Status className="iw-status" done={ended}>
          {hint}
        </Status>
      }
    >
      {!looking && (
        <span className="iw-tools">
          <CrosswordTool draft={tools} tool="shuffle" disabled={!playing || picking} />
          {undone ? (
            <Button
              className="z-cross-tool"
              aria-label="Put letters back"
              title="Put letters back"
              disabled={!playing}
              onClick={() => draft.load(undone)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
              </svg>
            </Button>
          ) : (
            <CrosswordTool draft={tools} tool="clear" />
          )}
        </span>
      )}
    </Countdown>
  );

  return (
    <Board accent="sky" width={1100} fill={false} className="inkwander">
      <Seats
        compact
        label="Ink blots joined"
        turn={ended ? (verdict?.winners ?? []) : []}
        goal={s.blots.length}
        scores={s.p.map((p, i) => (i === me && !ended ? seen.got : p.got))}
        notes={s.p.map((p, i) => {
          if (!ended && s.t < p.wait) return 'Swapping';
          const n = i === me && !ended ? rest : p.hand.length - p.used;
          return `${n} left`;
        })}
      />
      <Beside
        width={440}
        side={
          <>
            {timer}
            {looking ? (
              <Choice
                label="Pages"
                value={shown}
                onChange={setChosen}
                options={s.p.map((_, i) => ({ value: i, label: table.name(i) }))}
              />
            ) : (
              <>
                <div ref={rackBox} className="iw-rack" data-picking={picking || undefined}>
                  <LetterRack spelling={rack} disabled={!playing} />
                </div>
                <div className="iw-well">
                  <div className="iw-offer" role="img" aria-label={`Next letter: ${up(offer)}`}>
                    <small>Next</small>
                    <b key={`${mine!.n}${offer}`}>{up(offer)}</b>
                  </div>
                  {wait ? (
                    <div className="iw-wait" role="timer" aria-label="Wait after swapping">
                      <span>
                        Swapping <b>{seconds}s</b>
                      </span>
                      <Meter
                        label="Wait"
                        value={wait}
                        max={PAUSE * RATE}
                        bar
                        hideLabel
                        tone="hold"
                      />
                    </div>
                  ) : picking ? (
                    <Button className="iw-act" onClick={() => setPicking(false)}>
                      Cancel
                    </Button>
                  ) : (
                    <>
                      <Button
                        className="iw-act"
                        disabled={!canDraw}
                        aria-label={full ? 'Draw, rack full' : `Draw ${up(offer)}`}
                        onClick={draw}
                      >
                        <span>Draw</span>
                        <small>{full ? 'Rack full' : 'Adds a letter'}</small>
                      </Button>
                      <Button
                        className="iw-act"
                        disabled={!canSwap}
                        aria-label={`Swap for ${up(offer)}, ${PAUSE} second wait`}
                        onClick={askSwap}
                      >
                        <span>Swap{held >= 0 ? ` ${up(hand[held])}` : ''}</span>
                        <small>Wait {PAUSE}s</small>
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </>
        }
      >
        <div ref={box} className="z-arena" data-live={(!!mine && going) || undefined}>
          <div className="z-arena-box iw-page" data-wait={(wait && !ended) || undefined}>
            {looking ? (
              <CrosswordBoard
                crossword={page}
                board={theirs}
                cell={cell}
                maxCell={size}
                label={`${table.whose(shown)} page`}
              />
            ) : (
              <CrosswordBoard
                draft={draft}
                cell={cell}
                wrong={wrong}
                maxCell={size}
                label="Your page"
              />
            )}
            {!ended && <Hold hold={run.hold} me={me} seats={seats} hint={HINT} start={run.start} />}
          </div>
        </div>
      </Beside>
    </Board>
  );
}
