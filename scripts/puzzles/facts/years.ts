// Turns gathered events into Name the Year items.
import { type QuizEvent, ROUNDS } from '../../../games/name-the-year/years';
import type { Random } from '../../../packages/kit/src/api';
import { type Fact, grade } from './bank';
import { type Draft, sourcesOf } from './draft';
import { phrase } from './events';

const COMMON = new Set(
  'battle siege treaty first second third fourth fifth world becomes founded begins opens opened built launched introduced released published premieres discovered national international university park prize nobel president united states throne england kingdom revolution rebellion uprising expedition voyage museum palace castle cathedral bridge tower station railway airport film series album song band video game summer winter olympics hosts wins takes place fought issued signed makes flight space element'.split(
    ' ',
  ),
);
const words = (s: string) =>
  new Set(
    s
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !COMMON.has(w)),
  );

const plain = (s: string) =>
  s
    .replace(/First World War/g, 'World War I')
    .replace(/Second World War/g, 'World War II')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .toLowerCase()
    .trim();

/** Whether a gathered event tells of something another event of that year already covers. */
export function repeats(f: Fact, others: Fact[]): boolean {
  const mine = words(`${f.subject} ${f.more?.at ?? ''} ${f.more?.won ?? ''}`);
  const name = ` ${plain(f.subject)} `;
  return others.some((o) => {
    if (o.value !== f.value) return false;
    const text = `${o.subject} ${o.text?.event ?? ''}`;
    if (` ${plain(text)} `.includes(name)) return true;
    const theirs = words(text);
    return [...mine].some((w) => theirs.has(w));
  });
}

/** Most of one set in any hundred items. */
const SHARE = 5;
/** How much each item already taken from a set lowers the next. */
const CROWD = 0.12;
/** Sets whose items read alike crowd sooner. */
const ALIKE = new Set([
  'aircraft',
  'band',
  'car',
  'nobel-literature',
  'nobel-physics',
  'president',
  'transit',
  'element',
  'monarch',
  'park',
  'press',
  'state',
  'storm',
  'team',
  'university',
]);

/**
 * Up to `most` items, the best known first, spread over sets and eras. Each
 * run of five holds one event from every era.
 */
export function yearDrafts(facts: Fact[], random: Random, most = Infinity): Draft[] {
  const ready = facts.flatMap((f) => {
    const said = f.kind === 'event' ? phrase(f) : null;
    return said ? [{ f, said, year: f.value as number }] : [];
  });
  const n = Math.min(most, ready.length);
  const cap = Math.max(3, Math.ceil((n * SHARE) / 100));
  const few = Math.max(2, Math.ceil(cap / 2));
  const count = new Map<string, number>();
  const asked = new Set<string>();
  const chosen: typeof ready = [];
  // Favor the famous, with some chance so later batches stay varied, and
  // spread the choice over sets.
  const rank = new Map<string, number>();
  const order = ready
    .map((r) => ({ r, k: Math.log((r.f.fame ?? 0) + 2) + random.next() * 1.5 }))
    .sort((a, b) => b.k - a.k)
    .map((x) => {
      const i = rank.get(x.r.f.set) ?? 0;
      rank.set(x.r.f.set, i + 1);
      return { r: x.r, k: x.k - i * CROWD * (ALIKE.has(x.r.f.set) ? 2.5 : 1) };
    })
    .sort((a, b) => b.k - a.k)
    .map((x) => x.r);
  for (const limit of [cap, Infinity])
    for (const r of order) {
      if (chosen.length >= n) break;
      const c = count.get(r.f.set) ?? 0;
      if (c >= (limit < Infinity && ALIKE.has(r.f.set) ? few : limit) || asked.has(r.said[0]))
        continue;
      asked.add(r.said[0]);
      count.set(r.f.set, c + 1);
      chosen.push(r);
    }
  // Levels are relative to this batch, so its days keep a mix.
  const level = new Map(
    grade(
      chosen.map(({ f }) => ({
        id: f.id,
        fame: (3 - f.level) * 1e7 + (f.fame ?? 0),
        level: f.level,
      })),
    ).map((g) => [g.id, g.level]),
  );
  chosen.sort((a, b) => a.year - b.year || (a.f.id < b.f.id ? -1 : 1));
  const eras = Array.from({ length: ROUNDS }, (_, i) =>
    random.shuffle(
      chosen.slice(
        Math.floor((i * chosen.length) / ROUNDS),
        Math.floor(((i + 1) * chosen.length) / ROUNDS),
      ),
    ),
  );
  const out: Draft[] = [];
  for (let i = 0; eras.some((e) => e.length > i); i++)
    eras.forEach((era, band) => {
      const r = era[i];
      if (!r) return;
      const [event, note] = r.said;
      const content: QuizEvent = { event, year: r.year, topic: r.f.topic, note };
      out.push({
        id: r.f.id,
        content: { ...content },
        ask: event,
        answer: String(r.year),
        detail: note,
        group: r.f.topic,
        level: level.get(r.f.id),
        band,
        sources: sourcesOf(r.f),
      });
    });
  return out;
}
