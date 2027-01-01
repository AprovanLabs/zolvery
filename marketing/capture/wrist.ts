// Takes of the Apple Watch app without a simulator. The server's own code lays out and draws
// every picture, and wrist.html puts it on a watch screen as apps/ios/Watch does.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { WIDGET_STAGE_LEVEL, type WidgetPicture, type WidgetSpot } from 'zolvery/platform';
import * as R from 'zolvery/runtime';
import { unpackPixels } from '../../apps/server/src/core/png';
import { GAME_ART, GAME_ICON, ICON_SIDE } from '../../apps/server/src/previews/files';
import { artImage, drawPicture, type MarkImage } from '../../apps/server/src/previews/scene';
import { sizeOf, soloPainter, staged } from '../../apps/server/src/widgets/mini';
import { FPS, WORK, frameFile } from '../kit/env.mjs';
import { launch, serve } from '../kit/server.mjs';
import { fresh, saveMeta } from '../kit/takes.mjs';
import { wristSounds } from '../kit/wrist.mjs';
import { grabber } from './recorder';
import { catalog, sim } from './sim';
import type { Video } from './spec';
import { STRAY } from './watch';

const W = 211, H = 257, DPR = 4, DAY = '2027-01-01';
const SCREEN = { level: WIDGET_STAGE_LEVEL, room: [199, 179] as [number, number], surface: 'watch', picker: true, mini: true };
const { room } = sizeOf(SCREEN);
const key = (m: any) => JSON.stringify(m);

/** One of your moves in a game on the watch. `mid` is the state right after it, `b` after the computers answered. `next` counts the moves offered then. */
export type WatchStep = { i: number; move: any; a: any; mid: any; b: any; moves: any[]; next: number; over: boolean; won: boolean; after: R.MiniPlayed };
/** Chooses your move from those offered. Returning nothing lets the game's bot choose. */
export type Choose = (state: any, moves: any[], i: number) => any;
export type WatchLog = { seed: number; steps: WatchStep[]; won: boolean };

/** A game against computers as the watch plays it. */
export async function watchGame(slug: string) {
  const g = catalog.find((x: any) => x.slug === slug);
  const s = sim(slug);
  if (!staged(g.mini ?? null, SCREEN)) throw new Error(`${slug} isn't on the watch's list`);
  const setup = await R.miniSetup(s.rules, s.m, { seed: await R.deriveSeed('widgets', g.version), day: DAY });
  const start = async (seed: number): Promise<R.MiniPlayed> => R.startMini(s.rules, s.m, { seed: await R.deriveSeed('zolvery-watch', slug, String(seed)), day: DAY, room, setup });
  const moves = (p: R.MiniPlayed): any[] => (p.frame.over ? [] : R.miniMoves(p.frame.shown));

  async function choose(p: R.MiniPlayed, i: number, pick?: Choose) {
    const all = moves(p);
    if (!all.length) throw new Error(`${slug} offers no move on the watch`);
    const own = pick?.(p.game.match.state, all, i);
    if (own) return own;
    const bot = await s.bot(p.game.match, p.frame.me, 'medium');
    return all.find((m) => key(m) === key(bot)) ?? all[0];
  }

  async function step(p: R.MiniPlayed, move: any, i: number, cell: any = move): Promise<WatchStep> {
    const after = await R.playMini(s.rules, s.m, p.game, cell, room);
    if (after.feel) throw new Error(`${slug} refused ${key(move)}`);
    const mid = after.before ? (await s.move(p.game.match, move, p.frame.me)).state : after.game.match.state;
    return { i, move, a: p.game.match.state, mid, b: after.game.match.state, moves: moves(p), next: moves(after).length, over: after.frame.over, won: after.frame.won, after };
  }

  /** Plays a whole game and lists your moves. */
  async function play(seed: number, pick?: Choose, max = 200): Promise<WatchLog> {
    const steps: WatchStep[] = [];
    let p = await start(seed);
    while (!p.frame.over && steps.length < max) {
      const e = await step(p, await choose(p, steps.length, pick), steps.length);
      steps.push(e); p = e.after;
    }
    return { seed, steps, won: p.frame.won };
  }

  /** Prints the best windows of `n` moves over many seeds. `rate` gives 0 to leave one out. */
  async function search(n: number, rate: (w: WatchStep[], log: WatchLog) => number, { seeds = 60, pick, top = 8, show }: { seeds?: number; pick?: Choose; top?: number; show?: (e: WatchStep) => any } = {}) {
    const out: [number, string][] = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const log = await play(seed, pick);
      for (let at = 0; at + n <= log.steps.length; at++) {
        const w = log.steps.slice(at, at + n), r = rate(w, log);
        if (r > 0) out.push([r, `${r.toFixed(1)}  seed ${seed}, at ${at}  ${w.map((e) => (show ? show(e) : key(e.move))).join(' | ')}`]);
      }
    }
    out.sort((x, y) => y[0] - x[0]);
    console.log(out.slice(0, top).map((o) => o[1]).join('\n') || 'nothing found');
  }
  return { slug, g, m: s.m, rules: s.rules, setup, start, moves, choose, step, play, search };
}
export type WatchGame = Awaited<ReturnType<typeof watchGame>>;

/** A sound's name, or one chosen for the move. `reply` is true when the computers answer. */
type Sound = string | ((e: WatchStep, reply: boolean) => string);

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

/** The taps that make `move`, as a player would make them. */
function tapsFor(f: R.MiniFrame, move: any, live: number[]): number[] {
  const s = f.shown, does = (h: R.MiniHeld, c: number) => key(R.tapMini(s, h, c).move) === key(move);
  const direct = live.find((c) => does(f.held, c));
  if (direct !== undefined) return [direct];
  for (const t of s.taps) if (key(t.move) === key(move) && live.includes(t.path[0])) return t.path;
  for (const p of s.picks) {
    const want = (p.sets ?? []).map((x) => x.set).find((set) => does({ ...f.held, picked: set }, p.submit));
    if (!want) continue;
    const out: number[] = [];
    let h = f.held;
    for (let k = 0; k < 12 && !does(h, p.submit); k++) {
      const now = h.picked ?? [];
      const c = want.find((t) => !now.includes(t)) ?? now.find((t) => !want.includes(t));
      if (c === undefined) break;
      out.push(c); h = R.tapMini(s, h, c).held;
    }
    if (does(h, p.submit)) return [...out, p.submit];
  }
  throw new Error(`No taps make ${key(move)}`);
}

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

export async function recordWatch(slug: string, id: string, t: WatchTake, v: WatchVideo, stamp: string) {
  const G = await watchGame(slug);
  const { n, lead = 0.4, gap = 0.8, tail = 1.2, wait = 0.8, turn = 0.24 } = t;
  const pick = t.choose ?? v.choose, crown = t.crown ?? v.crown ?? false, sound = t.sound ?? v.sound ?? 'place';

  const images = new Map<string, MarkImage>([['icon', { px: unpackPixels(readFileSync(`${G.g.root}/${G.g.version}/${GAME_ICON}`), ICON_SIDE), side: ICON_SIDE }]]);
  const load = (name?: string) => {
    if (!name || images.has(name)) return;
    const [kind, file] = name.split(':');
    const at = `${G.g.root}/${kind + ':' === R.FIGURE_IMAGE ? '' : `${G.g.version}/`}${GAME_ART}/${file}.rgba`;
    if (file && existsSync(at)) images.set(name, artImage(readFileSync(at)));
  };
  const seen = new Set<string>(), stray = new RegExp(STRAY, 'i');
  // Videos show the picture larger than a watch does, so it is drawn sharper than the server sends it.
  const paint = soloPainter({
    picture: async (l) => {
      for (const m of l.marks) if (m.text && stray.test(m.text.text)) seen.add(`the game shows "${m.text.text}"`);
      for (const m of l.marks) load(m.image);
      return drawPicture(l.marks, l.w, l.h, DPR, images);
    },
  }, { name: G.m.name, version: G.g.version, path: '/' }, SCREEN);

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
    const show = (p: WidgetPicture) => call('show', { image: p.image, w: p.stage!.w, h: p.stage!.h, again: !p.stage!.spots.some((s) => s.again) });
    const note = (what: string, e?: WatchStep) => events.push({ at: f / FPS, what, e });

    // The crown's aim, as WatchAim in apps/ios/Watch/Core/WatchTargets.swift keeps it.
    let aim: number | null = null, was: [number, number] | null = null, drawn: number[] | null = null;
    const mid = (s: WidgetSpot): [number, number] => [s.r[0] + s.r[2] / 2, s.r[1] + s.r[3] / 2];
    const far = (s: WidgetSpot) => Math.hypot(mid(s)[0] - was![0], mid(s)[1] - was![1]);
    async function aimAt(stops: WidgetSpot[], to: number) {
      let i = aim ?? (was ? stops.reduce((b, s, k) => (far(s) < far(stops[b]) ? k : b), 0) : stops.length >> 1);
      const dir = to < i ? -1 : 1;
      for (;;) {
        const next: number[] = await call('aimAt', stops[i]);
        note('crown'); turns.push([f, dir]);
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
      await hold(0.3);
    }

    let pic = await paint(now.frame, G.setup);
    await show(pic);
    await hold(lead);
    for (let k = 0; k < n; k++) {
      if (now.frame.over) throw new Error(`${id}: the game ended after ${k} of ${n} moves`);
      marks[`t${k}`] = k ? f : 0;
      const i = at + k, move = await G.choose(now, i, pick);
      const live = pic.stage!.spots.filter((s) => s.cell !== undefined);
      const path = tapsFor(now.frame, move, live.map((s) => s.cell!));
      for (const [j, cell] of path.entries()) {
        const spots = pic.stage!.spots, spot = spots.find((s) => s.cell === cell);
        if (!spot) throw new Error(`${id}: nothing to tap for ${key(move)}`);
        const stops = spots.filter((s) => (s.cell !== undefined || s.again || s.action) && s.crown !== false);
        if ((crown === true || (Array.isArray(crown) && crown.includes(k))) && stops.includes(spot)) await aimAt(stops, stops.indexOf(spot));
        const [x, y] = await call('mid', spot);
        taps.push({ f, x: x / W, y: y / H });
        aim = null; drawn = null;
        await call('aim', null); await call('press', spot); await call('busy', true);
        await hold(0.15);
        await call('press', null);
        if (j < path.length - 1) {
          now = await R.playMini(G.rules, G.m, now.game, cell, room);
          pic = await paint(now.frame, G.setup);
          await call('busy', false); await show(pic);
          note('turn');
          await hold(0.3);
          continue;
        }
        const e = await G.step(now, move, i, cell);
        marks[`m${k}`] = f;
        note('move', e);
        if (e.after.before && t.hold && k === n - 1) { await show(await paint(e.after.before, G.setup)); continue; }
        if (e.after.before) {
          await show(await paint(e.after.before, G.setup));
          await hold(wait);
          note('settled', e);
        }
        now = e.after;
        pic = await paint(now.frame, G.setup);
        await call('busy', false); await show(pic);
        if (e.over) { marks.over = f; note(e.won ? 'won' : now.frame.winners.length ? 'lost' : 'drawn', e); }
      }
      await hold(k === n - 1 ? tail : gap);
    }
    const heard = wristSounds(events, (x: any) => (x.what === 'turn' ? 'tap' : typeof sound === 'string' ? sound : sound(x.e, x.what === 'settled')));
    saveMeta(id, { slug, frames: f, clip, dpr: DPR, marks, taps, turns, sounds: heard.map(([s, name, force]: any) => ({ f: Math.round(s * FPS), play: [{ name, force, pitch: 0 }] })), seen: [...seen].slice(0, 5), stamp });
  } finally { await page.close(); }
}
