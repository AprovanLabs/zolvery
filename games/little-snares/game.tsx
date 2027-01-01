import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  Heading,
  Meter,
  type Outcome,
  SceneView,
  Text,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useReveal,
  useSend,
  type ViewProps,
} from 'zolvery';
import { ACCENT, sceneOf } from './art';
import { aimed, calm, EditView, FieldView, Icon, lengthOf, stepsOf } from './field';
import { type game as Game, RATINGS, type Seen, type Shown } from './rules';
import {
  CELLS,
  countOf,
  type Field,
  isBoard,
  isImp,
  LEAST,
  MOST,
  MOST_IMPS,
  PIECES,
  packWay,
  readField,
  replay,
  shapeProblem,
  solve,
  solvedAt,
  targets,
  unpackWay,
} from './snare';
import { COPY, extrasIn, goalOf, isCopy, kitFor, moves, NAMES, titleOf } from './week';
import './style.css';

export { game } from './rules';

type Props = ViewProps<typeof Game>;
type Send = (go: () => Promise<Outcome>) => void;

/** Positions the view searches before it gives up. */
const ROOM = 40000;

const about = (ch: string) => `${PIECES[ch].name}: ${PIECES[ch].does}`;

export default function View({ state: s, move, myTurn }: Props) {
  const [error, setError] = useState<string | null>(null);
  const gate = useSend((o) => setError(o.ok ? null : o.reason));
  const send: Send = (go) => {
    if (myTurn) gate(go);
  };
  useKeepFocus(`${s.phase}${s.at}`);
  if (s.phase === 'build') return <Builder s={s} move={move} send={send} error={error} />;
  if (s.phase === 'done')
    return (
      <Screen>
        <Finished s={s} />
      </Screen>
    );
  return (
    <Screen key={s.at}>
      <Round s={s} r={s.rounds[s.at]} move={move} send={send} error={error} />
    </Screen>
  );
}

/** Each screen lays itself out afresh. */
const Screen = ({ children }: { children: ReactNode }) => (
  <Board width={480} accent={ACCENT} className="ls">
    {children}
  </Board>
);

/** The moves made so far on one board. */
function usePlay(f: Field, limit: number, key: string) {
  const [kept, keep] = useDraft('', key, 'moves');
  const way = useMemo(() => {
    const w = unpackWay(kept) ?? [];
    return w.length <= limit && replay(f, w) ? w : [];
  }, [f, kept, limit]);
  const steps = useMemo(() => stepsOf(f, way), [f, way]);
  const last = steps[steps.length - 1];
  const pos = last ? last.to : f.start;
  const won = solvedAt(f, pos);
  const left = limit - way.length;
  const open = won || left <= 0 ? [] : targets(f, pos);
  const [fresh, setFresh] = useState(false);
  const [aim, setAim] = useState<number | null>(null);
  const [said, say] = useState('');
  const [hint, setHint] = useState(-1);

  const go = (w: number[], animate = false) => {
    keep(packWay(w));
    setFresh(animate);
    setAim(null);
    setHint(-1);
    say('');
  };
  const press = (i: number) => {
    if (open.includes(i)) return go([...way, i], true);
    if (won || left <= 0) return;
    const k = pos.imps.indexOf(i);
    const g = f.board[i];
    const ch =
      k >= 0 ? (f.shy[k] ? 'S' : 'I') : i === pos.wisp ? 'W' : isImp(g) || g === 'W' ? '.' : g;
    if (k >= 0 && g === 'o') say('Caught! A trapped imp stays put and blocks the way.');
    else say(ch === '.' ? 'The wisp glides in straight lines. Pick a shaded square.' : about(ch));
  };
  const drag = (from: number, to: number, done: boolean) => {
    if (from !== pos.wisp) return;
    const t = aimed(from, to, open);
    if (!done) return setAim(t < 0 ? null : t);
    setAim(null);
    if (t >= 0) go([...way, t], true);
  };
  const undo = () => way.length && !won && go(way.slice(0, -1));
  const reset = () => way.length && !won && go([]);
  const help = () => {
    for (let n = way.length; n >= 0; n--) {
      const at = n ? steps[n - 1].to : f.start;
      const found = solve(f, at, limit - n, ROOM);
      if (found.unsure) return say('This one is hard to see from here. Try starting over.');
      if (!found.way) continue;
      go(way.slice(0, n));
      setHint(found.way[0]);
      say(
        n < way.length
          ? 'Took back a wrong turn. Glide to the ringed square.'
          : 'Glide to the ringed square.',
      );
      return;
    }
  };
  useKeys((k) => {
    if (k === 'Backspace' || k === 'u' || k === 'z') {
      undo();
      return true;
    }
  });

  const preview =
    aim !== null && open.includes(aim) ? stepsOf({ ...f, start: pos }, [aim])[0] : undefined;
  const board = (
    <FieldView
      f={f}
      pos={pos}
      step={fresh ? last : undefined}
      last={last}
      before={steps[steps.length - 2]}
      turn={`${way.length}:${kept}`}
      open={open}
      preview={preview}
      hint={hint}
      onCell={press}
      onAim={setAim}
      onDrag={drag}
    />
  );
  const took = last && !calm() ? lengthOf(f, last, steps[steps.length - 2]) : 0;
  return { way, pos, won, left, last, took, said, board, undo, reset, help };
}

function MovesLeft({ left, limit }: { left: number; limit: number }) {
  return (
    <div className="ls-meter">
      <Meter label="Moves left" value={left} max={limit} />
    </div>
  );
}

/** What each special piece on a board does, and one quiet way onward. */
function Foot({ board, children }: { board: string; children?: ReactNode }) {
  const extras = extrasIn(board);
  if (!extras.length && !children) return null;
  return (
    <div className="ls-foot">
      {extras.length > 0 && (
        <ul className="ls-legend">
          {extras.map((ch) => (
            <li key={ch}>
              <Icon ch={ch} />
              <span>
                <b>{PIECES[ch].name}.</b> {PIECES[ch].does}
              </span>
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

const OUT = 'Out of moves. Undo one or start over.';

/** Plays a finished round's moves back. */
function useWatch(f: Field, way: string, auto: boolean) {
  const steps = useMemo(() => stepsOf(f, unpackWay(way) ?? []), [f, way]);
  const [again, setAgain] = useState(0);
  const run = again + (auto && !calm() ? 1 : 0);
  const shown = useReveal(steps.length, `${way}:${run}`, 800, run ? 0 : steps.length);
  const last = steps[shown - 1];
  return {
    shown,
    busy: shown < steps.length,
    again: () => setAgain((n) => n + 1),
    board: (
      <FieldView
        f={f}
        pos={last ? last.to : f.start}
        step={run ? last : undefined}
        last={last}
        before={steps[shown - 2]}
        turn={`w${run}:${shown}`}
      />
    ),
  };
}

interface Part {
  s: Seen;
  move: Props['move'];
  send: Send;
  error: string | null;
}

function Round({ s, r, move, send, error }: Part & { r: Shown }) {
  const f = useMemo(() => readField(r.board), [r.board]);
  const play = usePlay(f, r.limit, `${s.at}${r.board}`);
  const [asking, ask] = useState(false);
  const over = s.phase === 'rate';
  const latest = useRef({ send, move });
  latest.current = { send, move };

  const packed = packWay(play.way);
  const wait = play.took ? play.took + 350 : 0;
  useEffect(() => {
    if (!play.won || over) return;
    const t = setTimeout(
      () => latest.current.send(() => latest.current.move('solve', packed)),
      wait,
    );
    return () => clearTimeout(t);
  }, [play.won, over, packed, wait]);

  const kicker = s.challenge
    ? 'Shared puzzle'
    : `Puzzle ${s.at + 1} of ${s.rounds.length}${r.example && s.daily ? ' · Example' : ''}`;
  const watch = useWatch(f, r.way, over && !r.used);
  const question = s.challenge ? '' : ' How was this puzzle?';

  const status = over
    ? r.used
      ? `Solved in ${moves(r.used)}!${question}`
      : `Here’s one way to solve it.${question}`
    : play.won
      ? 'Caught!'
      : asking
        ? 'Give up and see the solution?'
        : play.said ||
          (play.left === 0
            ? OUT
            : play.way.length
              ? play.last?.trace.runs.length
                ? goalOf(r.board, r.limit)
                : 'No imp moved.'
              : `${goalOf(r.board, r.limit)} Tap a shaded square to glide.`);
  const tone = over
    ? r.used
      ? 'good'
      : undefined
    : play.won
      ? 'good'
      : asking
        ? 'hold'
        : play.left === 0
          ? 'bad'
          : undefined;
  return (
    <>
      <Heading kicker={kicker}>{r.title}</Heading>
      <MovesLeft left={!over ? play.left : r.limit - (r.used || watch.shown)} limit={r.limit} />
      {over ? watch.board : play.board}
      <Controls
        status={status}
        error={error}
        tone={tone}
        className={over && !s.challenge ? 'ls-rate' : undefined}
      >
        {over ? (
          s.challenge ? (
            <Button primary onClick={() => send(() => move('close'))}>
              Done
            </Button>
          ) : (
            RATINGS.map((label, i) => (
              <ToolButton key={label} onClick={() => send(() => move('rate', i + 1))}>
                {label}
              </ToolButton>
            ))
          )
        ) : asking ? (
          <>
            <ToolButton onClick={() => ask(false)}>Keep trying</ToolButton>
            <Button primary onClick={() => send(() => move('quit'))}>
              Show solution
            </Button>
          </>
        ) : (
          <>
            <ToolButton tool="undo" onClick={play.undo} disabled={!play.way.length || play.won} />
            <ToolButton tool="reset" onClick={play.reset} disabled={!play.way.length || play.won}>
              Reset
            </ToolButton>
            <ToolButton tool="skip" onClick={() => ask(true)} disabled={play.won}>
              Give up
            </ToolButton>
            {play.won && error ? (
              <Button primary onClick={() => send(() => move('solve', packed))}>
                Continue
              </Button>
            ) : (
              <ToolButton tool="hint" onClick={play.help} disabled={play.won} />
            )}
          </>
        )}
      </Controls>
      <Foot board={r.board}>
        {over ? (
          <button type="button" className="ls-quiet" onClick={watch.again} disabled={watch.busy}>
            Watch again
          </button>
        ) : (
          !s.challenge && (
            <button
              type="button"
              className="ls-quiet"
              disabled={play.won}
              onClick={() => send(() => move('build'))}
            >
              Skip ahead and build my own
            </button>
          )
        )}
      </Foot>
    </>
  );
}

// Building

const START = '......' + '.I....' + '......' + '...o..' + '.W....' + '......';
const EMPTY = '.'.repeat(CELLS);

const put = (b: string, i: number, ch: string) => b.slice(0, i) + ch + b.slice(i + 1);
const impsOn = (b: string) => countOf(b, 'I') + countOf(b, 'S');

/** How many more of a piece fit on the board. */
function spare(b: string, ch: string, kit: Record<string, number>) {
  const n = kit[ch] - countOf(b, ch);
  return isImp(ch) ? Math.min(n, MOST_IMPS - impsOn(b)) : n;
}

/** What the solver makes of a board being built. */
function assess(b: string, kit: Record<string, number>, taken: string[]) {
  const why = shapeProblem(b, kit);
  if (why) return { ok: false, best: 0, text: why };
  if (isCopy(b, taken)) return { ok: false, best: 0, text: COPY };
  const f = readField(b);
  const { way, unsure } = solve(f, f.start, MOST, ROOM);
  if (unsure) return { ok: true, best: 0, text: 'A deep one. Solve it in 12 moves or fewer.' };
  if (!way)
    return {
      ok: false,
      best: 0,
      text: `No way to catch ${f.start.imps.length === 1 ? 'the imp' : 'both imps'} within ${MOST} moves. Try moving a snare.`,
    };
  if (way.length < LEAST)
    return {
      ok: false,
      best: way.length,
      text: `Too easy: solved in ${moves(way.length)}. Make it take at least ${LEAST}.`,
    };
  const feel =
    way.length <= 4 ? 'A gentle one.' : way.length <= 6 ? 'Nicely tricky.' : 'A tough one.';
  return { ok: true, best: way.length, text: `Solvable in ${moves(way.length)}. ${feel}` };
}

function Builder({ s, move, send, error }: Part) {
  const kit = useMemo(() => kitFor(s.extras), [s.extras]);
  const kinds = Object.keys(kit);
  const [kept, keep] = useDraft(START, s.week, 'board');
  const board = isBoard(kept) ? kept : START;
  const [past, setPast] = useState<string[]>([]);
  const [tool, setTool] = useState('#');
  const [said, say] = useState('');
  const [held, hold] = useState(-1);
  const [testing, test] = useState(false);
  const [leaving, leave] = useState(false);
  const taken = s.taken.join();
  const verdict = useMemo(
    () => assess(board, kit, taken ? taken.split(',') : []),
    [board, kit, taken],
  );

  const change = (b: string) => {
    say('');
    leave(false);
    if (b === board) return;
    setPast([...past.slice(-40), board]);
    keep(b);
  };
  const undo = () => {
    if (!past.length) return;
    keep(past[past.length - 1]);
    setPast(past.slice(0, -1));
    say('');
  };
  const press = (i: number) => {
    const here = board[i];
    if (here === tool)
      return tool === 'W'
        ? say('Drag the wisp, or tap where it should go.')
        : change(put(board, i, '.'));
    const rest = put(board, i, '.');
    if (tool === 'W') return change(put(rest.replace('W', '.'), i, 'W'));
    if (spare(rest, tool, kit) > 0) return change(put(rest, i, tool));
    say(
      isImp(tool)
        ? `A puzzle holds ${MOST_IMPS} imps at most. Drag one to move it, or tap it to remove it.`
        : `All ${kit[tool]} ${PIECES[tool].many} are placed. Drag one to move it, or tap it to remove it.`,
    );
  };
  const drag = (from: number, to: number, done: boolean) => {
    if (board[from] === '.') return;
    if (!done) return hold(to);
    hold(-1);
    if (from !== to) change(put(put(board, from, board[to]), to, board[from]));
  };
  const clear = (i: number) => change(put(board, i, '.'));
  const pick = (ch: string) => {
    setTool(ch);
    say('');
    leave(false);
  };
  useKeys(
    testing
      ? undefined
      : (k) => {
          const n = Number(k);
          if (n >= 1 && n <= kinds.length) {
            pick(kinds[n - 1]);
            return true;
          }
          if (k === 'u' || k === 'z') {
            undo();
            return true;
          }
        },
  );

  if (testing)
    return (
      <Screen key="trial">
        <Trial
          s={s}
          board={board}
          best={verdict.best}
          move={move}
          send={send}
          error={error}
          back={() => test(false)}
        />
      </Screen>
    );

  return (
    <Screen key="edit">
      <Heading kicker={s.week}>Build your own</Heading>
      <EditView
        board={board}
        held={held}
        onCell={press}
        onDrag={drag}
        onAlt={clear}
        onKey={(k, i) => {
          if (k !== 'Backspace' && k !== 'Delete') return;
          clear(i);
          return true;
        }}
      />
      <fieldset className="ls-kit" aria-label="Pieces">
        {kinds.map((ch) => {
          const n = spare(board, ch, kit);
          return (
            <button
              key={ch}
              type="button"
              aria-pressed={tool === ch}
              aria-label={ch === 'W' ? 'Wisp' : `${PIECES[ch].name}, ${n} left`}
              title={PIECES[ch].does}
              data-spent={(ch !== 'W' && n === 0) || undefined}
              onClick={() => pick(ch)}
            >
              <Icon ch={ch} />
              <span>{PIECES[ch].name}</span>
              {ch !== 'W' && <i>{n}</i>}
            </button>
          );
        })}
      </fieldset>
      <p className="ls-about" aria-live="polite">
        <span>
          {said || (
            <>
              <b>{PIECES[tool].name}.</b> {PIECES[tool].does}
            </>
          )}
        </span>
      </p>
      <Controls
        status={leaving ? 'Finish without a puzzle of your own?' : verdict.text}
        tone={leaving ? 'hold' : verdict.ok ? 'good' : undefined}
        error={error}
      >
        {leaving ? (
          <>
            <ToolButton onClick={() => leave(false)}>Keep building</ToolButton>
            <Button primary onClick={() => send(() => move('finish'))}>
              Finish
            </Button>
          </>
        ) : (
          <>
            <ToolButton tool="undo" onClick={undo} disabled={!past.length} />
            <ToolButton tool="clear" onClick={() => change(EMPTY)} disabled={board === EMPTY} />
            <ToolButton tool="skip" onClick={() => leave(true)} />
            <Button primary disabled={!verdict.ok} onClick={() => test(true)}>
              Try it
            </Button>
          </>
        )}
      </Controls>
    </Screen>
  );
}

function Trial({
  s,
  board,
  best,
  move,
  send,
  error,
  back,
}: Part & { board: string; best: number; back: () => void }) {
  const f = useMemo(() => readField(board), [board]);
  const limit = best || MOST;
  const play = usePlay(f, limit, `t${board}`);
  const [name, setName] = useDraft(0, board, 'name');
  const status = play.won
    ? s.daily
      ? 'It works! Ready to enter.'
      : 'It works!'
    : play.said || (play.left === 0 ? OUT : `Prove it can be done. ${goalOf(board, limit)}`);
  return (
    <>
      <Heading kicker="Your puzzle">
        {play.won ? titleOf(board, name) : 'Solve it to enter'}
      </Heading>
      <MovesLeft left={play.left} limit={limit} />
      {play.board}
      <Controls
        status={status}
        error={error}
        tone={play.won ? 'good' : play.left === 0 ? 'bad' : undefined}
      >
        {play.won ? (
          <>
            <ToolButton tool="notes" onClick={back}>
              Edit
            </ToolButton>
            <ToolButton tool="reset" onClick={() => setName((name + 1) % NAMES)}>
              New name
            </ToolButton>
            <Button
              primary
              onClick={() => send(() => move('enter', { board, way: packWay(play.way), name }))}
            >
              {s.daily ? 'Enter puzzle' : 'Finish'}
            </Button>
          </>
        ) : (
          <>
            <ToolButton tool="undo" onClick={play.undo} disabled={!play.way.length} />
            <ToolButton tool="reset" onClick={play.reset} disabled={!play.way.length}>
              Reset
            </ToolButton>
            <ToolButton tool="notes" onClick={back}>
              Edit
            </ToolButton>
          </>
        )}
      </Controls>
    </>
  );
}

function Finished({ s }: { s: Seen }) {
  const scene = useMemo(() => (s.entry ? sceneOf(s.entry.board, s.entry.title) : null), [s.entry]);
  const played = s.rounds.filter((r) => r.used !== null);
  if (s.challenge) {
    const r = s.rounds[0];
    if (!r) return <Heading>This puzzle can’t be played</Heading>;
    return (
      <>
        <Heading kicker="Shared puzzle">{r.title}</Heading>
        <div className="ls-thumb">
          <SceneView scene={sceneOf(r.board, r.title)} />
        </div>
      </>
    );
  }
  return (
    <>
      {s.entry && scene ? (
        <div className="ls-done">
          <div className="ls-thumb">
            <SceneView scene={scene} />
          </div>
          <div>
            <Text look="label" align="start">
              {s.daily ? 'Your puzzle' : 'Your practice puzzle'}
            </Text>
            <Text look="title" align="start">
              {s.entry.title}
            </Text>
            <Text look="quiet" align="start">
              {goalOf(s.entry.board, s.entry.limit)}
            </Text>
          </div>
        </div>
      ) : (
        <Heading kicker={s.week}>That’s all for now</Heading>
      )}
      {played.length > 0 && (
        <ul className="ls-tally">
          {played.map((r, i) => (
            <li key={i}>
              <span>{r.title}</span>
              <span>{r.used ? `Solved in ${r.used}` : 'Gave up'}</span>
              <b>{r.rating ? RATINGS[r.rating - 1] : ''}</b>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
