import {
  Board,
  defineGame,
  type Roll,
  Seats,
  ShotTable,
  Status,
  useDraft,
  useKeys,
  useReplay,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { BallArt, Burst, EDGE, Guide, HookPick, Lane, Pin, RollingBall, Trail } from './art';
import { choose, suggest } from './bot';
import { Card } from './card';
import { count, FULL, type Throw, toThrow } from './lane';
import { bowl, type Play, rollsAt, start, totals, winners } from './match';
import { frames, nextBall, total } from './score';
import { ballAt, makeShow, pinsAt, rollTime, type Show, standing } from './show';
import {
  ARC,
  FOUL,
  HOOKS,
  hookOf,
  LENGTH,
  MID,
  onTable,
  RANGE,
  stance,
  swing,
  TABLE,
  toward,
} from './swing';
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

// This line is part of the compiled rules, so changing it would close open matches.
const OPENING = toThrow(20, 20, -50, 60);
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

/** Nothing on the table moves by itself; the lane draws its own ball and pins. */
const STAGE: Roll = { spots: [], first: -1, hits: [], drops: [], time: 1, cost: 0 };

/**
 * Where the ball waits. A player keeps their stance, aim, and hook for a full
 * rack and stands across from the pins left for a spare.
 */
function opening(rack: number, kept: Throw | undefined): Throw {
  if (rack === FULL) {
    const k = kept ?? OPENING;
    return toThrow(k.at / 10, k.to / 10, hookOf(k.hook), k.power);
  }
  const plan = suggest(rack, 0, 60);
  const at = plan.at / 10;
  return toThrow(at, (at + plan.to / 10) / 2, 0, 60);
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

  const prior = state.replays.recent.findLast((p) => p.seat === state.turn && p.rack === FULL);
  const aim = opening(state.rack, prior?.throw);
  const [hook, setHook] = useDraft(aim.hook, state.replays.count);
  useKeys(
    live
      ? (key) => {
          const by = /^q$/i.test(key) ? -1 : /^e$/i.test(key) ? 1 : 0;
          if (!by) return;
          setHook(HOOKS[Math.max(0, Math.min(2, HOOKS.indexOf(hook) + by))]);
          return true;
        }
      : undefined,
  );

  const next = nextBall(state.rolls[state.turn], state.frames);
  let hint: string;
  if (play)
    hint = told
      ? play.call === 'split'
        ? `Split. ${pins(play.knocked)}.`
        : callOf(play)
      : show.waiting || 'Rolling…';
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
    if (mine === 0) tip = 'Drag toward the pins and let go to bowl.';
    else if (mine === 1) tip = 'Drag across the lane to move. Hook carries more pins.';
    else if (next && next.frame === state.frames - 1 && next.ball === 0) tip = 'Last frame.';
    else if (next && !next.fresh) tip = `${pins(count(state.rack))} for the spare.`;
    else if (solo) tip = `Frame ${(next?.frame ?? 0) + 1} of ${state.frames}.`;
    hint = [lead, tip].filter(Boolean).join(' ');
  }

  const all = state.rolls.map((_, i) => i);
  return (
    <Board accent="clay" material="wood" width={900} steady={!done} className="bowl">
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
          <ShotTable
            arena={TABLE}
            spots={[onTable(aim.at / 10, 0)]}
            ball={() => ({ seat: state.turn, name: 'Ball', art: <BallArt seat={state.turn} /> })}
            gesture="push"
            toward={toward(aim)}
            arc={ARC}
            range={RANGE}
            power={aim.power / 100}
            round={state.replays.count}
            place={stance}
            freehand
            preview={(shot, { from, held }) => (
              <Guide t={swing(shot, from, hook, state.rack)} held={held} />
            )}
            roll={clip ? STAGE : null}
            t={0}
            onSkip={show.busy ? show.skip : undefined}
            margin={EDGE}
            verb="Bowl"
            label="Bowling lane"
            tools={
              <HookPick hook={play ? hookOf(play.throw.hook) : hook} live={live} onHook={setHook} />
            }
            onShoot={
              live
                ? (shot, from) => send(() => move('bowl', swing(shot, from, hook, state.rack)))
                : undefined
            }
            over={
              play && clip ? (
                <Scene play={play} clip={clip} t={show.t} />
              ) : (
                standing(state.rack, state.seed).map((p) => <Pin key={p.i} p={p} />)
              )
            }
            pins={
              play && told
                ? [
                    {
                      at: [FOUL + (LENGTH - FOUL) * 0.36, MID],
                      art: (
                        <text
                          className="bowl-call"
                          data-big={play.call === 'strike' || play.call === 'spare' || undefined}
                          data-quiet={play.call === 'gutter' || play.call === 'miss' || undefined}
                          textAnchor="middle"
                          dominantBaseline="central"
                        >
                          {callOf(play)}
                        </text>
                      ),
                    },
                  ]
                : undefined
            }
          >
            <Lane live={live} />
            {live && prior && state.rack === FULL && <Trail t={prior.throw} />}
          </ShotTable>
        </>
      )}
      <Status turn={live && !solo && state.turn} done={done}>
        {hint}
      </Status>
    </Board>
  );
}

function Scene({ play, clip, t }: { play: Play; clip: Show; t: number }) {
  const now = rollTime(clip, t);
  const pins = pinsAt(play, clip, now).sort((a, b) => b.age - a.age);
  const hit = clip.hit >= 0 && now >= clip.hit ? ballAt(play, clip, clip.hit) : null;
  return (
    <g>
      {pins.map((p) => (
        <Pin key={p.i} p={p} />
      ))}
      <RollingBall b={ballAt(play, clip, now)} seat={play.seat} spin={now * 300} />
      {hit && <Burst x={hit.x} y={hit.y + 10} age={now - clip.hit} big={play.knocked >= 6} />}
    </g>
  );
}
