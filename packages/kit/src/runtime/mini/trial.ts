// Plays a game through its mini view to find what doesn't work there.
import type { Move, Seat, Settings, SettingValue } from '../../api';
import type { Seed } from '../chance';
import type { Draft } from '../drafts';
import { seatsFor, tableMinimum } from '../manifest';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import { deriveSeed } from '../seed';
import { answerIn } from './answering';
import { isDrafting, type MiniSetup, type MiniShown } from './check';
import { describeMini, miniGaps, miniInputMove } from './describe';
import { layMini, type MiniChrome, type MiniFrame, miniRoom } from './layout';
import { miniFrame, miniSetup, showMini } from './play';
import { CONTROL, miniMoves, moved, offered, offers, sideMoves } from './select';
import { tryWatch } from './wrist';

/** What a trial of a mini view found. */
export interface MiniTrial {
  setup: MiniSetup;
  /** Moves played. */
  moves: number;
  /** Turns where nothing was offered. */
  stuck: number;
  /** Why a layout didn't fit the usual room, when one didn't. */
  tight?: string;
  /** Why spectators can't be shown the game, when they can't. */
  unwatched?: string;
  /** Whether the game suits a watch. */
  watch: boolean;
  /** Why the game doesn't suit a watch, when it was tried there. */
  offWatch?: string;
  /** What the view leaves unsaid. */
  gaps: string[];
  /** Most taps one move takes. */
  taps: number;
  /** The largest match and view seen, in characters. */
  matchChars: number;
  viewChars: number;
  end: Match;
}

export interface MiniTrialOptions {
  seed: Seed;
  day: string;
  /** Most moves to play. */
  moves?: number;
  /** Most offered moves to try on each turn. */
  sample?: number;
  /** Called before each move. */
  each?: (f: MiniFrame, setup: MiniSetup, match: Match) => void;
  /** Plays as a table would, with these seats and settings. */
  table?: { seats: number; settings?: Settings; setup?: MiniSetup };
  /** Whether to stop early. */
  stop?: () => boolean;
  /** False skips the trial on a watch. */
  watch?: boolean;
}

const PHONE = miniRoom(undefined);

const tapsFor = (s: MiniShown, move: Move) => {
  const key = JSON.stringify(move);
  const t = s.taps.find((x) => x.move && JSON.stringify(x.move) === key);
  return t ? t.path.length : s.auto ? 0 : 2;
};

/** A layout that doesn't fit once input that waits for taps is opened, if there is one. */
function inner(f: MiniFrame, setup: MiniSetup, room: typeof PHONE, chrome: MiniChrome) {
  for (const t of f.shown.taps.filter((x) => x.into).slice(0, 4))
    for (const path of [t.path, [...t.path, CONTROL.via]]) {
      const l = layMini({ ...f, held: { path } }, setup, room, chrome);
      if (l.tight) return l;
    }
}

/** A move for a view that offers only free input. */
async function anyMove(rules: Rules, m: Manifest, match: Match, f: MiniFrame, i: number) {
  if (m.hasBot) {
    const move = await rules.call('bot', { match, seat: f.me, strength: 'easy' });
    if (move) return move;
  }
  const names = match.seats.map((s) => s.name);
  for (const a of describeMini(f, { names }).actions) {
    if (a.kind !== 'enter' && a.kind !== 'pick') continue;
    const n = a.targets.length;
    const count = a.kind === 'enter' ? a.max! : Math.max(1, a.min!);
    const input = Array.from(
      { length: count },
      (_, k) => a.targets[(i * 5 + (a.kind === 'pick' || a.once ? k : k * 3)) % n],
    );
    const move = miniInputMove(f.shown, a, input);
    if (move && !isDrafting(move)) return move;
  }
  return null;
}

/** Tries the samples of a view's answers and returns the moves they make. */
async function samples(
  rules: Rules,
  m: Manifest,
  match: Match,
  seat: Seat,
  s: MiniShown,
  draft?: Draft,
): Promise<Move[]> {
  const out: Move[] = [];
  for (const a of s.answers ?? []) {
    if (a.sample === undefined) continue;
    const view = await rules.call('view', { match, seat });
    const got = await answerIn(rules, match, view, seat, a.id, a.sample, draft, s);
    if (!got.ok || !got.results.length)
      throw new MiniRefused(
        `The sample of answer ${a.id} gives no move${got.ok ? '' : `: ${got.reason}`}`,
      );
    for (const { move } of got.results.slice(0, 3)) {
      if (!isDrafting(move)) {
        out.push(move);
        continue;
      }
      const next = moved(s, {}, move).draft;
      const after = await showMini(rules, m, match, seat, { draft: next });
      out.push(...miniMoves(after).slice(0, 1));
      if (!draft) out.push(...(await samples(rules, m, match, seat, after, next)).slice(0, 1));
    }
  }
  return out;
}

/** A move the view offers and the rules refuse. */
export class MiniRefused extends RulesError {}

/**
 * Plays every seat through the mini view, with the settings it asks for.
 * Throws when the view fails or offers a move the rules refuse.
 */
export async function tryMini(
  rules: Rules,
  m: Manifest,
  { seed, day, moves: most = 24, sample = 4, each, stop, table, watch = true }: MiniTrialOptions,
): Promise<MiniTrial> {
  const start = (n: number, settings?: MiniSetup['settings']) =>
    rules.call('start', {
      seed,
      day,
      daily: false,
      seats: Array.from({ length: seatsFor(m, n) }, (_, i) => ({
        name: `Player ${i + 1}`,
        bot: null,
      })),
      ...(settings ? { settings } : {}),
    });
  let match = table ? await start(table.seats, table.settings) : await start(2);
  const setup = table?.setup ?? (await showMini(rules, m, match, 0, { setup: true })).setup!;
  if (!table) match = await start(setup.players ?? 2, setup.settings);
  const names = match.seats.map((s) => s.name);
  const out: MiniTrial = {
    setup,
    moves: 0,
    stuck: 0,
    watch: false,
    gaps: [],
    taps: 0,
    matchChars: 0,
    viewChars: 0,
    end: match,
  };
  const gaps = new Set<string>();
  const chrome = { name: m.name, names, tool: { again: true as const, label: 'New game' } };

  const look = async (seat: Seat, i: number) => {
    const f = miniFrame(m, match, seat, await showMini(rules, m, match, seat), {});
    if (f.shown.withheld) throw new MiniRefused(f.shown.withheld);
    out.matchChars = Math.max(out.matchChars, JSON.stringify(match).length);
    out.viewChars = Math.max(out.viewChars, JSON.stringify(f.shown).length);
    each?.(f, setup, match);
    if (setup.voiceOnly) {
      if (i % 3 === 0 || match.result) for (const g of miniGaps(f)) gaps.add(g);
    } else if (i % 3 === 0 || match.result) {
      const laid = layMini({ ...f, shown: offered(f.shown) }, setup, PHONE, chrome);
      const tight = laid.tight ?? inner(f, setup, PHONE, chrome)?.tight;
      if (tight) out.tight ??= tight;
      for (const g of miniGaps(f)) gaps.add(g);
    }
    return f;
  };

  for (let i = 0; i < most && !match.result && match.turn.length; i++) {
    if (i > 2 && stop?.()) break;
    const seat = match.turn[i % match.turn.length];
    const f = await look(seat, i);
    const offered = miniMoves(f.shown);
    if (!offers(f.shown)) out.stuck++;
    const step = Math.max(1, Math.ceil(offered.length / sample));
    const tried: Move[] =
      sample > 0 && i % 3 === 0 ? sideMoves(f.shown).slice(0, f.shown.puzzle ? 4 : 2) : [];
    if (sample > 0 && i % 3 === 0 && f.shown.draft) {
      // A view must take back the drafts it offers.
      const edits = describeMini(f, { names }).actions.flatMap((a) => {
        if (a.move) return isDrafting(a.move) ? [a.move] : [];
        const given =
          a.kind === 'range'
            ? a.min
            : a.kind === 'pick' || a.kind === 'enter'
              ? a.targets.slice(0, Math.max(1, a.min!))
              : undefined;
        const edit = given === undefined ? null : miniInputMove(f.shown, a, given);
        return edit && isDrafting(edit) ? [edit] : [];
      });
      for (const edit of edits.filter((_, k) => k % Math.ceil(edits.length / 3) === 0)) {
        const { draft } = moved(f.shown, {}, edit);
        const next = await showMini(rules, m, match, seat, { draft });
        tried.push(...miniMoves(next).slice(0, 1));
        for (const g of miniGaps(miniFrame(m, match, seat, next, { draft }))) gaps.add(g);
      }
    }
    const answered =
      setup.voiceOnly && (sample > 0 ? i % 3 === 0 : !offered.length)
        ? await samples(rules, m, match, seat, f.shown)
        : [];
    if (sample > 0) tried.push(...answered);
    for (let k = i % step; k < offered.length && sample > 0; k += step) tried.push(offered[k]);
    for (const move of tried) {
      const r = await rules.call('move', { match, seat, move });
      if (!r.ok)
        throw new MiniRefused(`The mini view offers seat ${seat} a refused move: ${r.reason}`);
    }
    const any =
      answered.length && (!offered.length || i % 2 === 0)
        ? answered[i % answered.length]
        : offered.length
          ? offered[(i * 7 + 3) % offered.length]
          : await anyMove(rules, m, match, f, i);
    let move = any;
    // A lone player's random moves rarely finish, so the bot steers now and then.
    if (offered.length > 1 && m.hasBot && match.seats.length === 1 && i % 4 === 3) {
      const best = await rules.call('bot', { match, seat, strength: 'medium' });
      if (best) move = best;
    }
    if (!move) break;
    let r = await rules.call('move', { match, seat, move });
    // A bot's mistake says nothing about the view.
    if (!r.ok && any && move !== any) {
      move = any;
      r = await rules.call('move', { match, seat, move });
    }
    if (!r.ok) {
      if (offered.length)
        throw new MiniRefused(`The mini view offers seat ${seat} a refused move: ${r.reason}`);
      break;
    }
    out.taps = Math.max(
      out.taps,
      offered.length ? tapsFor(f.shown, move) : (f.shown.enter?.length ?? 2) + 1,
    );
    match = r.match;
    out.moves++;
  }
  await look(0, 0);
  // Seats waiting for their turn see the match too.
  if (table) for (let k = 1; k < Math.min(match.seats.length, 4); k++) await look(k, 1);
  if (m.hasView && !setup.voiceOnly)
    await showMini(rules, m, match, 0, { watching: true }).catch((e) => {
      if (!(e instanceof RulesError)) throw e;
      out.unwatched = e.message;
    });
  if (watch && !table && !setup.voiceOnly && setup.watch !== false) {
    const w = await tryWatch(rules, m, { seed, day, setup, stop }).catch((e) => {
      if (!(e instanceof RulesError)) throw e;
      return { watch: false, why: e.message };
    });
    out.watch = w.watch;
    if (w.why) out.offWatch = w.why;
  }
  out.gaps = [...gaps];
  out.end = match;
  return out;
}

/** Where a game stands in lists of mini games. */
export interface MiniListing {
  /** Whether it has a mini view of its own, beside or in place of a widget. */
  own: boolean;
  order?: number;
  /** Whether it suits a watch. */
  watch: boolean;
  /** Its place in the watch's list, lower first. */
  watchOrder?: number;
  /** Whether the game shows its summary's scores. */
  scored?: true;
  /** Whether the view is for voice control alone, so no list offers it. */
  voiceOnly?: true;
}

/**
 * Works out a game's place in lists with a short trial, which `stop` may cut
 * short. A game whose trial fails is still listed, off watches.
 */
export async function miniListing(
  rules: Rules,
  m: Manifest,
  stop?: () => boolean,
): Promise<MiniListing> {
  const seed = await deriveSeed('zolvery-test', 'mini');
  const day = '2027-01-01';
  const setup = await miniSetup(rules, m, { seed, day });
  if (setup.voiceOnly) return { own: false, watch: false, voiceOnly: true };
  // A view that fails only on a watch leaves the game off watches.
  const t = await tryWatch(rules, m, { seed, day, setup, stop }).catch((e) => {
    if (!(e instanceof RulesError)) throw e;
    return { watch: false };
  });
  const { order, watch, scored } = setup;
  return {
    own: !!rules.mini,
    ...(order === undefined ? {} : { order }),
    watch: t.watch,
    ...(t.watch && typeof watch === 'number' ? { watchOrder: watch } : {}),
    ...(scored ? { scored } : {}),
  };
}

/** Whether a game's mini view is for voice control alone. */
export async function isVoiceOnly(rules: Rules, m: Manifest): Promise<boolean> {
  if (!rules.mini || m.realtime) return false;
  try {
    const seed = await deriveSeed('zolvery-test', 'mini');
    return !!(await miniSetup(rules, m, { seed, day: '2027-01-01' })).voiceOnly;
  } catch (e) {
    if (e instanceof RulesError) return false;
    throw e;
  }
}

/** Each other value of each setting, one at a time. */
export function otherSettings(m: Manifest, most: number): Settings[] {
  const out: Settings[] = [];
  for (const [id, s] of Object.entries(m.settings)) {
    const values: SettingValue[] =
      s.type === 'choice'
        ? s.options.map((o) => o.value)
        : s.type === 'number'
          ? [s.min, s.max]
          : [!s.default];
    for (const v of new Set(values)) if (v !== s.default) out.push({ [id]: v });
  }
  const step = Math.max(1, Math.ceil(out.length / most));
  return out.filter((_, i) => i % step === 0);
}

/**
 * Plays a mini view as tables would: at the fewest and most seats and across
 * settings. Returns those it can't show, which open the full game. Throws when
 * it offers a refused move.
 */
export async function tryMiniTables(
  rules: Rules,
  m: Manifest,
  { settings = 8, ...o }: MiniTrialOptions & { settings?: number },
): Promise<string[]> {
  const few = seatsFor(m, tableMinimum(m));
  const many = seatsFor(m, m.seats.max);
  const tries: [string, { seats: number; settings?: Settings }][] = [
    [`${few} seats`, { seats: few }],
  ];
  if (many !== few) tries.push([`${many} seats`, { seats: many }]);
  for (const s of otherSettings(m, settings)) {
    const [[id, value]] = Object.entries(s);
    tries.push([`${id} = ${value}`, { seats: few, settings: s }]);
  }
  const unfit: string[] = [];
  for (const [said, table] of tries) {
    if (o.stop?.()) break;
    try {
      const t = await tryMini(rules, m, { ...o, table });
      if (t.tight) unfit.push(`${said} (${t.tight})`);
      else if (t.stuck) unfit.push(`${said} (a turn offers no move)`);
    } catch (e) {
      if (e instanceof MiniRefused) throw new MiniRefused(`${e.message} (${said})`);
      if (!(e instanceof RulesError)) throw e;
      unfit.push(`${said} (${e.message})`);
    }
  }
  return unfit;
}
