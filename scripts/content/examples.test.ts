// Every vote game brings enough examples of its own that the first player of
// a round has something to judge. See docs/decisions/2026-12-31-examples-for-every-prompt.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Context, Game, Json, VoteBoard } from 'zolvery';
import {
  addDays,
  attachedData,
  cadenceDay,
  cadenceOf,
  checkEntry,
  dayOfKey,
  deriveSeed,
  directRules,
  entryProblem,
  LIMITS,
  type Manifest,
  type VoteManifest,
} from 'zolvery/runtime';
import { checkExamples } from '../../packages/kit/src/runtime/check';
import { checkDealt } from '../../packages/kit/src/runtime/entry';

/** Fewest examples a ballot board offers for each prompt. */
const ENOUGH = 6;
/** Votes in one sitting, as in `apps/web/src/boards/Judging.tsx`. */
const SITTING = 3;
/** Days looked at when a game doesn't say how many prompts it has. */
const USUAL_DAYS = 120;
const MOST_DAYS = 400;
const FROM = '2027-01-04';

/** How many examples fill a lone player's deal or a sitting of whole ballots. */
function wanted(b: VoteManifest): number {
  if (b.deal) return Math.min(b.deal.count, LIMITS.examples);
  const each = b.votes.style === 'pick' ? (b.votes.batch ?? 2) : 1;
  const all = b.votes.perPlayer * each;
  const whole = Math.max(SITTING, Math.ceil(ENOUGH / each)) * each;
  return Math.min(all, whole, Math.floor(LIMITS.examples / each) * each);
}

/** Why one prompt's examples fall short, or null. */
function shortfall(b: VoteManifest, given: unknown): string | null {
  const list = Array.isArray(given) ? given : [];
  if (list.length > LIMITS.examples) return `${list.length} examples, over ${LIMITS.examples}`;
  const entries: Json[] = [];
  let usable = 0;
  const groups = new Map<string, number>();
  for (const [i, x] of list.entries()) {
    try {
      let entry: Json;
      if (b.deal) {
        const d = checkDealt(x, true);
        entry = d.entry;
        const n = groups.get(d.group) ?? 0;
        if (!b.deal.each || !d.group || n < b.deal.each) usable++;
        groups.set(d.group, n + 1);
      } else {
        const [e] = checkExamples([x]);
        entry = b.votes.style ? checkEntry(e, b.votes.style, 'The example') : e;
        usable++;
      }
      const why = b.votes.style ? entryProblem(entry) : null;
      if (why) return `example ${i + 1}: ${why}`;
      entries.push(entry);
    } catch (err) {
      return `example ${i + 1}: ${(err as Error).message}`;
    }
  }
  if (new Set(entries.map((e) => JSON.stringify(e))).size < entries.length)
    return 'the same example twice';
  const need = wanted(b);
  return usable < need ? `${usable} examples, needs ${need}` : null;
}

/** One context for each prompt the game makes. */
async function prompts(game: Game, m: Manifest): Promise<{ at: string; ctx: Context }[]> {
  const rules = directRules(game);
  const files = game.data === undefined ? {} : attachedData(game);
  const keys = Object.keys(files).sort();
  const undated = keys.filter((k) => !dayOfKey(k));
  const span = Math.min(MOST_DAYS, Math.max(m.daily?.distinct ?? USUAL_DAYS, undated.length));
  const step = cadenceOf(m) === 'week' ? 7 : 1;
  const seats = Array.from({ length: m.seats.min }, (_, i) => ({ name: `P${i}`, bot: null }));
  const start = async (day: string) =>
    rules.call('start', { seed: await deriveSeed('examples', day), day, seats, daily: true });
  const out: { at: string; ctx: Context }[] = [];
  const seen = new Set<string>();
  const add = (at: string, s: Awaited<ReturnType<typeof start>>) => {
    // The same content on another day is the same prompt, unless deals rotate within it.
    const key = JSON.stringify(s.content);
    const rotates = m.boards.some((b) => b.kind === 'votes' && b.deal);
    if (s.content !== null && !rotates && seen.has(key)) return;
    seen.add(key);
    const { settings, day, content } = s;
    out.push({ at, ctx: { seats: seats.length, settings, day, daily: true, content } });
  };
  const days = new Set<string>();
  for (let i = 0; i < span; i += step) days.add(cadenceDay(m, addDays(FROM, i)));
  for (const k of keys) if (dayOfKey(k)) days.add(dayOfKey(k)!);
  for (const day of days) add(day, await start(day));
  return out;
}

/** Games whose source may declare a vote board. Importing every game would be slow. */
function candidates(): string[] {
  return readdirSync('games', { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => {
      const src = readdirSync(join('games', slug))
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
        .map((f) => readFileSync(join('games', slug, f), 'utf8'))
        .join('\n');
      return /\bvotes\b/.test(src) && /\bboards\b/.test(src) && /\bentry\b/.test(src);
    })
    .sort();
}

describe('examples for vote games', () => {
  for (const slug of candidates())
    it(`${slug} has enough for every prompt`, { timeout: 60_000 }, async () => {
      const { game } = (await import(
        /* @vite-ignore */ pathToFileURL(resolve('games', slug, 'game.tsx')).href
      )) as { game: Game };
      const m = await directRules(game).call('describe', {});
      const boards = m.boards.filter((b): b is VoteManifest => b.kind === 'votes');
      // A game that waits for uploaded content brings its examples with it.
      if (!boards.length || (m.daily && !m.daily.generated)) return;
      const bad: string[] = [];
      for (const { at, ctx } of await prompts(game, m))
        for (const b of boards) {
          const def = game.boards![b.id] as VoteBoard;
          const why = shortfall(b, def.examples?.(ctx));
          if (why) bad.push(`${slug} ${b.id} ${at}: ${why}`);
        }
      expect(bad.slice(0, 10)).toEqual([]);
    });

  it('asks for whole ballots and full deals', () => {
    const board = (votes: object, deal?: VoteManifest['deal']) =>
      ({
        id: 'b',
        title: 'B',
        period: 'day',
        ranking: 'votes',
        kind: 'votes',
        votes: { range: [0, 1], perPlayer: 8, tally: 'average', minimum: 2, ...votes },
        ...(deal ? { deal } : {}),
      }) as VoteManifest;
    expect(wanted(board({ style: 'pick', batch: 2 }))).toBe(6);
    expect(wanted(board({ style: 'pick', batch: 3 }))).toBe(9);
    expect(wanted(board({ style: 'pick', batch: 4 }))).toBe(8);
    expect(wanted(board({ style: 'rate', perPlayer: 4 }))).toBe(4);
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `Entry ${x}`);
    const pick = board({ style: 'pick', batch: 2 });
    expect(shortfall(pick, six)).toBeNull();
    expect(shortfall(pick, six.slice(1))).toMatch(/needs 6/);
    expect(shortfall(pick, undefined)).toMatch(/0 examples/);
    expect(shortfall(pick, [...six, six[0]])).toMatch(/twice/);
    const dealt = board({ style: 'play' }, { count: 3, each: 1 });
    const samples = six.map((entry, i) => ({ entry, group: String(i) }));
    expect(shortfall(dealt, samples)).toBeNull();
    expect(
      shortfall(
        dealt,
        samples.map((s) => ({ ...s, group: 'same' })),
      ),
    ).toMatch(/1 examples/);
  });
});
