import { useMemo } from 'react';
import {
  Board,
  Button,
  Chessboard,
  ChessPiece,
  Controls,
  chessCell,
  chessPosition,
  DIFFICULTY,
  defineGame,
  Meter,
  type Strength,
  Text,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useSend,
  useSound,
  type ViewProps,
} from 'zolvery';
import {
  canHint,
  distinctDays,
  endsOf,
  forDay,
  hint,
  outcome,
  play,
  quit,
  type View as Seen,
  shownLine,
  sideOf,
  TRIES,
  view,
} from './rules';
import { guess, load, puzzles } from './supply';
import './style.css';

export { puzzles };

export const game = defineGame({
  name: 'Checkmate in Two',
  description: 'Find the one chess move that forces checkmate on your next turn.',
  settings: { level: DIFFICULTY },
  daily: {
    optional: true,
    attempts: 1,
    distinct: distinctDays(puzzles),
    content: ({ day }) => forDay(puzzles, day),
  },
  setup: ({ content, settings, random }) =>
    load(content ?? puzzles.pick((settings.level as Strength) ?? 'medium', random)),
  moves: {
    play: (s, name: string) => play(s, name),
    hint: (s) => hint(s),
    quit: (s) => quit(s),
  },
  view,
  end: outcome,
  bot: (v, { random }) => ['play', guess(v, (moves) => random.pick(moves))],
  boards: {
    today: {
      title: 'Fewest tries',
      period: 'day',
      order: 'asc',
      keep: 'first',
      when: (_, f) => f.daily && f.won,
      score: (s) => s.spent + 1,
      tiebreak: 'time',
    },
  },
});

const COLORS = ['White', 'Black'];
const triesLeft = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'} left`;

interface Frame {
  /** 0 lands at once. */
  seat: number;
  /** How many moves of the line are on the board. */
  at: number;
  miss?: string;
  back?: string;
}

/** The moments to show after the latest move. */
function framesOf(v: Seen): { key: string; frames: Frame[] } {
  const n = v.played.length;
  const lost = v.end === 'out' || v.end === 'quit';
  const frames: Frame[] = [];
  if (v.miss) frames.push({ seat: 0, at: n, miss: v.miss }, { seat: 1, at: n, back: v.miss });
  else if (n === 2 && !lost) frames.push({ seat: 0, at: 1 }, { seat: 1, at: 2 });
  else if (n === 3) frames.push({ seat: 0, at: 3 });
  if (lost) for (let i = n + 1; i <= 3; i++) frames.push({ seat: 1, at: i });
  return { key: `${n}:${v.missed.length}:${lost}`, frames };
}

/** Every position along a line, with the notation of the move that led there. */
function replay(fen: string, line: readonly string[]) {
  const pos = chessPosition(fen);
  const out = [{ fen: pos.fen(), said: '' }];
  for (const m of line) {
    const said = pos.notation(m);
    pos.play(m);
    out.push({ fen: pos.fen(), said });
  }
  return out;
}

export default function View({ state: v, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const side = sideOf(v.fen);
  const me = COLORS[side];
  const them = COLORS[1 - side];
  const line = shownLine(v);
  const joined = line.join(' ');
  const steps = useMemo(() => replay(v.fen, joined ? joined.split(' ') : []), [v.fen, joined]);

  const { key, frames } = framesOf(v);
  const pace = usePace(frames, key, 650);
  const frame: Frame = frames[pace.shown - 1] ?? { seat: 0, at: v.played.length };
  const before = steps[frame.at].fen;
  const fen = useMemo(() => {
    if (!frame.miss) return before;
    const pos = chessPosition(before);
    pos.play(frame.miss);
    return pos.fen();
  }, [before, frame.miss]);
  const pos = useMemo(() => chessPosition(fen), [fen]);
  const tried = v.missed.join(' ');
  const moves = useMemo(
    () => pos.moves().filter((m) => !tried.split(' ').includes(m.name)),
    [pos, tried],
  );

  const send = useSend();
  const [asking, setAsking] = useDraft<'hint' | 'quit' | null>(null);
  useKeys(
    asking
      ? (k) => {
          if (k !== 'Escape') return;
          setAsking(null);
          return true;
        }
      : undefined,
  );
  useSound(v.miss ? v.spent : 0, (was, now) => (now > was && !v.end ? 'bad' : null));

  const live = myTurn && !result && !v.end;
  const ready = live && !pace.busy;
  const lost = v.end === 'out' || v.end === 'quit';
  const over = frame.at === 3;
  const left = TRIES - v.spent;
  useKeepFocus(ready && seq);

  const marks: Record<number, { tone?: 'bad' | 'good' | 'hold'; label: string }> = {};
  if (frame.miss)
    for (const i of endsOf(frame.miss)) marks[i] = { tone: 'bad', label: 'wrong move' };
  else if (ready && v.hint) marks[chessCell(v.hint)] = { tone: 'hold', label: 'hint' };
  else if ((frame.at === 1 || over) && !lost)
    marks[endsOf(line[frame.at - 1])[1]] = { tone: 'good', label: 'right move' };

  const last = frame.at ? line[frame.at - 1] : v.lead;
  const path = frame.miss ?? (frame.back ? frame.back.slice(2, 4) + frame.back.slice(0, 2) : null);

  let title = `${me} to move`;
  let goal = v.played.length ? 'Now checkmate' : 'Checkmate in two moves';
  if (over) {
    title = 'Checkmate';
    goal = lost ? 'That was the solution' : 'Solved';
  } else if (lost && !frame.miss) {
    title = 'The solution';
    goal = v.end === 'out' ? 'Out of tries' : 'You gave up';
  }

  let status: string;
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (frame.miss) {
    tone = 'bad';
    status = v.played.length ? "That isn't checkmate." : "That doesn't force checkmate.";
  } else if (over) {
    const said = steps.slice(1).map((s) => s.said);
    status = `1. ${said[0]} ${said[1]} 2. ${said[2]}`;
    if (!lost) tone = 'good';
  } else if (lost)
    status = frame.at > v.played.length ? steps[frame.at].said : 'Watch the solution.';
  else if (frame.at === 1) {
    tone = 'good';
    status = `Right! ${them} is replying…`;
  } else if (asking === 'hint') {
    tone = 'hold';
    status = 'Spend a try to see which piece moves?';
  } else if (asking === 'quit') {
    tone = 'hold';
    status = 'Give up and see the solution?';
  } else if (v.miss) {
    tone = 'bad';
    status = `Not that one. ${triesLeft(left)}.`;
  } else if (v.hint) {
    status = `Move the ${pos.piece(chessCell(v.hint))?.kind} on ${v.hint}.`;
  } else if (frame.at === 2) {
    tone = 'good';
    status = `${them} played ${steps[2].said}. Finish it.`;
  } else
    status = pos.inCheck()
      ? "You're in check. Find the winning move."
      : 'Only one first move works.';

  return (
    <Board accent="sky" width={460} className="checkmate-in-two">
      <header className="cm-head">
        <span className="cm-side">
          <ChessPiece kind="king" side={side} />
        </span>
        <div className="cm-goal">
          <Text look="title" align="start" lines={1}>
            {title}
          </Text>
          <Text look="quiet" align="start" lines={1}>
            {goal}
          </Text>
        </div>
        <div className="cm-tries">
          <Text look="label">Tries</Text>
          <Meter
            label="Tries left"
            value={v.end === 'quit' ? 0 : left}
            max={TRIES}
            tone="accent"
            hideLabel
          />
        </div>
      </header>

      <Chessboard
        fen={fen}
        flip={side === 1}
        maxCell={52}
        last={frame.miss ? null : last}
        path={path}
        moves={moves}
        marks={marks}
        onMove={ready && !asking ? (m) => send(() => move('play', m.name)) : undefined}
      />

      <Controls status={status} tone={tone}>
        {live &&
          (asking ? (
            <>
              <ToolButton onClick={() => setAsking(null)}>Keep trying</ToolButton>
              <Button primary onClick={() => send(() => move(asking))}>
                {asking === 'hint' ? 'Use hint' : 'Show solution'}
              </Button>
            </>
          ) : (
            <>
              <ToolButton tool="skip" disabled={!ready} onClick={() => setAsking('quit')}>
                Give up
              </ToolButton>
              <ToolButton
                tool="hint"
                disabled={!ready || !canHint(v)}
                onClick={() => setAsking('hint')}
              />
            </>
          ))}
      </Controls>
    </Board>
  );
}
