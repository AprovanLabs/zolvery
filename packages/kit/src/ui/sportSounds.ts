// Sounds for `teamSport` matches, read off the state from the view.
import type { Seat } from '../api';
import { gapBetween, type SportSpot } from '../play/sport';
import type { PlayState, SportPlay } from '../play/sportplay';
import type { SportBall, SportState, TeamSport } from '../play/team';
import { type Heard, jolt, readHeard, type StepLoops, type StepSounds } from '../realtime/sounds';
import type { SoundCue, SoundOptions } from './sound';
import type { LoopSound, Sound } from './sounds';

/** What one moment of a match sounds like. False leaves it silent. */
export type SportCue = SoundCue | readonly SoundCue[] | false;

/** How a `teamSport` match sounds. Each moment takes a sound in place of the usual one. */
export interface SportSoundOptions<S extends SportState = SportState> {
  /** Play starts or goes on. Defaults to `whistle`. */
  start?: SportCue;
  /** Defaults to `tok`. */
  pass?: SportCue;
  /** Any flight but a pass. Defaults to `smack`. */
  shot?: SportCue;
  /** A `quick` shot. Defaults to `shot`, harder and higher. */
  quick?: SportCue;
  /** Sounds for flights the game names itself, such as `{ lob: 'throw' }`. */
  flights?: Record<string, SportCue>;
  /** A runner takes a free ball. Defaults to `knockLight`. */
  catch?: SportCue;
  /** The ball goes straight from one runner to another. Defaults to `knock`. */
  steal?: SportCue;
  /** Defaults to `skid`. */
  dash?: SportCue;
  /** A free ball comes off a wall, harder the faster it went. Defaults to `bump`. */
  bump?: SportCue;
  /** A bump at a post of a net. Defaults to `clank`. */
  post?: SportCue;
  /**
   * Something else stops a free ball, such as a goalie. Mark it in the rules
   * by setting the ball's `by` to -1 and its `age` to 0. Defaults to `thud`.
   */
  block?: SportCue;
  /** This player's side scores, or any side for someone watching. Defaults to `score` with `cheer`. */
  score?: SportCue;
  /** The other side scores. Defaults to `bad`. */
  concede?: SportCue;
  /** Overtime starts. Defaults to `gong`. */
  extra?: SportCue;
  /** Each of the last five seconds. Defaults to `tick`. */
  tick?: SportCue;
  /** Half the width of each net, to find its posts. Defaults to the sport's `net`. */
  net?: number;
  /** A loop that follows the speed of this player's runner, such as `gliding`. */
  move?: LoopSound;
  /** Every ball in play, for games with several. Defaults to `s.ball`. */
  balls?: (s: S) => readonly SportBall[];
  /** More sounds of the game's own. */
  sounds?: StepSounds<S>;
  /** More loops of the game's own. */
  loops?: StepLoops<S>;
}

type Voiced = SoundOptions & { sound: Sound };
type Moment = Exclude<
  keyof SportSoundOptions,
  'flights' | 'net' | 'move' | 'balls' | 'sounds' | 'loops'
>;

const USUAL: Record<Moment, SportCue> = {
  start: { sound: 'whistle', force: 0.6 },
  pass: { sound: 'tok', force: 0.8 },
  shot: { sound: 'smack', force: 0.85 },
  quick: { sound: 'smack', force: 1, pitch: 2 },
  catch: { sound: 'knockLight', force: 0.7 },
  steal: 'knock',
  dash: { sound: 'skid', force: 0.6 },
  bump: 'bump',
  post: 'clank',
  block: { sound: 'thud', force: 0.9 },
  score: ['score', { sound: 'cheer', force: 0.8, delay: 150 }],
  concede: 'bad',
  extra: 'gong',
  tick: 'tick',
};

const listOf = (c: SportCue): readonly SoundCue[] =>
  !c ? [] : Array.isArray(c) ? c : [c as SoundCue];

/** A bare name keeps the force and pitch of the sound it replaces. */
function voiced(c: SportCue, usual: SportCue): Voiced[] {
  const [like] = listOf(usual);
  const { force, pitch } = like && typeof like === 'object' ? like : ({} as SoundOptions);
  return listOf(c).map((one) =>
    typeof one === 'string'
      ? { sound: one, ...(force !== undefined && { force }), ...(pitch !== undefined && { pitch }) }
      : one,
  );
}

/**
 * `sounds` and `loops` for `useRealtime` in a `teamSport` match, as the player
 * in seat `me` hears it: `useRealtime({ ...sportSounds(sport, me, { shot: 'throw' }) })`.
 */
export function sportSounds<S extends PlayState>(
  sport: SportPlay<S>,
  me: Seat | null,
  o: SportSoundOptions<S>,
): { sounds: StepSounds<S>; loops: StepLoops<S> };
export function sportSounds<S extends SportState>(
  sport: TeamSport<S>,
  me: Seat | null,
  o: SportSoundOptions<S>,
): { sounds: StepSounds<S>; loops: StepLoops<S> };
export function sportSounds<S extends SportState>(
  sport: TeamSport<S>,
  me: Seat | null,
  o: SportSoundOptions<S> = {},
): { sounds: StepSounds<S>; loops: StepLoops<S> } {
  const { court: f, rate, speed, radius } = sport;
  const balls = o.balls ?? ((s: S) => [s.ball]);
  const seatIn = (s: S) => (me === null ? undefined : s.seats[me]);
  const live = (was: S, now: S) => was.phase === 'play' && now.phase === 'play';

  const net = o.net ?? sport.net;
  const posts: SportSpot[] = net
    ? [0, 1].flatMap((side) =>
        [-net, net].map((across) => ({ x: f.at(side, f.line), y: f.mid + across })),
      )
    : [];
  const onPost = (b: SportBall) => posts.some((p) => gapBetween(b, p) < radius * 1.5);

  const sent = (a: SportBall, b: SportBall) =>
    b.has < 0 && b.by >= 0 && !!b.flight && (a.has >= 0 || (b.age === 0 && a.age > 0));
  const blocked = (a: SportBall, b: SportBall) =>
    a.has < 0 && b.has < 0 && b.by < 0 && b.age === 0 && (a.by >= 0 || a.age > 0);
  const rebound = (a: SportBall, b: SportBall) =>
    a.has < 0 && b.has < 0 && !blocked(a, b) && !sent(a, b)
      ? jolt(a, b, speed * 4.8, speed * 0.48)
      : 0;
  const scorer = (was: S, now: S) => now.scores.findIndex((n, i) => n > was.scores[i]);
  const ours = (s: S, side: number) => (seatIn(s)?.side ?? side) === side;

  // Each test gives how hard the moment happened, or 0.
  type Test = (was: S, now: S) => number;
  const when =
    (test: (was: S, now: S) => boolean): Test =>
    (was, now) =>
      test(was, now) ? 1 : 0;
  const ball =
    (test: (a: SportBall, b: SportBall) => boolean | number): Test =>
    (was, now) => {
      if (!live(was, now)) return 0;
      const before = balls(was);
      let most = 0;
      balls(now).forEach((b, i) => {
        if (before[i]) most = Math.max(most, Number(test(before[i], b)));
      });
      return most;
    };
  const own = o.flights ?? {};
  const named = (flight: string) => Object.keys(own).includes(flight);
  const tests: Record<Moment, Test> = {
    start: when((was, now) => was.phase !== 'play' && now.phase === 'play'),
    pass: ball((a, b) => sent(a, b) && b.flight === 'pass' && !named(b.flight)),
    shot: ball(
      (a, b) => sent(a, b) && b.flight !== 'pass' && b.flight !== 'quick' && !named(b.flight),
    ),
    quick: ball((a, b) => sent(a, b) && b.flight === 'quick' && !named(b.flight)),
    catch: ball((a, b) => a.has < 0 && b.has >= 0),
    steal: ball((a, b) => a.has >= 0 && b.has >= 0 && a.has !== b.has),
    dash: when(
      (was, now) => live(was, now) && now.p.some((p, i) => p.dash > (was.p[i]?.dash ?? 0)),
    ),
    bump: ball((a, b) => (onPost(b) ? 0 : rebound(a, b))),
    post: ball((a, b) => (onPost(b) ? rebound(a, b) : 0)),
    block: ball(blocked),
    score: when((was, now) => {
      const side = scorer(was, now);
      return side >= 0 && ours(now, side);
    }),
    concede: when((was, now) => {
      const side = scorer(was, now);
      return side >= 0 && !ours(now, side);
    }),
    extra: when((was, now) => !was.extra && now.extra),
    tick: when(
      (was, now) =>
        now.clock < was.clock && now.clock > 0 && now.clock <= 5 * rate && now.clock % rate === 0,
    ),
  };

  const byName = new Map<Sound, ((was: S, now: S) => Heard)[]>();
  const add = (name: Sound, hear: (was: S, now: S) => Heard) =>
    byName.set(name, [...(byName.get(name) ?? []), hear]);
  const voice = (cues: Voiced[], test: Test) => {
    for (const { sound, ...how } of cues)
      add(sound, (was, now) => {
        const k = test(was, now);
        return k > 0 && { ...how, force: (how.force ?? 1) * k };
      });
  };
  for (const m of Object.keys(USUAL) as Moment[]) {
    if (m === 'post' && !posts.length) continue;
    const c = o[m] ?? (m === 'quick' ? o.shot : undefined) ?? USUAL[m];
    voice(voiced(c, USUAL[m]), tests[m]);
  }
  for (const flight of Object.keys(own))
    voice(
      voiced(own[flight], USUAL.shot),
      ball((a, b) => sent(a, b) && b.flight === flight),
    );
  for (const name of Object.keys(o.sounds ?? {}) as Sound[]) add(name, o.sounds![name]!);

  const sounds: StepSounds<S> = {};
  for (const [name, all] of byName)
    sounds[name] =
      all.length === 1
        ? all[0]
        : (was, now) => {
            let best: SoundOptions | null = null;
            for (const hear of all) {
              const h = readHeard(hear(was, now));
              if (h && (!best || (h.force ?? 1) > (best.force ?? 1))) best = h;
            }
            return best;
          };

  const loops: StepLoops<S> = { ...o.loops };
  if (o.move)
    loops[o.move] = (s) => {
      const seat = seatIn(s);
      const p = seat && s.p[seat.on];
      if (!p || p.out || s.phase !== 'play' || s.over) return 0;
      const v = Math.hypot(p.vx, p.vy) / speed;
      return v > 0.25 && { force: Math.min(0.6, v * 0.5), pitch: v * 3 };
    };
  return { sounds, loops };
}
