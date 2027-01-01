// Shows plays the rules already decided, one after another, over time.
import { useContext, useEffect, useRef, useState } from 'react';
import type { Seat } from '../api';
import type { Arena, Point, Replays, Roll, Shot, ShotPlay, Spots } from '../play/physics';
import { MatchContext } from '../view/context';
import { useHold } from '../view/ending';
import { quicken } from '../view/prefer';
import { audible, sound, warm } from '../view/sound';
import { still } from './motion';
import type { SoundOptions } from './sound';
import type { Sound } from './sounds';

/** A sound `t` seconds into a clip. */
export interface ClipSound extends SoundOptions {
  t: number;
  sound: Sound;
}

/** Something that unfolds over `time` seconds, such as a `Roll`. */
export interface Clip {
  time: number;
  /** Seconds to rest after this clip, in place of the usual rest. */
  rest?: number;
  /** What is heard along the way. A `Roll` sounds its hits and drops by itself. */
  sounds?: readonly ClipSound[];
}

/** How a `Roll` sounds. False leaves that part silent. */
export interface RollSounds {
  /** The launch. Defaults to `hit`. */
  launch?: Sound | false;
  /** Two bodies meeting. Defaults to `hit`. */
  hit?: Sound | false;
  /** A body meeting a wall. Defaults to `bump`. */
  bump?: Sound | false;
  /** A body falling into a hole. Defaults to `drop`. */
  drop?: Sound | false;
  /** A body leaving the table. Defaults to `fall`. */
  out?: Sound | false;
}

const isRoll = (c: Clip): c is Roll =>
  Array.isArray((c as Roll).hits) && Array.isArray((c as Roll).drops);

/** The sounds of a roll, thinned so a break stays clear. */
export function rollSounds(roll: Roll, o: RollSounds = {}, power?: number): ClipSound[] {
  const { launch = 'hit', hit = 'hit', bump = 'bump', drop = 'drop', out = 'fall' } = o;
  const all: ClipSound[] = [];
  const add = (name: Sound | false, t: number, force: number) => {
    if (name && t <= roll.time + 0.05) all.push({ t, sound: name, force });
  };
  if (power !== undefined) add(launch, 0, 0.35 + 0.65 * Math.min(1, power / 1000));
  const last = new Map<string, number>();
  const burst = new Map<string, number>();
  for (const h of roll.hits) {
    const name = h.other < 0 ? bump : hit;
    if (!name || h.force < 0.03) continue;
    const force = Math.min(1, 0.2 + h.force * 1.2);
    const since = h.t - (last.get(name) ?? -1);
    if (since < 0.08) {
      // Many at once, as in a break, ring on a little longer.
      const more = burst.get(name) ?? 0;
      if (h.other >= 0 && more < 3 && h.force > 0.1) {
        burst.set(name, more + 1);
        add(name, h.t - since + 0.08 * (more + 1), force * (0.7 - more * 0.15));
      }
      continue;
    }
    last.set(name, h.t);
    burst.set(name, 0);
    add(name, h.t, force);
  }
  for (const d of roll.drops) add(d.hole >= 0 ? drop : out, d.t, d.hole >= 0 ? 1 : 0.7);
  return all.sort((a, b) => a.t - b.t);
}

const soundsOf = (c: Clip | null): readonly ClipSound[] =>
  !c ? [] : (c.sounds ?? (isRoll(c) ? rollSounds(c) : []));

/** Options for `useReplay`. */
export interface ReplayOptions {
  /** Seconds to wait before another player's shot. */
  lead?: number;
  /** Seconds to rest after each shot. */
  rest?: number;
  /** Playback speed. Defaults to 1. */
  speed?: number;
  /**
   * Set for a look back over a finished match. The result then shows at once
   * and the recap plays alongside it. Otherwise the result waits for the
   * plays being shown.
   */
  recap?: boolean;
}

/** What `useReplay` is showing. */
export interface Replay<T, C extends Clip> {
  /** The play being shown, or null once caught up. */
  play: T | null;
  clip: C | null;
  /** Seconds into the clip. Negative while waiting to start, past `clip.time` while resting. */
  t: number;
  /** True while plays are being shown. Hold moves back meanwhile. */
  busy: boolean;
  /** True once the clip being shown has run its course. */
  landed: boolean;
  /** How many plays have been shown to the end. */
  seen: number;
  /** The latest play shown to the end. */
  last: T | null;
  /** The seat to fill while `busy`, for `<Seats turn>`. */
  lit: Seat[] | undefined;
  /** What to say while another seat's play runs. Empty otherwise. */
  waiting: string;
  /** Jumps to the present. */
  skip: () => void;
}

/** The most plays a view falls behind. */
const BEHIND = 10;

/** The index into `recent` of play number `n` (counted from 0). */
export const indexOf = (r: Replays<unknown>, n: number) => n - (r.count - r.recent.length);

/** Where showing resumes when `r` arrives while play `at` is next. */
export function resume(at: number, r: Replays<unknown>): number {
  if (r.count < at) return r.count;
  return Math.max(at, r.count - r.recent.length, r.count - BEHIND);
}

/** Positions of every body `t` seconds into a recorded roll. */
export function spotsAt(roll: Roll, t: number): Spots {
  const track = roll.track;
  if (!track || t >= roll.time) return roll.spots;
  const f = Math.max(0, t * track.rate);
  const i = Math.min(track.frames.length - 1, Math.floor(f));
  const a = track.frames[i];
  const b = track.frames[Math.min(track.frames.length - 1, i + 1)];
  const k = f - i;
  const out: Spots = [];
  for (let j = 0; j < a.length; j += 2) {
    if (Number.isNaN(a[j])) out.push(null);
    else if (Number.isNaN(b[j])) out.push([a[j], a[j + 1]]);
    else out.push([a[j] + (b[j] - a[j]) * k, a[j + 1] + (b[j + 1] - a[j + 1]) * k] as Point);
  }
  return out;
}

/**
 * Plays back each new entry of `replays`. `make` turns an entry into a clip,
 * usually `arena.roll(..., { record: true })`. Entries present when the view
 * opens are not replayed.
 */
export function useReplay<T extends { seat: Seat }, C extends Clip>(
  replays: Replays<T>,
  make: (play: T) => C,
  { lead = 0.6, rest = 0.5, speed = 1, recap = false }: ReplayOptions = {},
): Replay<T, C> {
  const match = useContext(MatchContext);
  const [at, setAt] = useState({ n: replays.count, t: -Infinity });
  const n = resume(at.n, replays);
  const busy = n < replays.count;
  useHold(busy && !recap);
  const play = busy ? replays.recent[indexOf(replays, n)] : null;

  const cache = useRef<{ n: number; clip: C } | null>(null);
  if (play && cache.current?.n !== n) cache.current = { n, clip: make(play) };
  if (!play) cache.current = null;
  const clip = play ? cache.current!.clip : null;

  const mine = !!play && !!match?.seats[play.seat]?.local;
  const calm = still();
  const start = mine ? -Math.min(lead, 0.12) : -lead;
  const t = at.n === n && at.t !== -Infinity ? at.t : start;
  const behind = replays.count - n;
  const pace = (speed * (calm ? 1.6 : 1) * (behind > 3 ? 1.8 : behind > 1 ? 1.3 : 1)) / quicken(1);
  const length = clip?.time ?? 0;
  const pause = clip?.rest ?? rest;

  useEffect(() => {
    if (at.n !== n && !busy) setAt({ n, t: -Infinity });
    if (!busy) return;
    let now = t;
    let before = performance.now();
    const heard = audible() ? soundsOf(clip) : [];
    let next = 0;
    while (next < heard.length && heard[next].t < now) next++;
    let id = requestAnimationFrame(function tick(stamp) {
      now += (Math.min(100, Math.max(0, stamp - before)) / 1000) * pace;
      before = stamp;
      while (next < heard.length && heard[next].t <= now) {
        const { sound: name, force, pitch, material, delay } = heard[next++];
        sound(name, { force, pitch, material, delay });
      }
      if (now >= length + pause) {
        setAt({ n: n + 1, t: -Infinity });
        return;
      }
      setAt({ n, t: now });
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [n, busy]);

  const landed = busy && t >= length;
  const seen = landed ? n + 1 : n;
  const li = indexOf(replays, seen - 1);
  return {
    play,
    clip,
    t: busy ? t : 0,
    busy,
    landed,
    seen,
    last: li >= 0 ? replays.recent[li] : null,
    lit: play ? [play.seat] : undefined,
    waiting: play && !mine && !landed ? `${match?.seats[play.seat]?.name ?? ''} is playing…` : '',
    skip: () => setAt({ n: replays.count, t: -Infinity }),
  };
}

/** The props of `<ShotTable>` that play a shot back. */
export interface ShotPlayback {
  roll: Roll | null;
  t: number;
  coming: { body: number; shot: Shot } | null;
  onSkip?: () => void;
  round: number;
}

/** Timing for `useShots`. */
export interface ShotOptions<T> extends ReplayOptions {
  /** Seconds to rest after a particular play, such as one that ends a round. */
  linger?: (play: T) => number | undefined;
  /** Other sounds for launches, hits, and drops. */
  sounds?: RollSounds;
  /** A sound for how a play came out, heard as it lands or at `t` seconds. */
  outcome?: (play: T, roll: Roll) => Sound | ClipSound | null | undefined | false;
}

/** Ends a recorded roll once nothing visibly moves. */
export function trim(roll: Roll, least: number): Roll {
  const track = roll.track;
  if (!track) return roll;
  const end = track.frames[track.frames.length - 1];
  let i = track.frames.length - 1;
  const lastDrop = roll.drops.length ? roll.drops[roll.drops.length - 1].t * track.rate : 0;
  while (i > lastDrop) {
    const f = track.frames[i - 1];
    let far = false;
    for (let j = 0; j < f.length && !far; j++) far = Math.abs(f[j] - end[j]) > least;
    if (far) break;
    i--;
  }
  return { ...roll, time: Math.min(roll.time, i / track.rate) };
}

/**
 * Plays back each new shot on an arena. Spread `table` into `<ShotTable>`
 * and hold moves back while `busy`. Pass a function when the arena changes
 * between plays.
 */
export function useShots<T extends ShotPlay>(
  replays: Replays<T>,
  arena: Arena | ((play: T) => Arena),
  options?: ShotOptions<T>,
): Replay<T, Roll> & { table: ShotPlayback } {
  const voiced = Object.values({ out: 'fall', ...options?.sounds }).filter((s): s is Sound => !!s);
  useEffect(() => warm(voiced), [voiced.join()]);
  const r = useReplay(
    replays,
    (p) => {
      const a = typeof arena === 'function' ? arena(p) : arena;
      const clip: Roll & Clip = trim(
        a.roll(p.from, p.body ?? 0, p.shot, { record: true }),
        a.radius * 0.15,
      );
      const heard = rollSounds(clip, options?.sounds, p.shot.power);
      const end = options?.outcome?.(p, clip);
      if (end) {
        const one = typeof end === 'string' ? { t: clip.time, sound: end } : end;
        heard.push({ ...one, t: Math.min(one.t, clip.time) });
        heard.sort((x, y) => x.t - y.t);
      }
      clip.sounds = heard;
      const linger = options?.linger?.(p);
      return linger === undefined ? clip : { ...clip, rest: linger };
    },
    options,
  );
  return {
    ...r,
    table: {
      roll: r.clip,
      t: r.t,
      coming: r.play && { body: r.play.body ?? 0, shot: r.play.shot },
      onSkip: r.busy ? r.skip : undefined,
      round: replays.count,
    },
  };
}
