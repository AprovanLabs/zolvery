// Single-game videos of mini games in a home screen widget. A spec names a concept, and the
// concept decides what happens in each of the three parts. Every device is recorded on its own
// track, and compose/stage/devices.js arranges the tracks and moves the camera.
import { linkSync, rmSync, writeFileSync } from 'node:fs';
import { tablePath, type WidgetSpot } from 'zolvery/platform';
import * as R from 'zolvery/runtime';
import { dir, FPS, frameFile, WORK } from '../kit/env.mjs';
import { launch, serve } from '../kit/server.mjs';
import { BODY, FORMATS, LATER, series, SKIP } from '../kit/series.mjs';
import { fresh, saveMeta } from '../kit/takes.mjs';
import { get, post } from './app';
import type { Cap } from './lib';
import { art, type Choose, hasFriends, type MiniGame, miniGame, miniGames, type MiniLog, type MiniStep, PHONE_SCREEN, pickerPages, type Shot, tables, WATCH_SCREEN } from './mini';
import { onPhone } from './phone';
import { grabber } from './recorder';
import { sim } from './sim';
import type { Video } from './spec';
import { key } from './taps';
import { watch } from './watch';
import { crownAim, type Sound, WRIST } from './wrist';

export type Concept = 'home' | 'friends' | 'wrist';
const PART = BODY / FORMATS.walkthrough.parts;
const PHONE = { w: 402, h: 874 }, DPR = 2.5;

/** One game's video in a home screen widget. Everything left out has a default. */
export type WidgetVideo = Pick<Video, 'mood' | 'quiet'> & {
  /** `home` plays alone and picks another game, `friends` trades turns and opens the app, `wrist` carries one match between widget and watch. */
  concept?: Concept;
  hook?: string;
  caption?: string;
  /** A caption for each part. An empty one keeps the concept's own. */
  caps?: (string | null | undefined)[];
  /** Without a seed the first of several that ends in a win is used. */
  seed?: number;
  /** Moves of yours played before filming. Negative counts from the end. By default the video ends with the game. */
  at?: number;
  /** How many of your moves each part shows. In `home` the second count is for the other game. */
  n?: number[];
  choose?: Choose;
  sound?: Sound;
  /** `home`: the game picked in the second part. */
  other?: string;
  /** `friends`: settings of the match, and how strong the friends play. */
  settings?: any;
  level?: string;
  /** `friends`: where a finger goes in the full app for a move, as a selector or [selector, nth]. */
  tap?: (e: MiniStep) => string | [string, number] | undefined;
  /** `wrist`: aims with the Digital Crown. On by default. */
  crown?: boolean;
  find?: Record<string, (g: MiniGame, ...args: string[]) => any>;
};
export const widgetVideo = (v: WidgetVideo) => ({ ...v, on: 'widget' as const });

const CONCEPTS: Record<Concept, { hook: string; caption: (name: string) => string; caps: (friend: string, over: boolean) => string[]; n: number[]; least: number[] }> = {
  home: { hook: 'Play right on your home screen', caption: (n) => `Play ${n} in a widget on your home screen without opening the app.`,
    caps: () => ['No need to open the app', 'Switch to another game in the widget', 'Your game waits where you left it'], n: [3, 0, 2], least: [1, 0, 1] },
  friends: { hook: 'A match with a friend on your home screen', caption: (n) => `Keep a game of ${n} going with a friend from a widget on your home screen.`,
    caps: (f, over) => ['Take your turn in the widget', `${f} answers from their home screen`, over ? 'Open the app to finish the same game' : 'Carry on with the same game in the app'], n: [1, 0, 1], least: [1, 0, 1] },
  wrist: { hook: 'One match on your phone and your watch', caption: (n) => `Take one turn of ${n} on your home screen and the next on your Apple Watch.`,
    caps: (_, over) => ['Take a turn on your home screen', 'Take the next one on your watch', over ? 'Finish it back on your phone' : 'Carry on back on your phone'], n: [1, 1, 1], least: [1, 1, 1] },
};
const SOUNDS: Record<string, string> = { cards: 'card', dice: 'roll', word: 'tap', trivia: 'tap', logic: 'place', board: 'place', party: 'flip' };
/** Games that read well in a move or two, for the second part of `home`. */
const OTHERS = ['color-claim', 'three-peaks', 'star-battle', 'four-in-a-row', 'word-fit', 'mancala', 'wider-tower', 'binary-puzzle', 'checkers', 'long-crossing', 'eightfold', 'capture-go', 'hidden-phrase'];

const find = (slug: string) => {
  const g = miniGames().find((x: any) => x.slug === slug);
  if (!g) throw new Error(`${slug} isn't offered in the home screen widget`);
  return g;
};
/** Whether a game films alone. With three or more seats the computers are called "Bot". */
const alone = (g: any) => !(hasFriends(g) && R.seatsFor(g.manifest, 2) > 2);

/** The concepts a game can be filmed in, the usual one first. */
export function conceptsFor(slug: string): Concept[] {
  const g = find(slug), two = hasFriends(g);
  return [...(two && R.seatsFor(g.manifest, 2) >= 2 ? ['friends' as const] : []), ...(alone(g) ? ['home' as const] : []), ...(two && g.mini.watch ? ['wrist' as const] : [])];
}
function conceptOf(slug: string, v: WidgetVideo): Concept {
  const all = conceptsFor(slug), c = v.concept ?? all[0];
  if (!c) throw new Error(`${slug} fits no widget concept`);
  if (!all.includes(c)) throw new Error(`${slug} can't be filmed as "${c}". It takes ${all.join(', ')}`);
  return c;
}
export const widgetGame = (slug: string, v: WidgetVideo = {}) => miniGame(slug, { friends: conceptOf(slug, v) !== 'home', settings: v.settings, level: v.level });

/** Expands a spec into the one take and three parts the series expects. */
export function widgetPlan(slug: string, v: WidgetVideo) {
  const c = conceptOf(slug, v), C = CONCEPTS[c], name = find(slug).manifest.name;
  const { on, hook, caption, caps, mood, quiet, find: search, ...take } = v as any;
  const extra = Object.keys(take).filter((k) => !['concept', 'seed', 'at', 'n', 'choose', 'sound', 'other', 'settings', 'level', 'tap', 'crown'].includes(k));
  if (extra.length) throw new Error(`${slug}: widgetVideo has no field ${extra.join(', ')}`);
  return {
    on: 'widget', concept: c, mood, quiet, find: search,
    hook: hook ?? C.hook, caption: caption ?? C.caption(name),
    takes: { a: { ...take, concept: c } },
    parts: C.n.map((_, i) => ({ take: 'a', from: `p${i}`, to: i < 2 ? `p${i + 1}` : 'end', cap: caps?.[i] || undefined, cut: false })),
  };
}

// ---- Choosing what to film

/** Plays seeds until one ends in a win, within a budget of time. */
async function cast(G: MiniGame, v: WidgetVideo, need: number, budget = 25000): Promise<MiniLog> {
  if (v.seed !== undefined) return G.play(v.seed, v.choose, v.at !== undefined && v.at >= 0 ? v.at + need + 12 : 160);
  const t0 = Date.now();
  let best: MiniLog | null = null;
  const worth = (l: MiniLog) => (l.steps.length >= need ? 4 : 0) + (l.won ? 2 : l.over ? 1 : 0);
  for (let seed = 1; seed <= 12; seed++) {
    const l = await G.play(seed, v.choose, 240);
    if (!best || worth(l) > worth(best)) best = l;
    if (worth(l) === 6 || Date.now() - t0 > budget || (!l.over && seed >= 2)) break;
  }
  if (!best!.steps.length) throw new Error(`${G.slug} offers no move to film`);
  return best!;
}

const tapsIn = async (G: MiniGame, e: MiniStep) => {
  let p = e.from!, n = 0;
  for (const d of e.way ?? []) { n += (await G.taps(p, d))?.length ?? 1; p = await G.draft(p, d); }
  return n + ((await G.taps(p, e.move))?.length ?? 1);
};
/** Roughly how long one move takes on screen. */
const cost = (taps: number, e: MiniStep) => 0.15 + (taps - 1) * (taps > 3 ? 0.22 : 0.4) + (e.after.before || e.replies?.length ? 0.5 : 0) + 0.6;

/** Splits moves over the parts: as many as fit each part's seconds, ending with the game when it ends. */
async function split(G: MiniGame, log: MiniLog, v: WidgetVideo, c: Concept, room: number[]) {
  // In `home` the second part's moves belong to the other game.
  const C = CONCEPTS[c], L = log.steps.length, want = C.n.map((n, i) => (c === 'home' && i === 1 ? 0 : v.n?.[i] ?? n));
  const fixed = v.at !== undefined && v.at >= 0 ? v.at : null;
  const probe = Math.max(0, Math.min(L - 1, fixed ?? L - 3));
  const each = await Promise.all(log.steps.slice(probe, probe + 3).map(async (e) => cost(await tapsIn(G, e), e)));
  const avg = each.reduce((a, b) => a + b, 0) / each.length;
  const n = want.map((w, i) => (v.n?.[i] !== undefined || !w ? w : Math.max(C.least[i], Math.min(w, Math.floor(room[i] / avg + 0.35)))));
  const sum = () => n.reduce((a, b) => a + b, 0);
  const avail = fixed === null ? L : L - fixed;
  while (sum() > avail) { const i = n.indexOf(Math.max(...n)); n[i]--; }
  if (n.some((k, i) => k < C.least[i])) throw new Error(`${G.slug} ends after ${L} moves, too few for "${c}"`);
  const at = v.at !== undefined ? (v.at < 0 ? Math.max(0, L + v.at) : v.at) : log.over ? L - sum() : Math.min(L - sum(), 8);
  const out: MiniStep[][] = [];
  let i = at;
  for (const k of n) { out.push(log.steps.slice(i, i + k)); i += k; }
  return out;
}

// ---- Tracks and the script that drives them

type Track = Awaited<ReturnType<typeof track>>;
async function track(take: string, kind: 'phone' | 'watch') {
  const { w, h } = kind === 'phone' ? PHONE : WRIST, dpr = kind === 'phone' ? DPR : 3.5;
  const page = await (await launch()).newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  await page.goto(`${await serve()}/k/capture/${kind === 'phone' ? 'home' : 'wrist'}.html`);
  await page.evaluate(() => Promise.all([500, 600, 700].map((x) => document.fonts.load(`${x} 16px Inter`))));
  const { grab } = await grabber(page, dpr, 92), clip = { x: 0, y: 0, width: w, height: h };
  dir(`${WORK}/takes/${take}`);
  let last: string | null = null, file: string | null = null;
  const t = {
    take, kind, w, h, dpr, clip, taps: [] as any[], turns: [] as number[][], shot: null as unknown as Shot,
    call: (fn: string, ...a: any[]) => { last = file = null; return page.evaluate(([fn, a]: any) => (window as any)[fn](...a), [fn, a]); },
    async show(s: Shot, how?: string) {
      t.shot = s;
      await (kind === 'phone' ? t.call('show', { image: s.image, w: s.w, h: s.h, bar: s.bar }, how) : t.call('show', { image: s.image, w: s.w, h: s.h, again: false }));
    },
    /** Uses a recorded frame as it is. */
    use(f: string) { file = f; last = null; },
    async write(f: number) {
      const to = `${WORK}/${frameFile(take, f)}`;
      if (file ?? last) linkSync((file ?? last)!, to);
      else { writeFileSync(to, await grab(clip)); last = to; }
    },
    close: () => page.close(),
  };
  return t;
}

/** Something that happens, then a wait of `d` seconds. `soft` waits stretch to fill the part. */
type Act = { d: number; soft?: boolean; go?: () => any; each?: (u: number) => any; /** Seconds `go` films by itself. */ own?: number };

function film(tracks: Track[]) {
  const F = {
    f: 0, marks: {} as Record<string, number>, sounds: [] as any[], cam: [] as any[], moves: [] as any[], notes: [] as any[],
    now: 9 * 60 + 41,
    cue(name: string, force = 0.8, delay = 0) { F.sounds.push({ f: F.f, play: [{ name, force, pitch: 0, delay: delay * 1000 }] }); },
    async hold(n: number, each?: (u: number) => any) {
      for (let k = 0; k < n; k++) {
        if (each) await each((k + 1) / n);
        for (const t of tracks) await t.write(F.f);
        F.f++;
      }
    },
    /** Runs a part's acts in exactly the part's length, or a little more when they can't fit. */
    async part(i: number, acts: Act[]) {
      F.marks[`p${i}`] = F.f;
      const fixed = acts.reduce((a, x) => a + (x.soft ? 0 : x.d) + (x.own ?? 0), 0), soft = acts.reduce((a, x) => a + (x.soft ? x.d : 0), 0);
      const k = Math.max(0.45, Math.min(2.6, (PART - fixed) / Math.max(0.01, soft)));
      const total = fixed + soft * k, all = total < PART ? 1 : Math.max(0.8, PART / total);
      const end = F.f + Math.round(Math.max(PART, total * all) * FPS);
      let t = F.f / FPS;
      for (const x of acts) {
        await x.go?.();
        t += x.d * (x.soft ? k : 1) * all;
        await F.hold(Math.max(x.each ? 1 : 0, Math.round(t * FPS) - F.f), x.each);
        if (x.own) t = F.f / FPS;
      }
      await F.hold(Math.max(0, end - F.f));
    },
  };
  return F;
}
type Film = ReturnType<typeof film>;
const wait = (d: number, go?: () => any): Act => ({ d, soft: true, go });
const beat = (d: number, go?: () => any): Act => ({ d, go });
const anim = (d: number, each: (u: number) => any, go?: () => any): Act => ({ d, each, go });
const clockAt = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}`;

async function press(F: Film, t: Track, spot: WidgetSpot | string, d = 0.14): Promise<Act> {
  const [x, y] = await t.call('mid', spot);
  return beat(d, async () => {
    t.taps.push({ f: F.f, x: x / t.w, y: y / t.h });
    if (t.kind === 'watch') await t.call('press', spot);
  });
}
/** Changes what a widget shows with a transition. */
const swap = (F: Film, t: Track, go: () => any, d = 0.36): Act => anim(d, (u) => t.call('mix', u), async () => { F.cue('swish', 0.4); await go(); });
/** Lets minutes pass on every clock, and says so over the first track's clock. */
function later(F: Film, tracks: Track[], mins: number, d = 0.5): Act {
  const from = F.now; F.now += mins;
  return anim(d, async (u) => { for (const t of tracks) await t.call('clock', clockAt(from + Math.round(mins * u))); }, () => { F.notes.push({ f: F.f, take: tracks[0].take, text: `${mins} minutes later` }); F.cue('tick', 0.5); });
}

const spotOf = (s: Shot, cell: number) => {
  const p = s.spots.find((x) => x.cell === cell);
  if (!p) throw new Error(`Nothing to tap at ${cell}`);
  return p;
};
const live = (s: Shot) => s.spots.flatMap((x) => (x.cell === undefined ? [] : [x.cell]));
const control = (s: Shot, what: 'pick' | 'open') => {
  const p = s.spots.find((x) => x[what]);
  if (!p) throw new Error(`The widget has no way to ${what}`);
  return p;
};
const soundOf = (s: Sound, e: MiniStep, reply: boolean) => (typeof s === 'string' ? s : s(e, reply));
const usual = (slug: string) => SOUNDS[series(slug, '').category] ?? 'place';
const ended = (F: Film, e: MiniStep) => { if (e.over) { F.marks.over = F.f; F.cue(e.won ? 'win' : 'end', 0.8, 0.15); } };

/** The acts for one run of taps. `step(cell)` answers each tap before the last with the next picture. */
async function run(F: Film, t: Track, path: number[], step: (cell: number) => Promise<Shot>, crown?: ReturnType<typeof crownAim>) {
  const acts: Act[] = [], pace = path.length > 3 ? [0.08, 0.12] : [0.13, 0.26];
  for (const [j, cell] of path.entries()) {
    const spot = spotOf(t.shot, cell), spots = t.shot.spots;
    if (crown && j === 0) acts.push({ d: 0, own: 0.9, go: () => crown.to(spots, spot) });
    const p = await press(F, t, spot, pace[0]);
    acts.push(crown ? beat(p.d, async () => { await crown.clear(); await p.go!(); }) : p);
    if (j === path.length - 1) break;
    const next = await step(cell);
    acts.push(wait(pace[1], async () => { if (t.kind === 'watch') await t.call('press', null); await t.show(next); F.cue('tap', 0.55); }));
    t.shot = next;
  }
  return acts;
}
const land = (F: Film, t: Track, s: Shot, sound: string, d = 0.6, more?: () => any) => wait(d, async () => { if (t.kind === 'watch') await t.call('press', null); await t.show(s); F.cue(sound, 0.85); more?.(); });

// Scripts are written ahead of filming. While one is written, `t.shot` and the page hold the
// state the script has reached, so taps can be measured. Filming then starts over from the first.

// ---- A game alone

async function solo(F: Film, G: MiniGame, t: Track, draw: any, sound: Sound) {
  const paint = G.painter(draw);
  const show = async (s: Shot) => { await t.show(s); return s; };
  return {
    paint, show,
    async move(e: MiniStep, gap = 0.6): Promise<Act[]> {
      let p = e.from!;
      const acts: Act[] = [];
      const select = async (cell: number) => show(await paint((p = await G.select(p, cell))));
      for (const d of e.way ?? []) {
        const path = (await G.taps(p, d, live(t.shot)))!;
        acts.push(...(await run(F, t, path, select)));
        const s = await select(path.at(-1)!);
        acts.push(wait(0.25, async () => { await t.show(s); F.cue('tap', 0.55); }));
      }
      const path = await G.taps(p, e.move, live(t.shot));
      if (!path) throw new Error(`${G.slug}: no taps make ${key(e.move)}`);
      acts.push(...(await run(F, t, path, select)));
      const done = await paint(e.after);
      if (e.after.before) {
        acts.push(land(F, t, await paint(e.after, true), soundOf(sound, e, false), 0.5));
        acts.push(wait(gap, async () => { await t.show(done); F.cue(soundOf(sound, e, true), 0.6); ended(F, e); }));
      } else acts.push(land(F, t, done, soundOf(sound, e, false), gap, () => ended(F, e)));
      await show(done);
      return acts;
    },
  };
}

// ---- A match with friends

async function match(F: Film, G: MiniGame, first: MiniStep, draw: any, sound: Sound) {
  const T = await tables(draw), id = T.add(G, first.from!.game.match);
  return {
    /** Seats a device at the table. A watch pins the table, a phone follows the latest match. */
    async seat(t: Track, seat: number, g = G) {
      const dev = T.device(seat, t.kind === 'watch' ? WATCH_SCREEN : PHONE_SCREEN, t.kind === 'watch' ? id : undefined);
      const show = async (s: Shot) => { await t.show(s); return s; };
      const start = await show(await dev.look());
      return {
        t, start,
        /** The acts for playing `move` here. `want` is the match it should lead to. */
        async play(move: any, want: any, e: MiniStep, o: { gap?: number; crown?: ReturnType<typeof crownAim>; reply?: boolean } = {}) {
          let p = await g.look(T.get(id), seat);
          const acts: Act[] = [];
          const step = async (cell: number) => { p = await g.select(p, cell); return show(await dev.tap(cell)); };
          const way = o.reply ? [] : e.way ?? [];
          for (const d of way) {
            const path = (await g.taps(p, d, live(t.shot)))!;
            acts.push(...(await run(F, t, path, step)));
            const s = await step(path.at(-1)!);
            acts.push(wait(0.25, async () => { await t.show(s); F.cue('tap', 0.55); }));
          }
          const path = await g.taps(p, move, live(t.shot));
          if (!path && o.reply) { T.set(id, want, p.frame.me); return acts; }
          if (!path) throw new Error(`${G.slug}: no taps make ${key(move)} on the ${t.kind}`);
          acts.push(...(await run(F, t, path, step, o.crown)));
          const s = await show(await dev.tap(path.at(-1)!));
          if (T.get(id).seq !== want.seq) throw new Error(`${G.slug}: the widget didn't play ${key(move)}`);
          acts.push(land(F, t, s, soundOf(sound, e, !!o.reply), o.gap ?? 0.6, () => { if (want.result) ended(F, e); }));
          return acts;
        },
        /** The act in which a move made elsewhere arrives. */
        async arrive(e: MiniStep, gap = 0.6, reply = true): Promise<Act> {
          const s = await show(await dev.look()), over = !!T.get(id).result;
          return wait(gap, async () => { await t.show(s); F.cue(soundOf(sound, e, reply), 0.7); F.moves.push({ f: F.f, take: t.take, pulse: true }); if (over) ended(F, e); });
        },
        /** Catches up unseen. */
        async sync(): Promise<Act> { const s = await show(await dev.look()); return beat(0, () => t.show(s)); },
      };
    },
    /** Plays moves unseen. */
    skip(e: MiniStep) { const r = e.replies!.at(-1); if (r) T.set(id, r.match, r.seat); },
    set: (match: any, seat: number) => T.set(id, match, seat),
  };
}

// ---- Camera. Positions are in points of the scene; `w` and `h` say how much must show.

type View = { x: number; y: number; w: number; h: number };
const look = (F: Film, v: View, over = 0.6, d = 0): Act => beat(d, () => { F.cam.push({ f: F.f, over: Math.round(over * FPS), ...v }); });
/** A view of a phone at `x`, from `top` to `bottom` in its points. */
const span = (x: number, top: number, bottom: number, w = 440, dx = 0): View => ({ x: x + 201 + dx, y: (top + bottom) / 2, w, h: bottom - top });
/** The widget on a phone at `x`, with a little of the home screen around it. */
const near = (x = 0): View => span(x, -30, 480);
/** The whole top of the phone. */
const far = (x = 0): View => span(x, -40, 720);

// ---- Concepts

type Scene = { devices: any[]; parts: Act[][]; friend?: string };

async function home(F: Film, G: MiniGame, v: WidgetVideo, t: Track, draw: any, sound: Sound): Promise<Scene> {
  const log = await cast(G, v, 2);
  const [a, , c] = await split(G, log, v, 'home', [3.5, 1.2, 1.6]);
  const pages = await pickerPages(), pageOf = (s: string) => pages.findIndex((p) => p.games.some((g) => g.slug === s));
  const here = pageOf(G.slug);
  if (here < 0) throw new Error(`${G.slug} isn't in the widget's picker`);

  // Another game on the next page, or failing that on the same one.
  const fits = (s: string) => s !== G.slug && !SKIP.includes(s) && !LATER.includes(s) && miniGames().some((g: any) => g.slug === s && alone(g));
  // Pages that list a game marketing leaves out are passed over.
  const on = (i: number) => (pages[i]?.games.some((g) => SKIP.includes(g.slug)) && i !== here ? [] : (pages[i]?.games ?? []).map((g) => g.slug).filter(fits));
  const ranked = (l: string[]) => [...OTHERS.filter((s) => l.includes(s)), ...l.filter((s) => !OTHERS.includes(s))];
  // The fuller page comes first.
  const beside = [here + 1, here - 1].sort((i, j) => on(j).length - on(i).length).flatMap(on);
  const tries = v.other ? [v.other] : [...ranked(beside.filter((s) => OTHERS.includes(s))), ...beside.filter((s) => !OTHERS.includes(s)).slice(0, 6), ...ranked(on(here))];
  let O: MiniGame | null = null, olog: MiniLog | null = null;
  for (const s of [...new Set(tries)].slice(0, 8)) {
    try {
      const g = await miniGame(s), l = await g.play(v.seed ?? 3, undefined, 14);
      if (pageOf(s) >= 0 && l.steps.length >= 4 && (await tapsIn(g, l.steps[3])) <= (v.other ? 12 : 2)) { O = g; olog = l; break; }
    } catch {}
  }
  if (!O || !olog) throw new Error(`No game to switch to from ${G.slug}`);

  const A = await solo(F, G, t, draw, sound), B = await solo(F, O, t, draw, usual(O.slug));
  const start = await A.show(await A.paint(a[0].from!));
  const page = (i: number, current: string) => ({ ...pages[i], index: i, count: pages.length, current });
  /** Opens the picker, turns to the page of `to`, and chooses it. */
  const pick = async (from: string, to: string, next: Shot, slow: boolean) => {
    let i = pageOf(from);
    const goal = pageOf(to), k = slow ? 1 : 0.6, acts: Act[] = [await press(F, t, control(t.shot, 'pick'))];
    const open = page(i, from);
    await t.call('picker', open);
    acts.push(swap(F, t, () => t.call('picker', open, 'up')), wait(0.7 * k));
    while (i !== goal) {
      const d = goal > i ? 1 : -1, pg = page((i += d), from);
      acts.push(await press(F, t, d > 0 ? 'next' : 'prev'), swap(F, t, () => t.call('picker', pg, d > 0 ? 'next' : 'back'), 0.32), wait(0.6 * k));
      await t.call('picker', pg);
    }
    acts.push(await press(F, t, to), swap(F, t, () => t.show(next, 'down')), wait(0.45 * k));
    await t.show(next);
    return acts;
  };

  const one: Act[] = [look(F, far(), 0), look(F, near(), 1), wait(0.45)];
  for (const e of a) one.push(...(await A.move(e)));
  const kept = t.shot;

  // Starts on a move with a choice in it, past buttons such as "Next".
  let from = Math.min(olog.steps.length - 2, 5);
  const forced = (i: number) => olog!.steps[i].moves.length === 1;
  if (forced(from) && from + 2 < olog.steps.length && !forced(from + 1)) from++;
  const guest = olog.steps.slice(from, from + (v.n?.[1] ?? 1));
  const two = await pick(G.slug, O.slug, await B.paint(olog.steps[from].from!), true);
  for (const e of guest) two.push(...(await B.move(e, 0.7)));

  const three = await pick(O.slug, G.slug, kept, false);
  t.shot = kept;
  for (const e of c) three.push(...(await A.move(e, 0.55)));
  three.push(look(F, span(0, -36, 560), 1.2), wait(1.3));
  await t.show(start);
  return { devices: [{ take: t.take, kind: 'phone' }], parts: [one, two, three] };
}

/** Films the rest of a match in the full app, inside the screen of a real table. */
async function inApp(G: MiniGame, log: MiniLog, steps: MiniStep[], v: WidgetVideo, name: string, time: string, sound: Sound) {
  const { p, close } = onPhone('iphone', 'film', name, {}, {
    time, dpr: DPR,
    path: async (p, host, slug) => {
      const t = await post(host, '/tables', { game: slug, pace: 'unhurried', players: G.table.count, settings: G.table.settings });
      const people = [host];
      for (const who of G.names.slice(1, G.table.count)) { people.push(await p.friend(who)); await post(people.at(-1)!, `/tables/${t.id}/join`); }
      if (!(await get(host, `/tables/${t.id}`)).match) await post(host, `/tables/${t.id}/start`);
      // The screen around the game is the one shown on your turn, so the others play until then.
      const seats: any[] = [];
      for (const q of people) seats[(await get(q, `/tables/${t.id}`)).match.observation.me] = q;
      const S = sim(slug);
      let local = await S.start({ shared: true, count: G.table.count, settings: G.table.settings });
      for (let k = 0; k < 8; k++) {
        const m = (await get(host, `/tables/${t.id}`)).match, o = m.observation;
        if (o.result || o.turn.includes(o.me) || !o.turn.length) break;
        local = { ...local, state: o.state, turn: o.turn };
        const move = await S.bot(local, o.turn[0], 'easy').catch(() => null);
        if (!move || !(await post(seats[o.turn[0]], `/matches/${m.id}/moves`, { move, seq: o.seq }).catch(() => null))?.ok) break;
      }
      return tablePath(t.id);
    },
  });
  const before = G.history(log, steps[0].i), after = G.history(log, steps.at(-1)!.i + 1);
  let meta: any, at = 0, seen: string[] = [];
  try {
    await p.game(G.slug, { seed: log.seed, count: G.table.count, names: G.names, settings: G.table.settings, people: true, speed: 'normal', replay: before, script: after, botDelay: 650 }, async (c: Cap) => {
      await c.skip(1200, 100);
      const w = watch(c);
      const box = await c.page.locator('iframe').boundingBox();
      at = box ? box.y + box.height : 700;
      await c.start(name);
      await w.look();
      await c.rec(0.9);
      for (const e of steps) {
        const [sel, nth] = [v.tap?.(e)].flat() as [string?, number?];
        if (sel && (await c.loc(sel).nth(nth ?? 0).isVisible())) { const m = await c.mid(c.loc(sel).nth(nth ?? 0)); c.tap(m.x, m.y); await c.rec(0.1); }
        c.mark(`m${e.i}`);
        for (const l of e.log!) await c.move(l.move);
        if (e.over && !e.replies!.length) c.mark('over');
        await c.rec(0.6);
        if (e.replies!.length) {
          await c.recUntil(e.over ? c.over : c.myTurn, 2.5);
          if (e.over) c.mark('over');
          await c.rec(0.4);
        }
      }
      await c.rec(1.8);
      await w.look();
      seen = w.seen(); w.stop();
      meta = await c.stop();
    });
  } finally { await close(); }
  if (!meta.sounds.length) meta.sounds = Object.values<number>(meta.marks).map((f) => ({ f, play: [{ name: soundOf(sound, steps[0], false), force: 0.8, pitch: 0 }] }));
  return { meta, at, seen };
}

async function friends(F: Film, G: MiniGame, v: WidgetVideo, t: Track, u: Track, draw: any, sound: Sound, id: string, seen: Set<string>): Promise<Scene> {
  const log = await cast(G, v, 2);
  // The first move filmed must hand the turn over.
  const [a, , c] = await split(G, log, v, 'friends', [3, 0, 2]);
  if (!a.at(-1)!.replies!.length) {
    let i = a.at(-1)!.i;
    while (i > 0 && !log.steps[i].replies!.length) i--;
    if (!log.steps[i].replies!.length) throw new Error(`${G.slug}: nobody answers your moves`);
    const back = a.at(-1)!.i - i;
    if (a[0].i - back < 0) throw new Error(`${G.slug}: nobody answers your moves`);
    for (const l of [a, c]) l.splice(0, l.length, ...l.map((e) => log.steps[e.i - back]));
  }
  const X = 480, M = await match(F, G, a[0], draw, sound);
  const e = a.at(-1)!, who = e.replies![0].seat;
  const me = await M.seat(t, 0), them = await M.seat(u, who);
  const mine = span(0, -90, 480, 440, 30), theirs = span(X, -90, 480, 440, -30);
  const wide: View = { x: (X + 402) / 2, y: 330, w: X + 480, h: 880 };

  const one: Act[] = [look(F, span(0, -100, 700, 440, 200), 0), look(F, mine, 1), wait(0.5)];
  for (const s of a) {
    one.push(...(await me.play(s.move, s.landed, s, { gap: 0.7 })));
    if (s !== e && s.replies!.length) { M.skip(s); one.push(await me.arrive(s), await them.sync()); }
  }
  one.push(look(F, wide, 0.8, 0.5), wait(0.5));

  const two: Act[] = [look(F, theirs, 0.6, 0.45), later(F, [u, t], 6, 0.3), await them.arrive(e, 0.6, false)];
  const shown = e.replies!.filter((r) => r.seat === who);
  for (const r of e.replies!) {
    if (r.seat === who && shown.indexOf(r) < 2) two.push(...(await them.play(r.move, r.match, e, { reply: true, gap: 0.5 })));
    else M.set(r.match, r.seat);
  }
  two.push(await them.sync(), look(F, mine, 0.65, 0.4), later(F, [t, u], 8, 0.3), await me.arrive(e, 0.9));

  const app = await inApp(G, log, c, v, `${id}/app`, clockAt(F.now), sound);
  for (const s of app.seen) seen.add(s);
  const frame = (k: number) => `${WORK}/${frameFile(`${id}/app`, Math.min(app.meta.frames - 1, k))}`;
  const open = control(t.shot, 'open');
  const inside: View = span(0, 90, Math.max(640, Math.min(800, app.at + 10)));
  let f0 = 0;
  const three: Act[] = [wait(0.15), await press(F, t, open, 0.16), look(F, inside, 0.7),
    anim(0.5, (k) => t.call('open', `/w/${frameFile(`${id}/app`, 0)}`, k), () => F.cue('whoosh', 0.5))];
  const skip = 8, rest = app.meta.frames - 1 - skip, long = Math.min(rest / FPS, 3.15), rate = rest / (long * FPS);
  three.push(anim(long, (k) => t.use(frame(skip + Math.round(k * rest))), () => {
    f0 = F.f;
    const at = (f: number) => f0 + Math.round((f - skip) / rate);
    for (const s of app.meta.sounds) if (s.f >= skip) F.sounds.push({ ...s, f: at(s.f) });
    for (const p of app.meta.taps) t.taps.push({ ...p, f: at(p.f) });
    if (app.meta.marks.over !== undefined) F.marks.over = at(app.meta.marks.over);
  }));
  await t.show(me.start); await u.show(them.start);
  return { friend: G.names[who], devices: [{ take: t.take, kind: 'phone', name: 'You' }, { take: u.take, kind: 'phone', x: X, name: G.names[who] }], parts: [one, two, three] };
}

async function wrist(F: Film, G: MiniGame, v: WidgetVideo, t: Track, u: Track, draw: any, sound: Sound): Promise<Scene> {
  const log = await cast(G, v, 3);
  const [a, b, c] = await split(G, log, v, 'wrist', [3, 2.2, 2.4]);
  const W = await miniGame(G.slug, { friends: true, screen: WATCH_SCREEN, settings: v.settings, level: v.level });
  const M = await match(F, G, a[0], draw, sound);
  const me = await M.seat(t, 0), arm = await M.seat(u, 0, W);
  const crown = v.crown === false ? undefined : crownAim({ call: u.call, hold: (s) => F.hold(Math.max(1, Math.round(s * FPS))), step: (d) => { u.turns.push([F.f, d]); F.cue('tick', 0.45); }, turn: 0.22, rest: 0.3, reach: 3 });
  // The watch stands beside the phone, drawn half again as large.
  const S = 1.25, wx = 460, wy = 90, ww = WRIST.w * 1.14 * S, wh = (WRIST.h + WRIST.w * 0.14) * S;
  const both: View = { x: (wx + ww) / 2, y: 300, w: wx + ww + 90, h: 700 };
  const close: View = { x: wx + ww / 2 - 10, y: wy + wh / 2 + 8, w: ww + 100, h: wh + 60 };
  const place = (x: number, y: number, over = 0.6) => beat(0, () => { F.moves.push({ f: F.f, take: u.take, over: Math.round(over * FPS), x, y }); });

  const turn = async (who: typeof me, other: typeof me, e: MiniStep, o: any = {}) => {
    const acts = await who.play(e.move, e.landed, e, { gap: 0.55, ...o });
    acts.push(await other.sync());
    return acts;
  };
  const answer = async (who: typeof me, other: typeof me, e: MiniStep, gap = 0.6) => { if (!e.replies!.length) return []; M.skip(e); return [await who.arrive(e, gap), await other.sync()]; };

  const one: Act[] = [look(F, far(), 0), look(F, near(), 1), wait(0.45)];
  for (const e of a) { one.push(...(await turn(me, arm, e))); if (e !== a.at(-1)) one.push(...(await answer(me, arm, e))); }
  one.push(look(F, both, 0.7), place(wx, wy, 0.7), beat(0.5), wait(0.5));

  const two: Act[] = [look(F, close, 0.6, 0.35)];
  if (a.at(-1)!.replies!.length) two.push(...(await answer(arm, me, a.at(-1)!, 0.8)));
  for (const e of b) { two.push(...(await turn(arm, me, e, { crown, gap: 0.7 }))); if (e !== b.at(-1)) two.push(...(await answer(arm, me, e))); }

  const three: Act[] = [place(wx + 500, wy + 60, 0.6), look(F, near(), 0.65, 0.45)];
  if (b.at(-1)!.replies!.length) three.push(later(F, [t, u], 7, 0.3), ...(await answer(me, arm, b.at(-1)!, 0.5)));
  for (const e of c) { three.push(...(await turn(me, arm, e, { gap: 0.8 }))); if (e !== c.at(-1) || e.over) three.push(...(await answer(me, arm, e))); }
  three.push(look(F, span(0, -36, 540), 1.2), wait(1.1));
  await t.show(me.start); await u.show(arm.start);
  return { devices: [{ take: t.take, kind: 'phone' }, { take: u.take, kind: 'watch', x: wx + 500, y: wy + 60, s: S }], parts: [one, two, three] };
}

export async function recordWidget(slug: string, id: string, v: WidgetVideo, stamp: string) {
  const c = conceptOf(slug, v), G = await widgetGame(slug, v), sound = v.sound ?? usual(slug);
  const { draw, seen } = art(3);
  fresh(id);
  const tracks: Track[] = [];
  try {
    const t = await track(id, 'phone'); tracks.push(t);
    await t.call('setup', { wall: 0 });
    let u: Track | undefined;
    if (c !== 'home') { u = await track(`${id}/b`, c === 'friends' ? 'phone' : 'watch'); tracks.push(u); await (c === 'friends' ? u.call('setup', { wall: 1 }) : u.call('clock', '9:41')); }
    const F = film(tracks);
    const S = c === 'home' ? await home(F, G, v, t, draw, sound) : c === 'friends' ? await friends(F, G, v, t, u!, draw, sound, id, seen) : await wrist(F, G, v, t, u!, draw, sound);
    for (const [i, acts] of S.parts.entries()) await F.part(i, acts);
    await F.hold(1);
    saveMeta(id, { slug, frames: F.f, clip: t.clip, dpr: t.dpr, marks: F.marks, taps: t.taps, sounds: F.sounds.sort((x, y) => x.f - y.f), seen: [...seen].slice(0, 5), stamp,
      caps: CONCEPTS[c].caps(S.friend ?? '', F.marks.over !== undefined), ...(c === 'wrist' ? { stores: 'ios' } : {}),
      scene: { concept: c, cam: F.cam, moves: F.moves, notes: F.notes, devices: S.devices.map((d, i) => ({ x: 0, y: 0, s: 1, ...d, w: tracks[i].w, h: tracks[i].h, taps: tracks[i].taps, turns: tracks[i].turns })) } });
  } finally { for (const t of tracks) await t.close().catch(() => {}); rmSync(`${WORK}/takes/${id}/app`, { recursive: true, force: true }); }
}
