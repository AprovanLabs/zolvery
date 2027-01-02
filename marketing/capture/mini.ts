// Seeded games in mini mode, against computers or at a table with friends. The server's own
// code lays out and draws every picture, for a home screen widget or a watch.
import { existsSync, readFileSync } from 'node:fs';
import { can, GUEST, inApp, LATEST_WIDGET, tableWidget, WIDGET_CONTRACT, WIDGET_STAGE_LEVEL, type WidgetListing, type WidgetPicture, type WidgetSpot } from 'zolvery/platform';
import * as R from 'zolvery/runtime';
import { unpackPixels } from '../../apps/server/src/core/png';
import { drawBoard, drawFace, drawGlance, drawPiece, drawTile } from '../../apps/server/src/previews/draw';
import { GAME_ART, GAME_ICON, GAME_TILE, ICON_SIDE } from '../../apps/server/src/previews/files';
import { artImage, drawPicture, type MarkImage } from '../../apps/server/src/previews/scene';
import { boardCache } from '../../apps/server/src/widgets/boards';
import { entries } from '../../apps/server/src/widgets/entries';
import { gridPicture, type Screen } from '../../apps/server/src/widgets/layout';
import { byKind, listings, sectioned } from '../../apps/server/src/widgets/listing';
import { onWatch, sizeOf, soloPainter, staged } from '../../apps/server/src/widgets/mini';
import { stateSeen } from '../../packages/kit/src/runtime/ahead';
import { miniOfWidget } from '../../packages/kit/src/runtime/mini/check';

import { config, NAMES } from './setup';
import { catalog, sim } from './sim';
import { asTapped, draftMoves, key, moreMoves, partsOf, played, tapsFor } from './taps';
import { STRAY } from './watch';

export const DAY = '2027-01-01';
/** A large widget on a 402-point iPhone, in points. */
export const WIDGET = { w: 346, h: 362 };
export const WATCH_SCREEN: Screen = { level: WIDGET_STAGE_LEVEL, room: [199, 179], surface: 'watch', picker: true, mini: true };
// WidgetRoom in apps/ios/Board/WidgetStage.swift keeps 10 points at the sides and top and 4 below.
export const PHONE_SCREEN: Screen = { level: WIDGET_STAGE_LEVEL, room: [WIDGET.w - 20, WIDGET.h - 14], surface: null, picker: true, mini: true };

const byVersion = new Map<string, any>(catalog.map((g: any) => [g.version, g]));
const file = (v: string, f: string) => `${byVersion.get(v)?.root}/${v}/${f}`;
const icons = new Map<string, any>();
function iconOf(v: string) {
  if (!icons.has(v)) icons.set(v, existsSync(file(v, GAME_ICON)) ? unpackPixels(readFileSync(file(v, GAME_ICON)), ICON_SIDE) : null);
  return icons.get(v);
}
const tileOf = (of: any): string => {
  const png = typeof of === 'string' ? drawTile(of) : existsSync(file(of.version, GAME_TILE)) ? readFileSync(file(of.version, GAME_TILE)) : drawTile(iconOf(of.version) ?? 'plain');
  return 'data:image/png;base64,' + png.toString('base64');
};
const listing = listings(async (of) => tileOf(of));

const pictures = new Map<string, MarkImage | null>();
/** A figure of the kit, or one of the pictures in a game's `art/` folder. */
function artOf(image: string, v?: string): MarkImage | null {
  const figure = image.startsWith(R.FIGURE_IMAGE);
  if (!figure && !(image.startsWith(R.ART_IMAGE) && v && byVersion.has(v))) return null;
  const name = `${GAME_ART}/${image.slice((figure ? R.FIGURE_IMAGE : R.ART_IMAGE).length)}.rgba`;
  const at = figure ? `${(byVersion.get(v ?? '') ?? catalog[0]).root}/${name}` : file(v!, name);
  if (!pictures.has(at)) pictures.set(at, existsSync(at) ? artImage(readFileSync(at)) : null);
  return pictures.get(at)!;
}

/** Draws as the server does. Videos show pictures larger than a device does, so they are drawn sharper. */
export function art(k: number) {
  const seen = new Set<string>(), stray = new RegExp(STRAY, 'i');
  const draw: any = {
    picture: async (l: any, _: number, o: any = {}) => {
      const images = new Map<string, MarkImage>(), px = o.icon && iconOf(o.icon);
      if (px) images.set('icon', { px, side: ICON_SIDE });
      for (const m of l.marks) {
        if (m.text && stray.test(m.text.text)) seen.add(`the game shows "${m.text.text}"`);
        const img = m.image && artOf(m.image, o.icon);
        if (img) images.set(m.image, img);
      }
      return drawPicture(l.marks, l.w, l.h, k, images);
    },
    board: (b: any, a: any) => drawBoard(b, a, 960),
    piece: drawPiece, face: (f: any) => drawFace(f, 96), glance: drawGlance,
    tile: async (of: any) => tileOf(of), icon: async (v: string) => iconOf(v), faceOf: async () => null, pixels: async () => null, summary: async () => null,
  };
  return { draw, seen };
}

/** Games a home screen widget offers. */
export const miniGames = () => catalog.filter((g: any) => g.mini && inApp(g) && can(GUEST, 'game.view', g) && R.fitsWidget(g.manifest));

/** The picker's pages for someone signed out, in the server's order. */
export async function pickerPages(): Promise<{ title: string; games: WidgetListing[] }[]> {
  const C = WIDGET_CONTRACT, at = (g: any) => g.mini.order ?? Number.MAX_SAFE_INTEGER;
  const found = miniGames().sort((a: any, b: any) => at(a) - at(b) || a.manifest.name.localeCompare(b.manifest.name)).slice(0, C.listedMore);
  const items = await Promise.all(found.map(async (g: any) => ({ g, item: await listing.gameListing(g) })));
  const all = sectioned([], items.length > C.listed ? byKind(items) : items.map((i) => i.item), C.listedMore);
  const pages: { title: string; games: WidgetListing[] }[] = [];
  for (const g of all) {
    const title = g.section ?? 'Choose a game', last = pages.at(-1);
    if (last && last.title === title && last.games.length < 9) last.games.push(g); else pages.push({ title, games: [g] });
  }
  return pages;
}

/** One of your moves. `mid` is the state right after it, `b` after the others answered. `next` counts the moves offered then. */
export type MiniStep = { i: number; move: any; a: any; mid: any; b: any; moves: any[]; next: number; over: boolean; won: boolean; after: R.MiniPlayed; replies?: Reply[]; from?: R.MiniPlayed; way?: any[]; log?: any[]; landed?: any };
/** A move somebody else at the table made, with the match after it and every move that took. */
export type Reply = { seat: number; move: any; match: any; log: any[] };
/** Chooses your move from those offered. Returning nothing lets the game's bot choose. */
export type Choose = (state: any, moves: any[], i: number) => any;
export type MiniLog = { seed: number; steps: MiniStep[]; won: boolean; over: boolean; opening?: any[] };

/** Whether a game can be played with friends in a widget. */
export const hasFriends = (g: any) => R.hasTables(g.manifest) && R.seatsFit(g.manifest, R.seatsFor(g.manifest, R.tableMinimum(g.manifest)));

/**
 * A game in mini mode. Alone it plays against computers. With `friends` it is a casual match
 * at a table, where you sit first and the game's bot plays for the others.
 */
export async function miniGame(slug: string, o: { screen?: Screen; friends?: boolean; names?: string[]; settings?: any; level?: string; salt?: string; strict?: boolean } = {}) {
  const g = catalog.find((x: any) => x.slug === slug);
  if (!g?.mini) throw new Error(`${slug} has no mini game`);
  const s = sim(slug), screen = o.screen ?? PHONE_SCREEN, size = sizeOf(screen), { room } = size;
  const grid = !staged(g.mini, screen);
  if (grid && onWatch(screen)) throw new Error(`${slug} isn't on the watch's list`);
  if (o.friends && !hasFriends(g)) throw new Error(`${slug} has no matches with friends`);
  const setup = await R.miniSetup(s.rules, s.m, { seed: await R.deriveSeed('widgets', g.version), day: DAY });
  const names: string[] = o.names ?? NAMES;
  const moves = (p: R.MiniPlayed): any[] => (p.frame.over ? [] : R.miniMoves(p.frame.shown));
  const table = { count: R.seatsFor(s.m, R.tableMinimum(s.m)), shared: true, names, settings: o.settings ?? {} };

  // ---- The moment one seat sees

  const look = async (match: any, me: number, held: any = {}): Promise<R.MiniPlayed> => {
    const r = await R.seatMini(s.rules, s.m, match, me, { held, cell: null, room });
    return { game: { match, held: r.held }, frame: r.frame };
  };
  const chrome = { name: s.m.name, icon: 'icon', names: o.friends ? names : R.botNames(R.seatsFor(s.m, setup.players ?? 2)), people: !!o.friends, picker: !onWatch(screen), opens: !onWatch(screen), tool: o.friends ? null : { again: true as const, label: 'New game' } };
  /** Where a grid widget's cells lead. */
  const gridTaps = async (match: any, me: number) => {
    const w = await s.rules.widget(match, await stateSeen(s.rules, match, me, s.m.hasView), me, false);
    const at = (i: number) => (w.flip ? w.board.cells.length - 1 - i : i);
    return w.moves.map((x: any) => ({ move: x.move, path: x.from === undefined ? [at(x.to)] : [at(x.from), at(x.to)] }));
  };
  const liveOf = (f: R.MiniFrame) => {
    const memo = new Map<string, number[]>();
    return (held: R.MiniHeld) => {
      const k = key(held);
      if (!memo.has(k)) memo.set(k, R.layMini({ ...f, held }, setup, size, chrome).areas.flatMap((a) => (a.cell === undefined ? [] : [a.cell])));
      return memo.get(k)!;
    };
  };
  /** The taps that play `move` from here. `live` replaces the cells the first layout offers. */
  async function taps(p: R.MiniPlayed, move: any, live?: number[]): Promise<number[] | null> {
    if (grid) return (await gridTaps(p.game.match, p.frame.me)).find((t: any) => key(t.move) === key(move))?.path ?? null;
    const of = liveOf(p.frame), first = key(p.frame.held);
    return tapsFor(p.frame.shown, p.frame.held, move, (h) => (live && key(h) === first ? live : of(h)));
  }

  // ---- Choosing

  const legal = async (match: any, seat: number, move: any) => (await s.rules.call('move', { match, seat, move })).ok;
  /** The bot's move, or the nearest one the view offers. `way` holds draft changes that lead to it. */
  async function plan(p: R.MiniPlayed, i: number, pick?: Choose, strength = 'medium'): Promise<{ move: any; way: any[] }> {
    const all = moves(p), f = p.frame, match = p.game.match;
    const own = pick?.(match.state, all, i);
    if (own) return { move: own, way: [] };
    const bot = await s.bot(match, f.me, strength);
    const hit = all.find((m) => key(m) === key(bot));
    if (o.strict) { if (!all.length) throw new Error(`${slug} offers no move on the watch`); return { move: hit ?? all[0], way: [] }; }
    if (hit && (await taps(p, hit))) return { move: hit, way: [] };
    if (bot) for (const m of [bot, ...partsOf(bot, all)]) {
      const near = grid ? m : asTapped(f.shown, m), path = await taps(p, near);
      const real = path && (grid ? near : played(f.shown, f.held, path));
      if (real && (await legal(match, f.me, real))) return { move: real, way: [] };
    }
    // Turns built in a draft: try the changes on offer until one leads to the bot's move.
    if (f.shown.draft && !grid) {
      const queue: { p: R.MiniPlayed; way: any[] }[] = [{ p, way: [] }], seen = new Set<string>();
      let any: { move: any; way: any[] } | null = null;
      for (let n = 0; queue.length && n < 24; n++) {
        const cur = queue.shift()!;
        for (const d of draftMoves(cur.p.frame.shown).slice(0, 8)) {
          if (seen.has(key(d)) || !(await taps(cur.p, d))) continue;
          seen.add(key(d));
          const next = await look(match, f.me, (await draft(cur.p, d)).game.held), way = [...cur.way, d], there = moves(next);
          if (bot && ((there.some((m) => key(m) === key(bot))) || (await taps(next, bot)))) return { move: bot, way };
          if (!any && there.length && !all.length) any = { move: there[0], way };
          if (way.length < 4) queue.push({ p: next, way });
        }
      }
      if (any) return any;
    }
    for (const m of [...all, ...moreMoves(f.shown)].slice(0, 60)) if ((await taps(p, m)) && (await legal(match, f.me, m))) return { move: m, way: [] };
    throw new Error(`${slug} offers no move here`);
  }
  const choose = async (p: R.MiniPlayed, i: number, pick?: Choose) => (await plan(p, i, pick)).move;
  async function draft(p: R.MiniPlayed, d: any): Promise<R.MiniPlayed> {
    const path = (await taps(p, d))!;
    let held: any = p.game.held;
    for (const cell of path) held = (await R.seatMini(s.rules, s.m, p.game.match, p.frame.me, { held, cell, room })).held;
    return look(p.game.match, p.frame.me, held);
  }

  // ---- Playing

  /** Plays `move` and the moves that follow it without a decision, as a widget does at a table. */
  async function land(match: any, seat: number, move: any, log?: any[]) {
    match = await s.move(match, move, seat); log?.push({ seat, move });
    for (let k = 0; k < 3 && !grid && !match.result && match.turn.includes(seat); k++) {
      const next = (await R.seatMini(s.rules, s.m, match, seat, { cell: null, room, follow: true })).move;
      if (!next) break;
      match = await s.move(match, next, seat); log?.push({ seat, move: next });
    }
    return match;
  }
  /** What another seat plays. */
  async function reply(match: any, seat: number, i: number) {
    const p = await look(match, seat);
    try { return (await plan(p, i, undefined, o.level ?? 'easy')).move; } catch { return s.bot(match, seat, o.level ?? 'easy'); }
  }
  /** Lets the others play until it is your turn. */
  async function others(match: any, i: number, log?: any[]) {
    const replies: Reply[] = [];
    for (let k = 0; k < 60 && !match.result && !match.turn.includes(0) && match.turn.length; k++) {
      const seat = match.turn[0], move = await reply(match, seat, i), mine: any[] = [];
      if (!move) break;
      match = await land(match, seat, move, mine);
      log?.push(...mine);
      replies.push({ seat, move, match, log: mine });
    }
    return { match, replies };
  }

  const seedOf = (seed: number) => R.deriveSeed(o.salt ?? 'zolvery-widget', slug, String(seed));
  let gridSetup: any;
  /** A grid widget's moment in the shape of a mini one. */
  async function gridMoment(r: any): Promise<R.MiniPlayed & { grid: any }> {
    const match = r.game.match, shown = miniOfWidget(await s.rules.widget(match, await stateSeen(s.rules, match, 0, s.m.hasView), 0, false));
    const frame = R.miniFrame(s.m, match, 0, shown, {});
    return { game: { match, held: {} }, frame, ...(r.before ? { before: frame } : {}), grid: r };
  }

  async function start(seed: number, log?: any[]): Promise<R.MiniPlayed> {
    if (o.friends) {
      const m = await s.rules.call('start', await config(slug, s.m, { ...table, seed }));
      return look((await others(m, 0, log)).match, 0);
    }
    if (grid) { const r = await R.startWidget(s.rules, s.m, { seed: await seedOf(seed), day: DAY }); gridSetup = r.setup; return gridMoment(r); }
    return R.startMini(s.rules, s.m, { seed: await seedOf(seed), day: DAY, room, setup });
  }

  /** Taps a cell that makes no move. */
  async function select(p: R.MiniPlayed, cell: number): Promise<R.MiniPlayed> {
    if (o.friends) {
      const r = await R.seatMini(s.rules, s.m, p.game.match, p.frame.me, { held: p.game.held, cell, room });
      return { game: { match: p.game.match, held: r.held }, frame: r.frame };
    }
    if (grid) return gridMoment(await R.tapWidget(s.rules, s.m, (p as any).grid.game, cell));
    return R.playMini(s.rules, s.m, p.game, cell, room);
  }

  async function step(p: R.MiniPlayed, move: any, i: number, cell: any = move): Promise<MiniStep> {
    const a = p.game.match;
    let after: R.MiniPlayed, mid: any, more: any = {};
    if (o.friends) {
      const log: any[] = [], landed = await land(a, 0, move, log);
      const r = await others(landed, i);
      mid = landed.state; more = { replies: r.replies, log, landed };
      after = await look(r.match, 0, R.carryMini(p.game.held));
    } else {
      after = grid ? await gridMoment(await R.tapWidget(s.rules, s.m, (p as any).grid.game, (await taps(p, move))!.at(-1)!)) : await R.playMini(s.rules, s.m, p.game, cell, room);
      if (after.feel) throw new Error(`${slug} refused ${key(move)}`);
      mid = after.before ? (await s.move(a, move, p.frame.me)).state : after.game.match.state;
    }
    return { i, move, a: a.state, mid, b: after.game.match.state, moves: moves(p), next: moves(after).length, over: after.frame.over, won: after.frame.won, after, ...more };
  }

  /** Plays your next move unseen. */
  async function auto(p: R.MiniPlayed, i: number, pick?: Choose) {
    const { move, way } = await plan(p, i, pick), from = p;
    for (const d of way) p = await draft(p, d);
    if (grid && !o.friends) { const path = (await taps(p, move))!; for (const c of path.slice(0, -1)) p = await select(p, c); }
    return { ...(await step(p, move, i)), from, way };
  }

  /** Plays a whole game and lists your moves. */
  async function play(seed: number, pick?: Choose, max = 200): Promise<MiniLog> {
    const steps: MiniStep[] = [];
    const opening: any[] = [];
    let p = await start(seed, opening);
    while (!p.frame.over && steps.length < max) {
      let e: MiniStep;
      try { e = await auto(p, steps.length, pick); } catch (err) { if (o.strict) throw err; break; }
      steps.push(e); p = e.after;
    }
    return { seed, steps, won: p.frame.won, over: p.frame.over, opening };
  }

  /** Prints the best windows of `n` moves over many seeds. `rate` gives 0 to leave one out. */
  async function search(n: number, rate: (w: MiniStep[], log: MiniLog) => number, { seeds = 60, pick, top = 8, show, max }: { seeds?: number; pick?: Choose; top?: number; max?: number; show?: (e: MiniStep) => any } = {}) {
    const out: [number, string][] = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const log = await play(seed, pick, max);
      for (let at = 0; at + n <= log.steps.length; at++) {
        const w = log.steps.slice(at, at + n), r = rate(w, log);
        if (r > 0) out.push([r, `${r.toFixed(1)}  seed ${seed}, at ${at}  ${w.map((e) => (show ? show(e) : key(e.move))).join(' | ')}`]);
      }
    }
    out.sort((x, y) => y[0] - x[0]);
    console.log(out.slice(0, top).map((o) => o[1]).join('\n') || 'nothing found');
  }

  /** Every move from the start of a match with friends up to your move `at`, for replaying it in the app. */
  const history = (log: MiniLog, at: number): any[] => [...(log.opening ?? []), ...log.steps.slice(0, at).flatMap((e) => [...e.log!, ...e.replies!.flatMap((r) => r.log)])];

  /** Draws moments of a game against computers. */
  function painter(draw: any) {
    const paint = soloPainter(draw, { name: s.m.name, version: g.version, path: `/play/${slug}` }, screen);
    return async (p: R.MiniPlayed, before = false): Promise<Shot> => {
      if (!grid) return shotOf(await paint(before ? p.before! : p.frame, setup));
      const r = (p as any).grid, f = before ? r.before : r.frame;
      return shotOf({ ...gridPicture(draw, f, gridSetup.art), pieces: f.sides.map((x: any) => drawPiece(x, gridSetup.art, 96).toString('base64')) }, s.m.name, before);
    };
  }

  return { slug, g, m: s.m, rules: s.rules, setup, screen, size, grid, friends: !!o.friends, names, table, start, moves, plan, choose, draft, taps, select, step, auto, play, search, look, land, reply, history, painter };
}
export type MiniGame = Awaited<ReturnType<typeof miniGame>>;

// ---- Pictures

/** A picture ready to show. A grid widget's cells and bar buttons become spots too. */
export type Shot = { image: string; w: number; h: number; spots: WidgetSpot[]; bar?: any };

function shotOf(p: WidgetPicture & { pieces?: string[]; refresh?: number; action?: any }, name = '', waiting = false): Shot {
  if (p.stage) return { image: p.image, w: p.stage.w, h: p.stage.h, spots: p.stage.spots };
  // Standing in apps/ios/Board/WidgetGame.swift.
  const count = Math.max(1, Math.min(4, p.pieces?.length ?? 2)), up = p.over ? undefined : p.up, winner = p.over ? p.winner : undefined;
  const other = count > 1 ? Math.max(1, up ?? winner ?? 1) : null;
  const side = (i: number) => ({ img: p.pieces?.[i], score: p.scores?.[i], look: p.over ? (winner == null ? 'plain' : winner === i ? 'winner' : 'waiting') : up === i ? 'active' : 'waiting' });
  let text = '', quiet = false, dots = false;
  if (p.over) text = p.result ?? (winner != null ? (winner === 0 ? 'You won' : 'Computer won') : (p.note ?? 'Draw'));
  else if (p.refresh != null) { if (p.note) text = p.note; else { text = p.title ?? name; quiet = true; } }
  else if (up) dots = true;
  else if (p.note) text = p.note;
  else if (!waiting && p.title) { text = p.title; quiet = true; }
  else if (up == null) text = 'No moves left';
  else { text = name; quiet = true; }
  const button = p.action === undefined ? { icon: 'again', loud: p.over } : p.action ? { icon: p.action.icon, loud: !!p.action.strong } : null;
  const c = 100;
  const spots: WidgetSpot[] = p.taps.map((i) => ({ r: [(i % p.cols) * c, Math.floor(i / p.cols) * c, c, c], label: '', cell: i }));
  spots.push({ r: [0, 0, 0, 0], label: 'bar:pick', pick: true }, { r: [0, 0, 0, 0], label: 'bar:open', open: '/' });
  return { image: p.image, w: p.cols * c, h: p.rows * c, spots, bar: { mine: side(0), theirs: other == null ? null : side(other), text, quiet, dots, button } };
}

// ---- Matches with friends, answered by the server's own widget code

/** Tables held in memory, and widgets that show them as `POST /api/widgets/:entry` does. */
export async function tables(draw: any) {
  const all = new Map<string, { G: MiniGame; match: any; mover: number | null; at: number }>();
  const games = new Map<string, MiniGame>();
  const who = (seat: number) => `p${seat}`;
  let clock = Date.now() - 3600e3;
  const record = (id: string) => {
    const { G, match, at } = all.get(id)!;
    return { id, game: G.slug, version: G.g.version, manifest: G.m, status: match.result ? 'finished' : 'open', casual: true, ranked: false, device: false, daily: false, solo: false,
      seats: match.seats.map((x: any, i: number) => ({ player: who(i), name: x.name, bot: null })), match, result: match.result ?? null, touchedAt: at, endedAt: match.result ? at : null };
  };
  const brief = (id: string) => {
    const { G, match, at, mover } = all.get(id)!, r = match.result;
    return { id, game: G.slug, title: G.m.name, pace: 'unhurried', status: r ? 'over' : 'playing', host: { id: who(0), name: match.seats[0].name },
      players: match.seats.map((x: any, i: number) => ({ id: who(i), ready: false, name: x.name })), free: 0,
      match: { id, seq: match.seq, seats: match.seats.map((x: any, i: number) => ({ player: who(i), name: x.name, bot: false })), turn: r ? [] : [...match.turn], mover, at,
        winners: r ? [...r.winners] : null, ...(G.m.coop || r?.coop ? { coop: true } : {}), ...(r?.coop ? { outcome: r.coop } : {}) } };
  };
  const set = (id: string, match: any, mover: number | null = null) => Object.assign(all.get(id)!, { match, mover, at: (clock += 1000) });
  const services: any = {
    matches: { key: async () => '00'.repeat(32), rules: async (v: string) => games.get(v)!.rules,
      observe: async (r: any, player: string | null) => ({ state: await stateSeen(games.get(r.version)!.rules, r.match, player === null ? null : +player.slice(1), r.manifest.hasView) }) },
    tables: {
      recent: async (a: any) => [...all].filter(([, t]) => t.match.seats[+a.id.slice(1)]).map(([id, t]) => ({ brief: brief(id), game: t.G.g, ranked: false, ended: t.match.result ? t.at : null, rematch: !!t.match.result })),
      read: async (_: any, id: string) => ({ brief: brief(id), game: all.get(id)!.G.g, record: record(id) }),
      rematch: async () => {},
    },
    moves: { allowed: () => true, play: async (a: any, _: any, id: string, move: any, seq: number) => {
      const t = all.get(id)!, seat = +a.id.slice(1);
      if (t.match.seq !== seq) return { ok: false, stale: true, record: record(id) };
      const r = await t.G.rules.call('move', { match: t.match, seat, move });
      if (!r.ok) return { ok: false, reason: r.reason, record: record(id) };
      set(id, r.match, seat);
      return { ok: true, record: record(id) };
    } },
    'widget-keys': { everyone: () => true },
  };
  const app: any = { services: { get: (k: any) => services[k.name], find: (k: any) => services[k.name] }, catalog: { rules: async (v: string) => { const g = byVersion.get(v); return readFileSync(g.root + g.rules.replace(/^\/g/, ''), 'utf8'); } } };
  const admit: any = Object.assign((_: any, __: any, fn: any) => fn(), { left: () => 1 });
  const minis: any = { on: () => true, listing: async (v: string) => byVersion.get(v).mini, kept: (v: string) => games.get(v)!.setup, keep: () => {} };
  const filled = await entries(app, { draw, admit, listing, boards: boardCache(), minis });
  let n = 0;
  return {
    add(G: MiniGame, match: any) { const id = `t${++n}`; games.set(G.g.version, G); all.set(id, { G, match, mover: null, at: (clock += 1000) }); return id; },
    set, get: (id: string) => all.get(id)!.match,
    /** One device of the player in `seat`, pinned to a table or following the latest. */
    device(seat: number, screen: Screen, id?: string) {
      const holder: any = { id: `k${seat}-${++n}`, actor: { ...GUEST, id: who(seat) } };
      const ctx: any = { params: { slug: id ? tableWidget(id) : LATEST_WIDGET }, req: {} };
      let token: string | undefined, shot: Shot;
      const ask = async (more: any = {}) => {
        const r: any = await filled.answer(ctx, holder, { ...(token ? { token } : {}), ...more }, screen);
        if (r.card) throw new Error(`The widget shows "${r.card.title}"`);
        if (!r.same) { token = r.token; shot = shotOf(r, r.game.name); }
        return shot;
      };
      return { look: () => ask(), tap: (cell: number) => ask({ cell }), act: (action: string) => ask({ action }) };
    },
  };
}

