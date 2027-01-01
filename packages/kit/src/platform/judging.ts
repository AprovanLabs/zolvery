// When entries on a vote board with a style are judged, and how results read.
import type { Entry, Json } from '../api';
import { addDays, periodEnd, periodKey, platformDay } from '../runtime/day';
import { LIMITS, type ManifestBoard, type VoteManifest } from '../runtime/protocol';

const HOUR = 3600_000;
/** Time after its day ends in which a daily match may still finish. */
export const GRACE_MS = HOUR / 4;

/** Whether a board is judged in rounds with sealed results. */
export const isJudged = (b: ManifestBoard | undefined): b is VoteManifest =>
  b?.kind === 'votes' && !!b.votes.style;

/** One period of a judged board. Times are epoch milliseconds. */
export interface Round {
  /** The first day of the period. */
  day: string;
  /** When judging opens. */
  opens: number;
  /** When entries close. */
  ends: number;
  /** When judging closes and results come out. */
  closes: number;
}

/** The first day of the period a key from `periodKey` names. */
export const dayOfPeriod = (key: string): string => {
  const k = key.split('~')[0];
  if (k.startsWith('w')) return k.slice(1);
  return k.length === 7 ? `${k}-01` : k.slice(0, 10);
};

const noon = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The round holding `day`, or null outside a season. */
export function roundOf(b: VoteManifest, day: string): Round | null {
  const key = periodKey(b.period, day);
  if (key === null || b.period === 'all') return null;
  const first = dayOfPeriod(key);
  const ends = periodEnd(b.period, noon(first))!;
  const { after, hours = 0 } = b.votes.judging ?? {};
  const opens = after ? ends : periodEnd('day', noon(first))! - 24 * HOUR;
  let closes = ends + hours * HOUR;
  // Matches judge entries for a whole period, and may finish a little late.
  if (b.votes.style === 'play')
    closes = (after ? periodEnd(b.period, ends + HOUR)! : ends) + GRACE_MS;
  return { day: first, opens, ends, closes };
}

/** The round before `r`, if there is one. */
export const roundBefore = (b: VoteManifest, r: Round) => roundOf(b, addDays(r.day, -1));

/** The round of `now`, or a finished season's. */
export function roundNow(b: VoteManifest, now: number): Round | null {
  const today = platformDay(now);
  if (typeof b.period === 'object' && b.period.to < today) return roundOf(b, b.period.to);
  return roundOf(b, today);
}

/** Rounds being judged at `now`, oldest first. */
export function openRounds(b: VoteManifest, now: number): Round[] {
  const out: Round[] = [];
  for (let r = roundNow(b, now); r && r.closes > now; r = roundBefore(b, r))
    if (r.opens <= now) out.unshift(r);
  return out;
}

/** The latest round whose results are out at `now`. */
export function lastRound(b: VoteManifest, now: number): Round | null {
  let r = roundNow(b, now);
  while (r && r.closes > now) r = roundBefore(b, r);
  return r;
}

/** The round a match played on `day` is dealt entries from. */
export function dealtRound(b: VoteManifest, day: string): Round | null {
  const r = roundOf(b, day);
  return r && b.votes.judging?.after ? roundBefore(b, r) : r;
}

/** How many entries a ballot deals at once, and the fewest it can show. */
export const batchOf = (v: VoteManifest['votes']) => ({
  size: v.batch ?? 1,
  least: v.style === 'pick' ? 2 : 1,
});

/** Votes asked for before offering a rest. */
export const SITTING = 3;
/** Fewest examples a ballot board should offer for each prompt. */
const ENOUGH = 6;

/** How many examples fill a lone player's deal or a sitting of whole ballots. */
export function examplesWanted(b: VoteManifest): number {
  if (b.deal) return Math.min(b.deal.count, LIMITS.examples);
  const each = b.votes.style === 'pick' ? (b.votes.batch ?? 2) : 1;
  const all = b.votes.perPlayer * each;
  const whole = Math.max(SITTING, Math.ceil(ENOUGH / each)) * each;
  return Math.min(all, whole, Math.floor(LIMITS.examples / each) * each);
}

/** Rounds with fewer ranked entries than this are a gallery without ranks. */
export const GALLERY = 5;

/** How many places a round with `total` ranked entries numbers. */
export const placesShown = (total: number) => (total < GALLERY ? 0 : total < 30 ? 3 : 10);

/** An entry as an object, whatever form it came in. */
export function partsOf(e: Json | undefined): Entry {
  if (typeof e === 'string') return { text: e };
  if (Array.isArray(e)) return { lines: e.filter((l): l is string => typeof l === 'string') };
  return e && typeof e === 'object' ? (e as Entry) : {};
}

/** An entry without what only results show. */
export function sealed(e: Json): Json {
  if (!e || typeof e !== 'object' || Array.isArray(e) || !('reveal' in e)) return e;
  const { reveal: _, ...rest } = e;
  return rest;
}

/** Whether an entry has a `preview` for people who haven't played or opened it. */
export const hasPreview = (e: Json | undefined) => partsOf(e).preview != null;

/** What people see of an entry before they play or open it. */
export function previewOf(e: Json): Json {
  if (!hasPreview(e)) return sealed(e);
  const { title, caption, tags, drawing, scene, preview } = partsOf(e);
  const shown = partsOf(preview as Json);
  const out: Record<string, Json> = {};
  const keep = {
    title,
    caption,
    tags,
    ...(shown.drawing || shown.scene ? {} : { drawing, scene }),
  };
  for (const [k, v] of Object.entries({ ...keep, ...shown }))
    if (v !== undefined && k !== 'reveal' && k !== 'preview') out[k] = v as Json;
  return out;
}

/** Whole percentages of the two answers of a split entry. `sum` counts the second. */
export function splitOf(sum: number, votes: number): [number, number] {
  if (!votes) return [50, 50];
  const second = Math.round((sum / votes) * 100);
  return [100 - second, second];
}

const one = (n: number) => String(Math.round(n * 10) / 10);

/** How an entry did, such as "Picked 4 of 6" or "52% / 48%". */
export function verdict(b: VoteManifest, sum: number, votes: number): string {
  const { style, range, unit } = b.votes;
  if (!votes) return 'No votes';
  if (style === 'split')
    return splitOf(sum, votes)
      .map((p) => `${p}%`)
      .join(' / ');
  if (style === 'pick') return `Picked ${sum} of ${votes}`;
  if (style === 'play' && range[0] === 0 && range[1] === 1) {
    const verb = unit ? unit[0].toUpperCase() + unit.slice(1) : 'Scored';
    return `${verb} ${sum} of ${votes}`;
  }
  return `${one(sum / votes)} of ${range[1]}`;
}
