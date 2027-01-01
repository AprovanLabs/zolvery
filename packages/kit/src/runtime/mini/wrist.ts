// Judges whether a game plays well on a watch by playing it there.
import type { Move } from '../../api';
import type { Seed } from '../chance';
import type { Manifest } from '../protocol';
import type { Rules } from '../rules';
import { isDrafting, type MiniSetup, type MiniShown, type Part, SPAN, type Tap } from './check';
import {
  layMini,
  layMiniPlaced,
  type MiniChrome,
  type MiniLayout,
  miniRoom,
  type Placed,
} from './layout';
import type { Rect } from './paint';
import { botNames, type MiniPlayed, playMini, showMini, startMini } from './play';
import { CONTROL, miniMoves, pickMove } from './select';

/**
 * What a game has to meet to be offered on watches. Sizes are points in the
 * 176 by 160 room games are tried in, which the smallest watches show at
 * about 85%.
 */
export const WATCH_FIT = {
  /** Turns played at most. */
  turns: 30,
  /** Half the targets are at least this large. */
  usual: 30,
  /** Targets under this size may touch only along one line. */
  snug: 28,
  /** Targets in one line are at least this wide. */
  line: 20,
  /** The largest share of turns that page. */
  paged: 0.25,
  /** The largest share of turns with small targets touching on two sides. */
  crowded: 0.25,
  /** The largest share of turns that swap the board for buttons. */
  bare: 0.5,
  /** The largest share of turns whose prompt is cut off. */
  cut: 0.2,
  /** The most places the crown steps through on an average turn. */
  stops: 8,
  /** The most taps an average turn takes. */
  taps: 3,
  /** The smallest cells of a board shown only to look at. */
  cell: 16,
};

const WATCH = miniRoom(undefined, true);
const PICTURES = new Set<Part['kind']>([
  'grid',
  'track',
  'scene',
  'table',
  'hand',
  'dice',
  'groups',
]);
const pictured = (s: MiniShown, watch: boolean) =>
  s.parts.some(
    (p) =>
      PICTURES.has(p.kind) &&
      !(watch && p.optional) &&
      // A single row of numbers is a strip of facts more than a board.
      !(p.kind === 'grid' && p.rows === 1 && !watch),
  );

const side = (r: Rect) => Math.min(r.w, r.h);
const gapX = (a: Rect, b: Rect) => Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
const gapY = (a: Rect, b: Rect) => Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);

/** Whether a small target touches others both beside and above or below it. */
function crowded(rs: Rect[]) {
  return rs.some((a) => {
    if (side(a) < WATCH_FIT.line) return true;
    if (side(a) >= WATCH_FIT.snug) return false;
    let across = false;
    let down = false;
    for (const b of rs) {
      if (a === b) continue;
      const [x, y] = [gapX(a, b), gapY(a, b)];
      if (x <= 3 && y < -4) across = true;
      if (y <= 3 && x < -4) down = true;
    }
    return across && down;
  });
}

/** Whether a board shown only to look at comes out too small to read. */
function tiny({ p, r, used }: Placed) {
  if (used.length) return false;
  if (p.kind === 'grid') return Math.min(r.w / p.cols, r.h / p.rows) < WATCH_FIT.cell;
  if (p.kind === 'track') return Math.min(r.w / p.width, r.h / p.height) < WATCH_FIT.cell;
  return false;
}

/** Moves that take back, start over, or ask for help. */
function helper(s: MiniShown, t: Tap) {
  const name = String(t.move?.[0] ?? '');
  if (t.a11y?.icon === 'undo' || t.a11y?.caution || /^(hint|undo|reset|clear|check)$/.test(name))
    return true;
  const at = t.path[0];
  const p = s.parts[Math.floor(at / SPAN)];
  const label = t.label ?? (p?.kind === 'choices' ? p.items[at % SPAN]?.label : '') ?? '';
  return /^(undo|hint|reset|clear|restart|start over)\b/i.test(label);
}

const key = (m: Move) => JSON.stringify(m);

/** The taps a move takes in `s`, counting a menu as one. */
function tapsFor(s: MiniShown, move: Move) {
  const k = key(move);
  const t = s.taps.find((x) => x.move && key(x.move) === k);
  if (t) {
    const path = t.path.join();
    const shared = s.taps.some((x) => x !== t && x.path.join() === path);
    return { n: t.path.length + (shared || t.confirm ? 1 : 0), path: t.path };
  }
  for (const p of s.picks) {
    const set = p.sets?.find((x) => {
      const got = pickMove(p, x.set);
      return got && key(got.move) === k;
    });
    if (set || (!p.sets && p.move?.[0] === move[0]))
      return {
        n: (p.after?.length ?? 0) + (p.start ? 1 : Math.max(1, set?.set.length ?? p.min) + 1),
        path: p.after ?? [],
      };
  }
  return { n: 1, path: [] as number[] };
}

const pages = (l: MiniLayout) =>
  l.areas.some((a) => a.cell !== undefined && a.cell >= CONTROL.page && a.cell < CONTROL.range);

export interface WatchTrial {
  /** Whether the game suits a watch. */
  watch: boolean;
  /** Why not, when it was tried and doesn't. */
  why?: string;
  /** Turns played. */
  turns: number;
  /** Prompts that were cut off. */
  cut: string[];
}

/**
 * Plays a game against computers as a watch would and judges whether it
 * suits one. `stop` may end the trial early, and what was seen decides.
 */
export async function tryWatch(
  rules: Rules,
  m: Manifest,
  o: { seed: Seed; day: string; setup?: MiniSetup; turns?: number; stop?: () => boolean },
): Promise<WatchTrial> {
  const out: WatchTrial = { watch: false, turns: 0, cut: [] };
  if (o.setup?.watch === false) return out;
  const start = await startMini(rules, m, {
    seed: o.seed,
    day: o.day,
    room: 'watch',
    setup: o.setup,
  });
  const { setup } = start;
  if (setup.watch === false) return out;
  const chrome: MiniChrome = {
    name: m.name,
    names: botNames(start.frame.seats),
    tool: { again: true, label: 'New game' },
  };
  const most = o.turns ?? WATCH_FIT.turns;
  const sizes: number[] = [];
  const n = { paged: 0, crowded: 0, bare: 0, tiny: 0, cut: 0, stops: 0, taps: 0 };
  const off = (why: string): WatchTrial => ({ ...out, why });
  const seen = () => {
    const k = out.turns || 1;
    const sorted = sizes.slice().sort((a, b) => a - b);
    return {
      usual: sorted[sorted.length >> 1] ?? 0,
      paged: n.paged / k,
      crowded: n.crowded / k,
      bare: n.bare / k,
      tiny: n.tiny / k,
      cut: n.cut / k,
      stops: n.stops / k,
      taps: n.taps / k,
    };
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const verdict = (): string | undefined => {
    const s = seen();
    const F = WATCH_FIT;
    if (!out.turns) return 'No turn could be played';
    if (s.usual < F.usual) return `Most targets are about ${s.usual} pt`;
    if (s.crowded > F.crowded)
      return `Targets under ${F.snug} pt touch on ${pct(s.crowded)} of turns`;
    if (s.paged > F.paged) return `${pct(s.paged)} of turns page`;
    if (s.bare > F.bare) return 'Buttons take the place of the board';
    if (s.tiny > F.bare) return 'The board is drawn too small to read';
    if (s.stops > F.stops) return `About ${Math.round(s.stops)} places to choose from each turn`;
    if (s.taps > F.taps) return `A turn takes about ${s.taps.toFixed(1)} taps`;
    if (s.cut > F.cut) return `Prompts are cut off, such as "${out.cut[0]}"`;
  };
  const cutBy = (l: MiniLayout) => {
    if (!l.cut) return false;
    if (!out.cut.includes(l.cut) && out.cut.length < 8) out.cut.push(l.cut);
    return true;
  };

  let now: MiniPlayed = start;
  let asked = false;
  let hidden = false;
  for (let i = 0; i < most && !now.frame.over; i++) {
    if (i > 3 && o.stop?.()) break;
    // A clearly unfit game needs no more turns.
    if (i === 10) {
      const s = seen();
      if (s.usual < WATCH_FIT.snug || s.bare > 0.8 || s.stops > WATCH_FIT.stops * 1.5)
        return off(verdict()!);
    }
    const f = now.frame;
    const s = f.shown;
    const { layout, placed } = layMiniPlaced(f, setup, WATCH, chrome);
    if (f.stuck) return off('A turn offers no move');
    if (layout.tight) return off(layout.tight);
    if (layout.areas.some((a) => a.open)) return off('A move opens the full game');
    const stops = layout.areas.filter((a) => a.cell !== undefined && !a.aside);
    if (!stops.length) return off('A turn offers nothing to tap');

    const all = miniMoves(s);
    const aside = new Set(s.taps.filter((t) => t.move && helper(s, t)).map((t) => key(t.move!)));
    const onward = all.filter((x) => !aside.has(key(x)));
    const pool = onward.length ? onward : all;
    let move: Move | null = pool.length ? pool[(i * 7 + 3) % pool.length] : null;
    // A lone player's random moves rarely get far, so the bot steers now and then.
    if (m.hasBot && (!move || (f.seats === 1 && i % 3 === 2))) {
      const best = await rules.call('bot', {
        match: now.game.match,
        seat: f.me,
        strength: 'medium',
      });
      // Some bots solve a whole puzzle at once, which no player does.
      if (best && !isDrafting(best) && (!move || pool.some((x) => key(x) === key(best))))
        move = best;
    }

    const how = move ? tapsFor(s, move) : { n: (s.enter?.length ?? 3) + 1, path: [] };
    let cut = cutBy(layout);
    let paged = pages(layout);
    // What the later taps of a longer move show.
    const steps = Math.min(how.n - 1, how.path.length, 3);
    for (let k = 1; k <= steps; k++) {
      const held = { ...f.held, path: how.path.slice(0, k) };
      const inner = layMini({ ...f, held }, setup, WATCH, chrome);
      if (inner.tight) return off(inner.tight);
      cut = cutBy(inner) || cut;
      paged ||= pages(inner);
    }
    for (const t of s.taps.filter((x) => x.into).slice(0, 2))
      for (const path of [t.path, [...t.path, CONTROL.via]]) {
        const inner = layMini({ ...f, held: { path } }, setup, WATCH, chrome);
        if (inner.tight) return off(inner.tight);
      }

    const rs = stops.map((a) => a.r);
    // Tall columns in one line suit the crown, however narrow.
    const columns = rs.every((r) => r.h >= r.w * 3 && side(r) >= WATCH_FIT.line);
    for (const r of rs) sizes.push(columns ? Math.max(side(r), WATCH_FIT.usual) : side(r));
    out.turns++;
    n.stops += stops.length;
    n.taps += how.n;
    if (paged) n.paged++;
    if (crowded(rs)) n.crowded++;
    if (placed.some(tiny)) n.tiny++;
    if (!pictured(s, true)) {
      // Whether the phone shows a board here is asked now and then.
      if (!asked || i % 5 === 0) {
        hidden = pictured(await showMini(rules, m, now.game.match, f.me), false);
        asked = true;
      }
      if (hidden) n.bare++;
    }
    if (!move) {
      if (cut) n.cut++;
      break;
    }
    let next = await playMini(rules, m, now.game, move, 'watch');
    if (next.feel && pool.length) {
      const other = pool[(i * 7 + 3) % pool.length];
      if (other !== move) next = await playMini(rules, m, now.game, other, 'watch');
    }
    if (next.before) cut = cutBy(layMini(next.before, setup, WATCH, chrome)) || cut;
    if (cut) n.cut++;
    if (next.feel) break;
    now = next;
  }
  const why = verdict();
  return why ? off(why) : { ...out, watch: true };
}
