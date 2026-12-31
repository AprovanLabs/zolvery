// Batches of daily puzzles made ahead of time, reviewed by moderators, and
// scheduled by date.
import type { Json } from '../api';

export const SUPPLY = {
  /** Most items in one day's puzzle. */
  per: 20,
  /** Most items in one import request. */
  chunk: 200,
  /** Bytes of one import request. */
  bodyBytes: 640 * 1024,
  /** Most items one decision covers. */
  decide: 200,
  sources: 4,
  id: 120,
  title: 80,
  ask: 240,
  answer: 120,
  detail: 700,
  group: 40,
  label: 80,
  url: 400,
} as const;

/** Where a reviewer can confirm an item. */
export interface SupplySource {
  label: string;
  /** An https address. */
  url: string;
}

/** One question or puzzle as a batch brings it. */
export interface SupplyDraft {
  /** Names the fact behind it. A game takes each id once. */
  id: string;
  /** What the game reads. */
  content: Json;
  /** What the reviewer reads: the question, its answer, and anything else players see. */
  ask: string;
  answer: string;
  detail?: string;
  /** A topic or region. A day mixes groups. */
  group?: string;
  /** 1 is easy and 3 is hard. A day mixes levels and starts with the easiest. */
  level?: number;
  /** A second way to mix a day, from 0 to 19, such as an era. Reviewers don't see it. */
  band?: number;
  sources: SupplySource[];
}

/**
 * `POST /api/supply/import`. Send a large batch in several parts with the same
 * id. Items already known are skipped.
 */
export interface SupplyBatch {
  id: string;
  game: string;
  title: string;
  /** Items in one day. With 1, an item's content is the whole day. Otherwise a day is a list. */
  per: number;
  items: SupplyDraft[];
}

export interface SupplyImported {
  added: number;
  skipped: number;
}

export type SupplyState = 'waiting' | 'approved' | 'rejected';

/** An item as moderators see it. */
export interface SupplyItem extends Omit<SupplyDraft, 'id' | 'content'> {
  id: number;
  batch: string;
  state: SupplyState;
  /** The day it was scheduled for. */
  day?: string;
  /** Why the game refused it. */
  error?: string;
}

export interface SupplyGame {
  game: string;
  name: string;
  icon: string | null;
  /** Items in one day, or 0 for a game without batches. */
  per: number;
  waiting: number;
  /** Approved items without a day yet. */
  spare: number;
  rejected: number;
  /** Scheduled days after today. */
  ahead: number;
  /** The last scheduled day. */
  until: string | null;
  /** True when few days are left. */
  low: boolean;
  /** Why scheduling stopped. */
  error?: string;
}

/** `GET /api/supply` */
export interface SupplyStatus {
  games: SupplyGame[];
  /** Days ahead below which a game is low. */
  low: number;
}

/** `GET /api/supply/:slug?state=&after=` */
export interface SupplyPage {
  game: SupplyGame;
  items: SupplyItem[];
  /** Pass as `after` for the next page. */
  after: number | null;
}

/** `POST /api/supply/:slug/decide` */
export interface SupplyDecision {
  ids: number[];
  state: SupplyState;
}

/** One scheduled day. `GET /api/supply/:slug/days` lists them, and `POST .../days/:day/drop` withdraws one. */
export interface SupplyDay {
  day: string;
  items: SupplyItem[];
  /** True when the day is under way and can't change. */
  live?: true;
  /** True when the game's current version refuses it. */
  failed?: true;
}

export interface SupplyDays {
  game: SupplyGame;
  days: SupplyDay[];
  /** Pass as `after` for later days. */
  after?: string;
}

const ID = /^[a-z0-9][a-z0-9._:-]*$/i;
const line = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const maybe = (v: unknown, max: number) => v === undefined || line(v, max);
const isId = (v: unknown): v is string => line(v, SUPPLY.id) && ID.test(v);

function isSource(s: any): s is SupplySource {
  if (!s || !line(s.label, SUPPLY.label) || !line(s.url, SUPPLY.url)) return false;
  if (!s.url.startsWith('https://') || /\s/.test(s.url)) return false;
  try {
    const u = new URL(s.url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Why an item can't be imported, or null. */
export function draftProblem(d: any): string | null {
  if (!d || typeof d !== 'object') return 'An item must be an object';
  if (!isId(d.id)) return 'An item needs an id of letters, digits, and . _ : -';
  if (d.content === null || d.content === undefined) return `${d.id} has no content`;
  if (!line(d.ask, SUPPLY.ask) || !line(d.answer, SUPPLY.answer))
    return `${d.id} needs ask and answer`;
  if (!maybe(d.detail, SUPPLY.detail) || !maybe(d.group, SUPPLY.group))
    return `${d.id} has a detail or group that is empty or too long`;
  if (d.level !== undefined && ![1, 2, 3].includes(d.level)) return `${d.id}: level is 1, 2, or 3`;
  if (d.band !== undefined && !(Number.isInteger(d.band) && d.band >= 0 && d.band < SUPPLY.per))
    return `${d.id}: band is 0 to ${SUPPLY.per - 1}`;
  if (!Array.isArray(d.sources) || !d.sources.length || d.sources.length > SUPPLY.sources)
    return `${d.id} needs 1 to ${SUPPLY.sources} sources`;
  if (!d.sources.every(isSource)) return `${d.id}: each source needs a label and an https url`;
  return null;
}

/** Why a batch can't be imported, or null. */
export function batchProblem(b: any): string | null {
  if (!b || typeof b !== 'object') return 'A batch must be an object';
  if (!isId(b.id)) return 'A batch needs an id of letters, digits, and . _ : -';
  if (!line(b.game, SUPPLY.id)) return 'A batch needs a game';
  if (!line(b.title, SUPPLY.title)) return 'A batch needs a title';
  if (!Number.isInteger(b.per) || b.per < 1 || b.per > SUPPLY.per)
    return `per is 1 to ${SUPPLY.per}`;
  if (!Array.isArray(b.items) || !b.items.length) return 'A batch needs items';
  for (const d of b.items) {
    const bad = draftProblem(d);
    if (bad) return bad;
  }
  return null;
}

/** The content of one day made of these items. */
export const dayContent = (per: number, parts: Json[]): Json => (per === 1 ? parts[0] : parts);

/**
 * Picks one day's items from a pool in order. The first is always taken, and
 * the rest prefer new bands and groups and the mix of levels the pool has.
 */
export function pickDay<
  T extends { group?: string | null; level?: number | null; band?: number | null },
>(pool: readonly T[], per: number): T[] {
  if (pool.length < per) return [];
  const level = (t: T) => t.level ?? 2;
  const share = [0, 0, 0, 0];
  for (const t of pool) share[level(t)] += per / pool.length;
  const out = [pool[0]];
  share[level(pool[0])]--;
  while (out.length < per) {
    let best: T | undefined;
    let top = -Infinity;
    for (const t of pool) {
      if (out.includes(t)) continue;
      const same = t.group ? out.filter((o) => o.group === t.group).length : 0;
      const near = t.band == null ? 0 : out.filter((o) => o.band === t.band).length;
      const fit = share[level(t)] - same * 10 - near * 20;
      if (fit > top + 1e-9) {
        top = fit;
        best = t;
      }
    }
    out.push(best!);
    share[level(best!)]--;
  }
  return out.sort((a, b) => level(a) - level(b));
}
