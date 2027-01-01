// Takes of the Apple Watch app without a simulator. mini.ts plays the game and draws every
// picture with the server's own code, and wrist.html puts it on a watch screen as apps/ios/Watch does.
import { writeFileSync } from 'node:fs';
import type { WidgetSpot } from 'zolvery/platform';
import { FPS, WORK, frameFile } from '../kit/env.mjs';
import { launch, serve } from '../kit/server.mjs';
import { fresh, saveMeta } from '../kit/takes.mjs';
import { wristSounds } from '../kit/wrist.mjs';
import { art, type Choose, type MiniGame, type MiniLog, type MiniStep, miniGame, type Shot, WATCH_SCREEN } from './mini';
import { grabber } from './recorder';
import type { Video } from './spec';
import { key } from './taps';

export const WRIST = { w: 211, h: 257 };
const W = WRIST.w, H = WRIST.h, DPR = 4;

export type WatchStep = MiniStep;
export type WatchLog = MiniLog;
export type WatchGame = MiniGame;
export type { Choose };

/** A game against computers as the watch plays it. */
export const watchGame = (slug: string): Promise<WatchGame> => miniGame(slug, { screen: WATCH_SCREEN, salt: 'zolvery-watch', strict: true });

/** A sound's name, or one chosen for the move. `reply` is true when the computers answer. */
export type Sound = string | ((e: WatchStep, reply: boolean) => string);

export type WatchTake = {
  seed: number;
  /** Moves of yours played before filming. Negative counts from the end. */
  at?: number;
  /** Moves to film. Each is marked t0, t1, ... when its turn begins and m0, m1, ... when it lands. */
  n: number;
  choose?: Choose;
  /** Aims with the Digital Crown before each move, or before those listed. */
  crown?: boolean | number[];
  /** Seconds before the first move, after each, after the last, and while the computers think. */
  lead?: number;
  gap?: number;
  tail?: number;
  wait?: number;
  /** Ends on the moment after the last move, before the computers answer. */
  hold?: boolean;
  /** Seconds between steps of the crown. */
  turn?: number;
  sound?: Sound;
};

/** One game's video on the watch. kit/series.mjs sets its length, format, music, and ending. */
export type WatchVideo = Omit<Video, 'takes' | 'find'> & {
  takes: Record<string, WatchTake>;
  choose?: Choose;
  crown?: boolean;
  sound?: Sound;
  find?: Record<string, (g: WatchGame, ...args: string[]) => any>;
};
export const watchVideo = (v: WatchVideo) => ({ ...v, on: 'watch' as const });

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/** The crown's aim, as WatchAim in apps/ios/Watch/Core/WatchTargets.swift keeps it. */
export function crownAim(o: { call: (fn: string, ...a: any[]) => Promise<any>; hold: (sec: number) => Promise<any>; step: (dir: number) => void; turn?: number; rest?: number; reach?: number }) {
  const { call, hold, turn = 0.24, rest = 0.3, reach = Infinity } = o;
  let aim: number | null = null, was: [number, number] | null = null, drawn: number[] | null = null;
  const mid = (s: WidgetSpot): [number, number] => [s.r[0] + s.r[2] / 2, s.r[1] + s.r[3] / 2];
  const far = (s: WidgetSpot) => Math.hypot(mid(s)[0] - was![0], mid(s)[1] - was![1]);
  return {
    /** Turns the crown until it rests on `spot`. False when the crown doesn't stop there. */
    async to(spots: WidgetSpot[], spot: WidgetSpot) {
      const stops = spots.filter((s) => (s.cell !== undefined || s.again || s.action) && s.crown !== false), to = stops.indexOf(spot);
      if (to < 0) return false;
      let i = aim ?? (was ? stops.reduce((b, s, k) => (far(s) < far(stops[b]) ? k : b), 0) : stops.length >> 1);
      i = Math.max(to - reach, Math.min(to + reach, i));
      // With a limited reach the crown always turns a little before it settles.
      if (reach < Infinity && Math.abs(i - to) < reach && stops.length > 1) i = to >= stops.length - 1 - to ? Math.max(0, to - reach) : Math.min(stops.length - 1, to + reach);
      const dir = to < i ? -1 : 1;
      for (;;) {
        const next: number[] = await call('aimAt', stops[i]);
        o.step(dir);
        for (let k = 1; k <= 4; k++) {
          const u = ease(k / 4);
          await call('aim', drawn ? next.map((x, j) => drawn![j] + (x - drawn![j]) * u) : next, drawn ? 1 : u);
          await hold(1 / FPS);
        }
        drawn = next; aim = i; was = mid(stops[i]);
        if (i === to) break;
        await hold(turn - 4 / FPS);
        i += dir;
      }
      await hold(rest);
      return true;
    },
    async clear() { aim = null; drawn = null; await call('aim', null); },
  };
}

export async function recordWatch(slug: string, id: string, t: WatchTake, v: WatchVideo, stamp: string) {
  const G = await watchGame(slug);
  const { n, lead = 0.4, gap = 0.8, tail = 1.2, wait = 0.8, turn = 0.24 } = t;
  const pick = t.choose ?? v.choose, crown = t.crown ?? v.crown ?? false, sound = t.sound ?? v.sound ?? 'place';

  const { draw, seen } = art(DPR), paint = G.painter(draw);

  let at = t.at ?? 0;
  if (at < 0) at = Math.max(0, (await G.play(t.seed, pick)).steps.length + at);
  let now = await G.start(t.seed);
  for (let i = 0; i < at; i++) now = (await G.step(now, await G.choose(now, i, pick), i)).after;

  const page = await (await launch()).newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  try {
    await page.goto(`${await serve()}/k/capture/wrist.html`);
    await page.evaluate(() => document.fonts.load('550 16px Inter'));
    const { grab } = await grabber(page, DPR, 94);
    const clip = { x: 0, y: 0, width: W, height: H };
    fresh(id);
    let f = 0, last: Buffer | null = null;
    const marks: Record<string, number> = {}, taps: any[] = [], turns: number[][] = [], events: any[] = [];
    const call = (fn: string, ...a: any[]) => { last = null; return page.evaluate(([fn, a]: any) => (window as any)[fn](...a), [fn, a]); };
    const hold = async (sec: number) => {
      last ??= await grab(clip);
      for (let k = Math.max(1, Math.round(sec * FPS)); k > 0; k--) writeFileSync(`${WORK}/${frameFile(id, f++)}`, last!);
    };
    const show = (p: Shot) => call('show', { image: p.image, w: p.w, h: p.h, again: !p.spots.some((s) => s.again) });
    const note = (what: string, e?: WatchStep) => events.push({ at: f / FPS, what, e });

    const aim = crownAim({ call, hold, turn, step: (dir) => { note('crown'); turns.push([f, dir]); } });

    let pic = await paint(now);
    await show(pic);
    await hold(lead);
    for (let k = 0; k < n; k++) {
      if (now.frame.over) throw new Error(`${id}: the game ended after ${k} of ${n} moves`);
      marks[`t${k}`] = k ? f : 0;
      const i = at + k, move = await G.choose(now, i, pick);
      const path = await G.taps(now, move, pic.spots.flatMap((s) => (s.cell === undefined ? [] : [s.cell])));
      if (!path) throw new Error(`No taps make ${key(move)}`);
      for (const [j, cell] of path.entries()) {
        const spots = pic.spots, spot = spots.find((s) => s.cell === cell);
        if (!spot) throw new Error(`${id}: nothing to tap for ${key(move)}`);
        if (crown === true || (Array.isArray(crown) && crown.includes(k))) await aim.to(spots, spot);
        const [x, y] = await call('mid', spot);
        taps.push({ f, x: x / W, y: y / H });
        await aim.clear(); await call('press', spot); await call('busy', true);
        await hold(0.15);
        await call('press', null);
        if (j < path.length - 1) {
          now = await G.select(now, cell);
          pic = await paint(now);
          await call('busy', false); await show(pic);
          note('turn');
          await hold(0.3);
          continue;
        }
        const e = await G.step(now, move, i, cell);
        marks[`m${k}`] = f;
        note('move', e);
        if (e.after.before && t.hold && k === n - 1) { await show(await paint(e.after, true)); continue; }
        if (e.after.before) {
          await show(await paint(e.after, true));
          await hold(wait);
          note('settled', e);
        }
        now = e.after;
        pic = await paint(now);
        await call('busy', false); await show(pic);
        if (e.over) { marks.over = f; note(e.won ? 'won' : now.frame.winners.length ? 'lost' : 'drawn', e); }
      }
      await hold(k === n - 1 ? tail : gap);
    }
    const heard = wristSounds(events, (x: any) => (x.what === 'turn' ? 'tap' : typeof sound === 'string' ? sound : sound(x.e, x.what === 'settled')));
    saveMeta(id, { slug, frames: f, clip, dpr: DPR, marks, taps, turns, sounds: heard.map(([s, name, force]: any) => ({ f: Math.round(s * FPS), play: [{ name, force, pitch: 0 }] })), seen: [...seen].slice(0, 5), stamp });
  } finally { await page.close(); }
}
