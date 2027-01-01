import { useRef } from 'react';
import {
  Board,
  defineGame,
  Seats,
  Status,
  seatColor,
  useDraft,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { BowlingAlley } from './alley';
import { choose, suggest } from './bot';
import { Card } from './card';
import { count, FULL, type Throw, toThrow } from './lane';
import { bowl, type Play, rollsAt, start, totals, winners } from './match';
import { frames, nextBall, total } from './score';
import { makeShow } from './show';
import './style.css';

export const game = defineGame({
  name: 'Bowling',
  description: 'Hook the ball into the pocket and string strikes together.',
  seats: [1, 4],
  settings: {
    frames: {
      type: 'choice',
      label: 'Frames',
      default: '5',
      options: [
        { value: '3', label: '3 frames' },
        { value: '5', label: '5 frames' },
        { value: '10', label: '10 frames' },
      ],
    },
  },
  setup: ({ seats, settings, random }) => start(seats, Number(settings.frames) || 5, random),
  turn: (s) => s.turn,
  moves: {
    bowl(s, t: Throw, { random }) {
      bowl(s, t, random);
    },
  },
  end: (s) => {
    if (!s.over) return null;
    if (s.rolls.length > 1) return { winners: winners(s) };
    return { winners: [0], label: `Bowled ${totals(s)[0]}` };
  },
  bot: (s, { strength, random }) => ['bowl', choose(s.rack, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const OPENING = toThrow(16, 16, -40, 60);
const pins = (n: number) => (n === 1 ? '1 pin' : `${n} pins`);

function callOf(p: Play) {
  if (p.call === 'strike')
    return p.streak === 2
      ? 'Double!'
      : p.streak === 3
        ? 'Turkey!'
        : p.streak > 3
          ? `${p.streak} in a row!`
          : 'Strike!';
  if (p.call === 'spare') return 'Spare!';
  if (p.call === 'gutter') return 'Gutter ball';
  if (p.call === 'miss') return 'Missed';
  if (p.call === 'split') return 'Split';
  return pins(p.knocked);
}

/** Where the aim starts: near the pins left, but not quite on them. */
function opening(rack: number, seed: number, kept: Throw | undefined): Throw {
  if (rack === FULL) return kept ?? OPENING;
  const t = suggest(rack, 0, kept?.power ?? 60);
  const off = (seed % 2 ? 1 : -1) * 14;
  const to = Math.abs(t.to / 10 + off) > 50 ? t.to / 10 - off : t.to / 10 + off;
  return toThrow(t.at / 10, to, 0, t.power);
}

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const show = useReplay(state.replays, makeShow, { lead: 0.8 });
  const { play, clip } = show;
  const live = table.active && !show.busy;
  const solo = state.rolls.length === 1;
  const done = !!result && !show.busy;

  const told = !!clip && show.t >= clip.reveal;
  const rolls = play ? rollsAt(state, play, told) : state.rolls;
  const seat = play ? play.seat : state.turn;
  const sums = rolls.map((r) => total(r, state.frames));

  // Each player picks up where their last opening ball left off.
  const kept = useRef<Record<number, Throw>>({});
  const prior = state.replays.recent.findLast((p) => p.seat === state.turn && p.rack === FULL);
  const [aim, setAim] = useDraft(
    opening(state.rack, state.seed, kept.current[state.turn] ?? prior?.throw),
    state.replays.count,
  );

  const next = nextBall(state.rolls[state.turn], state.frames);
  let hint: string;
  if (play) hint = told ? '' : show.waiting || 'Rolling…';
  else if (state.over) {
    if (solo) {
      const marks = frames(state.rolls[0], state.frames).flatMap((f) => f.marks);
      const x = marks.filter((m) => m === 'X').length;
      const sp = marks.filter((m) => m === '/').length;
      hint = `${x} ${x === 1 ? 'strike' : 'strikes'}, ${sp} ${sp === 1 ? 'spare' : 'spares'}.`;
    } else {
      const w = winners(state);
      hint =
        w.length > 1
          ? `Tied on ${sums[w[0]]}.`
          : `${table.say(w[0], 'win', 'wins')} with ${sums[w[0]]}.`;
    }
  } else if (result) hint = 'The game is over.';
  else if (!live) hint = table.waiting;
  else {
    const mine = state.rolls[state.turn].length;
    const lead = solo ? '' : table.turnOf(state.turn);
    let tip = '';
    if (mine === 0) tip = 'Drag sideways to aim, then swipe up to bowl.';
    else if (mine === 1) tip = 'Drag the ball to move it. Hook carries more pins.';
    else if (next && next.frame === state.frames - 1 && next.ball === 0) tip = 'Last frame.';
    else if (next && !next.fresh) tip = `${pins(count(state.rack))} for the spare.`;
    else if (solo) tip = `Frame ${(next?.frame ?? 0) + 1} of ${state.frames}.`;
    hint = [lead, tip].filter(Boolean).join(' ');
  }

  const all = state.rolls.map((_, i) => i);
  return (
    <Board accent="clay" material="wood" width={720} fill={false} steady={!done} className="bowl">
      {!solo && <Seats compact={all.length > 2} turn={show.lit} scores={sums} />}
      {done ? (
        <Card rolls={rolls} count={state.frames} seats={all} tagged={!solo} totals={solo} />
      ) : (
        <>
          <Card
            rolls={rolls}
            count={state.frames}
            seats={[seat]}
            turn={seat}
            frame={play?.frame}
            tagged={!solo}
            totals={solo}
          />
          <BowlingAlley
            rack={state.rack}
            seed={state.seed}
            color={seatColor(state.turn)}
            accent="var(--z-accent)"
            aim={aim}
            onAim={setAim}
            onBowl={
              live
                ? (t) => {
                    if (state.rack === FULL) kept.current[state.turn] = t;
                    send(() => move('bowl', t));
                  }
                : undefined
            }
            show={play && clip ? { play, clip, t: show.t, color: seatColor(play.seat) } : null}
            onSkip={show.skip}
          >
            {play && told && (
              <div className="bowl-call" data-call={play.call || 'some'} aria-live="polite">
                <b>{callOf(play)}</b>
                {play.call === 'split' && <span>{pins(play.knocked)}</span>}
              </div>
            )}
          </BowlingAlley>
        </>
      )}
      <Status turn={live && !solo && state.turn} done={done}>
        {hint}
      </Status>
    </Board>
  );
}
