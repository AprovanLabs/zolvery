// Gathers dated events from Wikidata and confirms each year in Wikipedia.
import { intros, pool, views } from '../trivia/wiki';
import { type Fact, fact, grade, wikidataUrl, wikipediaUrl } from './bank';
import { EVENTS, type EventSet, phrase } from './events';
import { contested, excluded } from './exclude';
import {
  bare,
  broad,
  type Candidate,
  type Dated,
  dates,
  described,
  linked,
  when,
} from './wikidata';

const YEARISH = /\b\d{3,4}s?\b|\b\d{1,2}(st|nd|rd|th)[- ]century|\bcentury\b|\bBCE?\b|\bAD\b/i;

/** A description fit to show, without dates. */
export function tidy(d: string | undefined): string {
  if (!d) return '';
  let s = d
    .replace(/\s*\([^)]*\d{3,4}[^)]*\)/g, '')
    .replace(/,?\s+(born|died|b\.|d\.|c\.|fl\.)\s+(in |on |c\. )?\d.*$/i, '')
    .replace(
      /,?\s+(in|on) (January|February|March|April|May|June|July|August|September|October|November|December)\b.*$/,
      '',
    )
    .replace(
      /,?\s*(?:(?:released|published|founded|established|built|written|launched|created|active|painted|made|composed) )?(?:in|from|since|between)\s*(c\.\s*|circa |ca\. )?\d{3,4}((\s*[-–]\s*|\s+(to|until|and|till)\s+)(\d{2,4}|present))?\s*$/i,
      '',
    )
    .replace(/[,\s-]+$/, '')
    .replace(/^(c\.\s*|circa )?\d{3,4}(\s*[-–]\s*\d{2,4})?\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/,? (that|which) (was|were|is|has been|took place|occurred|happened)$/i, '');
  if (/\b(of|in|by|the|and|from|under|launched|built|released|leadership)$/i.test(s)) return '';
  if (
    YEARISH.test(s) ||
    s.length < 6 ||
    s.length > 110 ||
    /wikimedia|disambiguation|https?:|www\.|@/i.test(s)
  )
    return '';
  if (
    /^[A-Z][a-z]+ /.test(s) &&
    /^(A|An|The|Film|Novel|Book|Song|Album|Battle|Treaty|War|Video|Television|Painting|Opera|Play|Musical|Former|American|British)\b/.test(
      s,
    )
  )
    s = s
      .replace(/^(A|An|The) /, '')
      .replace(
        /^(Film|Novel|Book|Song|Album|Battle|Treaty|War|Video|Television|Painting|Opera|Play|Musical|Former)\b/,
        (w) => w.toLowerCase(),
      );
  return s.replace(/^(a|an|the) /i, '');
}

/** The one year the dates agree on. Releases may spread into the next year. */
function agreed(list: Dated[] | undefined, spread: number): number | null {
  if (!list?.length || list.some((d) => d.precision < 9 || d.vague)) return null;
  const ys = list.map((d) => d.year);
  const lo = Math.min(...ys);
  return Math.max(...ys) - lo <= spread ? lo : null;
}

/** Whether the article's opening gives the year, near a fitting word. */
export function confirms(text: string, year: number, says?: RegExp): boolean {
  const re = new RegExp(`(?<![\\d,.])${year}(?!\\d|,\\d|s\\b)`);
  if (!says) return re.test(text.slice(0, 1500));
  return text
    .slice(0, 2500)
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .some((s) => re.test(s) && says.test(s));
}

const beside = (name: string) => {
  const clean = (s: string) => s.replace(/[^\p{L}\d-]/gu, '');
  const short = name
    .split(' ')
    .map((w) => w[0])
    .join('');
  return new RegExp(
    `${clean(name.split(' ')[0])}|${clean(name.split(' ').pop()!)}|\\b${clean(short)}\\b`,
    'u',
  );
};

/** Drops a leading year from a title, as in "1906 San Francisco earthquake". */
const undated = (t: string, year: number) => {
  const s = bare(t)
    .replace(new RegExp(`^${year} `), '')
    .replace(new RegExp(` of ${year}$`), '');
  // "The War" or "the Revolution" says too little.
  return s !== bare(t) && !s.includes(' ') ? t : s;
};

const SPREAD = new Set(['film', 'videogame', 'product', 'album', 'song']);
const KEEPS_YEAR = new Set(['olympics', 'worldcup']);

async function gatherSet(set: EventSet, taken: Set<string>, day: string): Promise<Fact[]> {
  const props = set.date ? set.date.split(' ') : [];
  const found = new Map<string, Candidate>();
  for (const w of [set.where].flat())
    for (const c of await broad(w, set.links, 1500)) found.set(c.id, c);
  const pool0 = [...found.values()]
    .sort((x, y) => y.links - x.links)
    .slice(0, Math.max(400, set.most * 6))
    .filter((c) => !taken.has(c.id) && (!set.titled || set.titled.test(c.title)));
  let ids = pool0.map((c) => c.id);
  const about = await described(ids);
  let list = pool0.filter((c) => {
    const d = about.get(c.id) ?? '';
    return (
      (!set.is || set.is.test(d)) &&
      !set.not?.test(d) &&
      !excluded(c.title, d) &&
      !contested(c.title, d)
    );
  });
  const seen = await views(list.map((c) => c.title));
  list = list
    .filter((c) => (seen.get(c.title) ?? 0) >= set.fame)
    .sort((x, y) => seen.get(y.title)! - seen.get(x.title)!)
    .slice(0, set.most * 2);
  ids = list.map((c) => c.id);

  const dated: [string, Map<string, Dated[]>][] = [];
  if (set.claim) dated.push([set.claim[0], await when(ids, ...set.claim)]);
  for (const p of props) dated.push([p, await dates(ids, p)]);
  const ends = set.end ? await dates(ids, set.end) : new Map<string, Dated[]>();
  const more: [string, Map<string, string[]>][] = [];
  for (const [k, p] of Object.entries(set.more ?? {})) more.push([k, await linked(ids, p)]);
  const text = await intros(list.map((c) => c.title));

  const [first, last] = set.span ?? [100, 2025];
  const out: Fact[] = [];
  const per = new Map<string, number>();
  const asked = new Set<string>();
  for (const c of list) {
    if (out.length >= set.most) break;
    const hit = dated.find(([, m]) => m.has(c.id));
    if (!hit) continue;
    const year = agreed(hit[1].get(c.id), SPREAD.has(set.id) ? 1 : 0);
    if (year === null || year < first || year > last) continue;
    // Wikipedia capitalizes every title, as in "IPhone".
    const name = (KEEPS_YEAR.has(set.id) ? c.title : undated(c.title, year)).replace(
      /^[A-Z](?=[A-Z][a-z])/,
      (l) => l.toLowerCase(),
    );
    if (
      !KEEPS_YEAR.has(set.id) &&
      (YEARISH.test(name) || /^(List|History|Timeline) of|^\d/.test(name))
    )
      continue;
    if (/www\.|https?:|@|\.(com|org|net)\b/i.test(name)) continue;
    if (!confirms(text.get(c.title) ?? '', year, set.says)) continue;
    const m: Record<string, string | number> = {};
    const d = tidy(about.get(c.id)?.replace(/\s*\([^)]*\)$/, ''));
    if (d) m.about = d;
    if (
      set.is &&
      (!d ||
        d.length > 60 ||
        !/^[A-Z]/.test(d) ||
        /^\S+ (?!and|for|the|of|in|or|who)[a-z]{1,3} [A-Z]/.test(d) ||
        /[,;:]|\bwho\b|\bof (?!the )|receiver|recipient|laureate|winner/i.test(d))
    )
      continue;
    if (props.length > 1) m.how = hit[0];
    const end = agreed(ends.get(c.id), 0);
    if (end && end > year) m.end = end;
    // Recent deaths are left out.
    if (set.end === 'P570' && (!m.end || end! > Number(day.slice(0, 4)) - 3)) continue;
    let skip = false;
    for (const [k, map] of more) {
      const v = map.get(c.id);
      if (v?.some((n) => excluded(n) || contested(n))) skip = true;
      // Several names are ambiguous, except for a pair of founders.
      if (v?.length !== 1 || YEARISH.test(v[0])) continue;
      // A credited name must appear beside the year, or it may belong to another step.
      if ((set.beside || k === 'on') && !confirms(text.get(c.title) ?? '', year, beside(v[0])))
        continue;
      m[k] = v[0];
    }
    if (skip) continue;
    // No single creator fills a set.
    const who = String(m.by ?? '');
    if (who && (per.get(who) ?? 0) >= 3) continue;
    const f = fact({
      id: `event:${c.id}`,
      kind: 'event',
      subject: name,
      set: set.id,
      topic: set.topic,
      value: year,
      more: m,
      fame: Math.round(seen.get(c.title)!),
      source: 'wikidata',
      url: wikidataUrl(c.id),
      confirm: wikipediaUrl(c.title),
      checked: day,
      level: 2,
    });
    const said = phrase(f);
    if (!said || asked.has(said[0])) continue;
    asked.add(said[0]);
    if (who) per.set(who, (per.get(who) ?? 0) + 1);
    out.push(f);
  }
  console.log(`${set.id}: ${out.length} of ${pool0.length}`);
  return grade(out);
}

/** Events for items not in `taken`. Each item appears once. */
export async function gatherEvents(taken: Set<string>, day: string, only?: string[]) {
  const sets = EVENTS.filter((s) => !only || only.includes(s.id));
  const all = await pool(sets, 3, async (s) => {
    try {
      return await gatherSet(s, taken, day);
    } catch (e) {
      console.log(`${s.id}: failed, ${(e as Error).message}`);
      return [];
    }
  });
  const seen = new Set<string>();
  return all.flat().filter((f) => !seen.has(f.id) && !!seen.add(f.id));
}
