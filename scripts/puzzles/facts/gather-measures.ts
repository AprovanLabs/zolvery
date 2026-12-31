// Gathers measured facts for Rough Guess: World Bank indicators for countries,
// and sizes, counts, and durations from Wikidata, NASA, and the US Census.
import { readFileSync } from 'node:fs';
import { download, unzip } from '../sources';
import { get, intros, pool, sparql, views } from '../trivia/wiki';
import { type Fact, fact, grade, slug, wikidataUrl, wikipediaUrl } from './bank';
import { INDICATORS, usableMeasure } from './estimates';
import { country } from './events';
import { contested, excluded } from './exclude';
import {
  type Amount,
  bare,
  broad,
  type Candidate,
  chunks,
  described,
  linked,
  ofClass,
} from './wikidata';

// ---------- Countries ----------

/** Countries by how well known they are. */
const COUNTRIES: string[][] = [
  'USA=the United States|CAN=Canada|MEX=Mexico|BRA=Brazil|ARG=Argentina|GBR=the United Kingdom|FRA=France|DEU=Germany|ITA=Italy|ESP=Spain|NLD=the Netherlands|CHE=Switzerland|SWE=Sweden|NOR=Norway|IRL=Ireland|GRC=Greece|TUR=Turkey|EGY=Egypt|NGA=Nigeria|KEN=Kenya|ZAF=South Africa|IND=India|CHN=China|JPN=Japan|KOR=South Korea|IDN=Indonesia|AUS=Australia|NZL=New Zealand|SAU=Saudi Arabia|THA=Thailand',
  'CHL=Chile|PER=Peru|COL=Colombia|CUB=Cuba|JAM=Jamaica|PRT=Portugal|BEL=Belgium|AUT=Austria|DNK=Denmark|FIN=Finland|ISL=Iceland|POL=Poland|CZE=Czechia|HUN=Hungary|ETH=Ethiopia|GHA=Ghana|MAR=Morocco|TZA=Tanzania|PAK=Pakistan|BGD=Bangladesh|PHL=the Philippines|VNM=Vietnam|MYS=Malaysia|SGP=Singapore|MNG=Mongolia|NPL=Nepal|LKA=Sri Lanka|ARE=the United Arab Emirates|QAT=Qatar|KAZ=Kazakhstan',
  'ECU=Ecuador|BOL=Bolivia|URY=Uruguay|PRY=Paraguay|CRI=Costa Rica|PAN=Panama|GTM=Guatemala|DOM=the Dominican Republic|BHS=the Bahamas|ROU=Romania|BGR=Bulgaria|HRV=Croatia|SRB=Serbia|SVK=Slovakia|SVN=Slovenia|EST=Estonia|LVA=Latvia|LTU=Lithuania|LUX=Luxembourg|MLT=Malta|DZA=Algeria|TUN=Tunisia|SEN=Senegal|UGA=Uganda|RWA=Rwanda|ZMB=Zambia|ZWE=Zimbabwe|BWA=Botswana|NAM=Namibia|MDG=Madagascar|AGO=Angola|JOR=Jordan|OMN=Oman|KWT=Kuwait|UZB=Uzbekistan|KHM=Cambodia|LAO=Laos|FJI=Fiji',
].map((s) => s.split('|'));

const WB = 'https://api.worldbank.org/v2';
/** Years when travel figures say more about the pandemic than the country. */
const ODD_YEARS = new Set([2020, 2021]);

async function openLicense(code: string): Promise<boolean> {
  const m = await get(`${WB}/sources/2/series/${code}/metadata?format=json`);
  const meta: { id: string; value: string }[] =
    m?.source?.[0]?.concept?.[0]?.variable?.[0]?.metatype ?? [];
  return meta.find((x) => x.id === 'License_Type')?.value === 'CC BY-4.0';
}

type Series = Map<number, number>;

/** The latest World Bank figure of each indicator for about a hundred countries. */
export async function gatherCountries(day: string): Promise<Fact[]> {
  const now = Number(day.slice(0, 4));
  const names = new Map<string, { name: string; level: number }>();
  COUNTRIES.forEach((list, i) => {
    for (const c of list) {
      const [iso, name] = c.split('=');
      names.set(iso, { name, level: i + 1 });
    }
  });
  const open = await pool(INDICATORS, 4, (i) => openLicense(i.code));
  const kept = INDICATORS.filter((ind, i) => {
    if (!open[i]) console.log(`${ind.code}: skipped, not CC BY-4.0`);
    return open[i];
  });
  const data = new Map<string, Series>();
  const iso2 = new Map<string, string>();
  await pool(chunks(kept, 4), 3, async (part) => {
    const v = await get(
      `${WB}/country/all/indicator/${part.map((i) => i.code).join(';')}?source=2&date=${now - 10}:${now}&format=json&per_page=20000`,
    );
    if (v?.[0]?.pages !== 1) throw new Error('Unexpected reply from the World Bank');
    for (const r of v[1]) {
      if (r.value === null || !names.has(r.countryiso3code)) continue;
      iso2.set(r.countryiso3code, r.country.id);
      const key = `${r.countryiso3code}:${r.indicator.id}`;
      if (!data.has(key)) data.set(key, new Map());
      data.get(key)!.set(Number(r.date), r.value);
    }
  });
  const latest = (s: Series | undefined, travel = false) =>
    [...(s?.keys() ?? [])].filter((y) => !(travel && ODD_YEARS.has(y))).sort((a, b) => b - a)[0];
  /** The figure of the same year, or the nearest within two. */
  const near = (iso: string, code: string, year: number) => {
    const s = data.get(`${iso}:${code}`);
    for (const d of [0, -1, 1, -2, 2]) if (s?.has(year + d)) return s.get(year + d);
  };
  const out: Fact[] = [];
  for (const ind of kept) {
    const years = [...names.keys()]
      .map((iso) => latest(data.get(`${iso}:${ind.code}`), ind.travel))
      .filter(Boolean)
      .sort();
    const usual = years[years.length >> 1];
    let n = 0;
    for (const [iso, { name, level }] of names) {
      const s = data.get(`${iso}:${ind.code}`);
      const year = latest(s, ind.travel);
      if (!year || year < usual - 4) continue;
      const value = Number((s!.get(year)! * (ind.scale ?? 1)).toPrecision(6));
      if (!(value >= (ind.least ?? 0)) || value <= 0) continue;
      const more: Record<string, string | number> = { country: iso };
      const pop = near(iso, 'SP.POP.TOTL', year);
      const land = near(iso, 'AG.LND.TOTL.K2', year);
      if (pop) more.pop = Math.round(pop);
      if (land) more.land = Math.round(land);
      const f = fact({
        id: `wb:${iso}:${ind.code}`,
        kind: 'measure',
        subject: name,
        set: ind.set,
        topic: ind.topic,
        value,
        unit: ind.unit,
        year,
        more,
        source: 'worldbank',
        by: `World Bank, World Development Indicators ${year}`,
        url: `https://data.worldbank.org/indicator/${ind.code}?locations=${iso2.get(iso)}`,
        checked: day,
        level,
      });
      if (!usableMeasure(f)) continue;
      out.push(f);
      n++;
    }
    console.log(`${ind.set}: ${n}`);
  }
  return out;
}

// ---------- Wikidata ----------

const ids = (list: string[]) => `VALUES ?x { ${list.map((i) => `wd:${i}`).join(' ')} }`;
const batched = async (list: string[], q: (v: string) => string, n = 150) =>
  (await pool(chunks([...new Set(list)], n), 2, (c) => sparql(q(ids(c))))).flat();

interface Reading extends Amount {
  /** What a qualifier says was measured, in lower case. */
  of: string;
}

/** Units Wikidata leaves unconverted, in seconds. */
const LOOSE: Record<string, [string, number]> = {
  Q5151: ['Q11574', 2629800],
  Q24564698: ['Q11574', 31557600],
};

/** Best-ranked amounts. Asks for converted and plain values together, which is quicker than `amounts`. */
async function readings(list: string[], p: string): Promise<Map<string, Reading[]>> {
  const rows = await batched(
    list,
    (
      v,
    ) => `SELECT ?x ?s ?v ?u ?rv ?ru ?d ?o ?ol WHERE { ${v} ?x p:${p} ?s. ?s a wikibase:BestRank; psv:${p} ?r.
    ?r wikibase:quantityAmount ?rv; wikibase:quantityUnit ?ru.
    OPTIONAL { ?s psn:${p} ?m. ?m wikibase:quantityAmount ?v; wikibase:quantityUnit ?u }
    OPTIONAL { ?s pq:P585 ?d }
    OPTIONAL { VALUES ?k { pq:P518 pq:P1011 pq:P1013 pq:P3005 } ?s ?k ?o. OPTIONAL { ?o rdfs:label ?ol FILTER(lang(?ol) = 'en') } } }`,
  );
  const seen = new Map<string, Reading>();
  const out = new Map<string, Reading[]>();
  for (const r of rows) {
    const of = (r.ol ?? r.o ?? '').toLowerCase();
    const had = seen.get(r.s);
    if (had) {
      if (of && !had.of.includes(of)) had.of += ` ${of}`;
      continue;
    }
    const [unit, k] = r.v ? [r.u, 1] : (LOOSE[r.ru] ?? [r.ru, 1]);
    const a: Reading = {
      value: Number(r.v ?? r.rv) * k,
      unit,
      year: r.d ? Number(r.d.slice(0, 4)) : undefined,
      part: !!of,
      of,
    };
    seen.set(r.s, a);
    out.set(r.x, [...(out.get(r.x) ?? []), a]);
  }
  return out;
}

// ---------- Checking against Wikipedia ----------

interface Dim {
  /** Wikidata unit. */
  from: string;
  unit: string;
  /** Size of `unit` in Wikidata's unit. */
  size: number;
  /** Other ways an article writes it, as multiples of `unit`. */
  also: Record<string, number>;
}

const LEN = {
  m: 1,
  km: 1000,
  cm: 0.01,
  ft: 0.3048,
  mi: 1609.344,
  yd: 0.9144,
  ly: 9.4607e15,
  pc: 3.0857e16,
  au: 1.496e11,
};
const TIME = { s: 1, min: 60, h: 3600, d: 86400, wk: 604800, mo: 2629800, y: 31557600 };
const scaled = (t: Record<string, number>, k: number, only?: string) =>
  Object.fromEntries(
    Object.entries(t)
      .filter(([u]) => !only || only.split(' ').includes(u))
      .map(([u, v]) => [u, v / k]),
  );
const DIMS: Record<string, Dim> = {
  m: { from: 'Q11573', unit: 'm', size: 1, also: scaled(LEN, 1, 'm ft km') },
  km: { from: 'Q11573', unit: 'km', size: 1000, also: scaled(LEN, 1000, 'km mi m') },
  far: { from: 'Q11573', unit: 'km', size: 1000, also: scaled(LEN, 1000, 'km mi au') },
  ly: {
    from: 'Q11573',
    unit: 'light-years',
    size: 9.4607e15,
    also: scaled(LEN, 9.4607e15, 'ly pc'),
  },
  km2: {
    from: 'Q25343',
    unit: 'km²',
    size: 1e6,
    also: { km2: 1, mi2: 2.58999, ha: 0.01, acre: 0.00404686 },
  },
  km3: {
    from: 'Q25517',
    unit: 'km³',
    size: 1e9,
    also: { km3: 1, mi3: 4.16818, hm3: 0.001, acreft: 1.2335e-6 },
  },
  flow: { from: 'Q794261', unit: 'm³/s', size: 1, also: { m3s: 1, ft3s: 0.0283168 } },
  min: { from: 'Q11574', unit: 'minutes', size: 60, also: scaled(TIME, 60, 'min h') },
  days: { from: 'Q11574', unit: 'days', size: 86400, also: scaled(TIME, 86400, 'h d wk mo y') },
  years: { from: 'Q11574', unit: 'years', size: 31557600, also: { y: 1 } },
  kmh: { from: 'Q182429', unit: 'km/h', size: 1 / 3.6, also: { kmh: 1, mph: 1.609344 } },
  n: { from: 'Q199', unit: '', size: 1, also: { '': 1 } },
};

const UNIT_WORDS: [RegExp, string][] = [
  [/^(km ?\/ ?h|kph|kmh|kilomet(er|re)s? per hour)/i, 'kmh'],
  [/^(mph|mi\/h|miles? per hour)/i, 'mph'],
  [/^(m3\/s|m³\/s|cu ?m\/s|cubic met(er|re)s? per second)/i, 'm3s'],
  [/^(cu ?ft\/s|ft3\/s|ft³\/s|cfs|cubic feet per second)/i, 'ft3s'],
  [/^(km2|km²|km\^2|sq\.? ?km|square[- ]kilomet)/i, 'km2'],
  [/^(sq\.? ?mi|mi2|mi²|square[- ]mile)/i, 'mi2'],
  [/^(ha\b|hectares?)/i, 'ha'],
  [/^(acre[-. ]?(ft|feet|foot))/i, 'acreft'],
  [/^(acres?)\b/i, 'acre'],
  [/^(km3|km³|cu ?km|cubic kilomet)/i, 'km3'],
  [/^(cu ?mi|mi3|mi³|cubic mile)/i, 'mi3'],
  [/^(hm3|hm³|million (m3|m³|cubic met))/i, 'hm3'],
  [/^(light[- ]?years?|ly\b|l\.y\.)/i, 'ly'],
  [/^(parsecs?|pc\b)/i, 'pc'],
  [/^(au\b|astronomical units?)/i, 'au'],
  [/^(km\b|kilomet)/i, 'km'],
  [/^(miles?|mi)\b/i, 'mi'],
  [/^(m\b|met(er|re)s?\b)/i, 'm'],
  [/^(ft\b|feet|foot)\b/i, 'ft'],
  [/^(min|mins|minutes?)\b/i, 'min'],
  [/^(h|hr|hrs|hours?)\b/i, 'h'],
  [/^(d|days?)\b/i, 'd'],
  [/^(wk|weeks?)\b/i, 'wk'],
  [/^(months?)\b/i, 'mo'],
  [/^(y|yr|yrs|years?)\b/i, 'y'],
];
const WORDS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
};
const SCALE: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, lakh: 1e5 };

/** Article source as rough plain text, with measurements spelled out. */
function plain(w: string): string {
  let t = w
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>/]*\/>/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/\{\{\s*(cite|citation|sfn|efn|coord)[^{}]*\}\}/gi, '')
    .replace(/&nbsp;|&#160;|\{\{(nbsp|snd|spaced ndash)\}\}/g, ' ')
    .replace(
      /\{\{\s*(formatnum|nts|val|nowrap|nobr)\s*[:|]\s*([\d.,]+)\s*(\|\s*[\d.]+\s*)?(\|\s*e\s*=\s*(-?\d+))?[^{}]*?(\|\s*u(l)?\s*=\s*([^|}]+))?[^{}]*\}\}/gi,
      (_, _f, n, _e, _x, e, _u, _l, u) =>
        `${e ? Number(n.replace(/,/g, '')) * 10 ** Number(e) : n} ${u ?? ''}`,
    )
    .replace(
      /\{\{\s*(convert|cvt)\s*\|\s*([\d.,]+)\s*(?:\|\s*(?:-|–|to|and|or|x|by)\s*\|\s*([\d.,]+)\s*)?\|\s*([^|}]+)[^{}]*\}\}/gi,
      (_, _f, a, b, u) => `${a} ${u}${b ? ` to ${b} ${u}` : ''}`,
    )
    .replace(/\{\{\s*(duration|runtime)\s*\|[^{}]*\}\}/gi, (s) => {
      const h = Number(/h(?:ours?)?\s*=\s*(\d+)/.exec(s)?.[1] ?? 0);
      const m = Number(/m(?:in(?:utes)?)?\s*=\s*(\d+)/.exec(s)?.[1] ?? 0);
      return `${h * 60 + m} minutes`;
    })
    .replace(/\{\{\s*(?:film date|start date)[^{}]*\}\}/gi, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '');
  t = t.replace(/(\d)\s*×\s*10\s*\^?\s*(\d+)/g, '$1e$2');
  return t;
}

/** Every figure in a text, as [amount, unit]. */
function read(text: string): [number, string][] {
  const out: [number, string][] = [];
  const t = text
    .replace(/(\d)[,\u2009\u202f\u00a0](?=\d{3}\b)/g, '$1')
    .replace(
      /\b(twenty|thirty|forty|fifty)[- ](two|three|four|five|six|seven|eight|nine)\b/gi,
      (_, a, b) => String(WORDS[a.toLowerCase()] + WORDS[b.toLowerCase()]),
    )
    .replace(
      /\b([a-z]+)(?=[- ](and a half )?(days?|weeks?|months?|years?|hours?|minutes?)\b)/gi,
      (w) => (Object.hasOwn(WORDS, w.toLowerCase()) ? String(WORDS[w.toLowerCase()]) : w),
    );
  const re =
    /(?<![\w.])(\d+(?:\.\d+)?(?:e\d+)?)( and a half)?(?:\s*(thousand|million|billion|lakh)\b)?(?:\s*(?:-|–|—|to|or|and)\s*(\d+(?:\.\d+)?)(?:\s*(thousand|million|billion))?)?[\s-]*(?:Earth |earth |sidereal )?([^\n]{0,28})/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const k = SCALE[m[3] ?? m[5] ?? ''] ?? 1;
    const a = (Number(m[1]) + (m[2] ? 0.5 : 0)) * k;
    const b = m[4] ? Number(m[4]) * k : 0;
    const tail = m[6];
    let unit = '';
    if (m[3] === 'million' && /^(m3|m³|cubic met)/i.test(tail)) unit = 'hm3';
    else
      for (const [r, u] of UNIT_WORDS)
        if (r.test(tail)) {
          unit = u;
          break;
        }
    const fix = unit === 'hm3' && m[3] === 'million' ? 1e-6 : 1;
    out.push([a * fix, unit]);
    if (unit) out.push([a, '']);
    if (b > a) {
      out.push([b * fix, unit], [((a + b) / 2) * fix, unit]);
      if (unit) out.push([b, '']);
    }
    re.lastIndex = m.index + m[0].length - tail.length;
  }
  return out;
}

/** Whether a text states roughly this figure. */
function states(found: [number, string][], value: number, dim: Dim, tol: number): boolean {
  return found.some(([n, u]) => {
    const k = dim.also[u];
    if (k === undefined) return false;
    // Bare small numbers and years prove little.
    if (u === '' && (n < 1000 || (n >= 1800 && n <= 2030 && Number.isInteger(n)))) return false;
    return Math.abs((n * k) / value - 1) <= tol;
  });
}

/** The source of each article, used only to check facts. */
async function sources(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await pool(chunks([...new Set(titles)], 15), 3, async (batch) => {
    let more: Record<string, string> = {};
    do {
      const q = new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        prop: 'revisions',
        rvprop: 'content',
        rvslots: 'main',
        titles: batch.join('|'),
        ...more,
      });
      const v = await get(`https://en.wikipedia.org/w/api.php?${q}`);
      for (const p of v?.query?.pages ?? []) {
        const c = p.revisions?.[0]?.slots?.main?.content;
        if (c) out.set(p.title, c);
      }
      more = v?.continue ?? {};
    } while (Object.keys(more).length);
  });
  return out;
}

/** The lines of an infobox that name this measure, with the unit their key implies. */
function boxed(text: string, key: RegExp, first = false): [number, string][] {
  const head = text.slice(0, Math.max(0, text.search(/\n==[^=]/)) || 15000).slice(0, 20000);
  const out: [number, string][] = [];
  for (const m of head.matchAll(/\|\s*([a-z_0-9 ]+?)\s*=([^\n]*)/gi)) {
    const k = m[1].toLowerCase();
    if (!key.test(k)) continue;
    const found = first ? read(m[2]).slice(0, 1) : read(m[2]);
    const hint =
      /(?:_|\s)(km2|sq_?mi|mi2|km3|km|mi|ft|m|ha|acre|acres|sqkm|kmh|mph|kph|ly|pc|au|days?|min)$/.exec(
        k.replace(/_ref$/, ''),
      )?.[1];
    const u =
      hint &&
      ({ sq_mi: 'mi2', sqmi: 'mi2', sqkm: 'km2', acres: 'acre', kph: 'kmh', day: 'd', days: 'd' }[
        hint
      ] ??
        hint);
    for (const [n, unit] of found) {
      out.push([n, unit]);
      if (!unit && u) out.push([n, u]);
    }
  }
  return out;
}

// ---------- Names ----------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether English puts "the" before a name, judged from how its article uses it. */
function takesThe(name: string, intro: string, fallback: boolean): boolean {
  if (/^the /i.test(name)) return true;
  const head = intro.slice(0, 200);
  if (head.startsWith(`The ${name}`)) return true;
  if (new RegExp(`^${esc(name)}\\b`).test(head)) {
    const withThe =
      intro.match(new RegExp(`\\b[Tt]he ${esc(name)}\\b(?! [A-Z])`, 'g'))?.length ?? 0;
    const all = intro.match(new RegExp(`\\b${esc(name)}\\b(?! [A-Z])`, 'g'))?.length ?? 0;
    return all > 2 && withThe / all > 0.6;
  }
  const withThe = intro.match(new RegExp(`\\b[Tt]he ${esc(name)}\\b(?! [A-Z])`, 'g'))?.length ?? 0;
  const all = intro.match(new RegExp(`\\b${esc(name)}\\b(?! [A-Z])`, 'g'))?.length ?? 0;
  return all ? withThe / all >= 0.5 : fallback;
}

const withThe = (s: string) => (/^the /i.test(s) ? `the ${s.slice(4)}` : `the ${s}`);

/** Names that read oddly or say too little on their own. */
const RENAME: Record<string, string> = {
  'Washington, D.C.': 'Washington, D.C.',
  'Hawaii (island)': 'the island of Hawaii',
  'Grand Canal (China)': 'the Grand Canal of China',
  'Annapurna I': 'Annapurna',
  'Dhaulagiri I': 'Dhaulagiri',
  Matterhorn: 'the Matterhorn',
  Eiger: 'the Eiger',
  Jungfrau: 'the Jungfrau',
  Sahara: 'the Sahara',
  Namib: 'the Namib',
  'Big Ben': 'Big Ben',
  'Taipei 101': 'Taipei 101',
  'Tokyo Skytree': 'Tokyo Skytree',
  'Rose Bowl (stadium)': 'the Rose Bowl',
  'Bernabéu (stadium)': 'the Bernabéu Stadium',
  'Maracanã Stadium': 'the Maracanã Stadium',
  'Camp Nou': 'Camp Nou',
  'Old Trafford': 'Old Trafford',
  'Madison Square Garden': 'Madison Square Garden',
  'Philadelphia City Hall': 'Philadelphia City Hall',
  'Grande Arche': 'the Grande Arche',
  'Tour Montparnasse': 'the Tour Montparnasse',
  'Fernsehturm Berlin': 'the Berlin TV Tower',
  'Q1 (building)': 'the Q1 tower',
  "Regent's Park": "Regent's Park",
  'Issyk-Kul': 'Lake Issyk-Kul',
  Vänern: 'Lake Vänern',
  Vättern: 'Lake Vättern',
  'Tonle Sap': 'Tonlé Sap',
  Ireland: 'the island of Ireland',
  'Malta (island)': 'the island of Malta',
  Zealand: 'the island of Zealand',
  Flores: 'the island of Flores',
  Timor: 'the island of Timor',
  'New Britain': 'the island of New Britain',
  'Newfoundland (island)': 'the island of Newfoundland',
  'Melbourne Cricket Ground': 'the Melbourne Cricket Ground',
  'Stade de France': 'the Stade de France',
  'Parc des Princes': 'the Parc des Princes',
  Westfalenstadion: 'the Westfalenstadion',
  'Stadio Olimpico': 'the Stadio Olimpico',
  'Tokyo Dome': 'the Tokyo Dome',
  'Caesars Superdome': 'the Caesars Superdome',
  'Olympiastadion (Berlin)': 'the Olympiastadion in Berlin',
  MTR: 'the MTR in Hong Kong',
  'Los Angeles Metro Rail': 'Los Angeles Metro Rail',
  'SMART Tunnel': 'the SMART Tunnel',
  'Main (river)': 'the River Main',
  'Inn (river)': 'the River Inn',
  'Konkan Railway zone': 'the Konkan Railway',
  'Magic Kingdom': 'the Magic Kingdom',
  Saimaa: 'Lake Saimaa',
  Mälaren: 'Lake Mälaren',
  'Stuart Highway': 'the Stuart Highway',
  'Cascata delle Marmore': 'the Cascata delle Marmore',
  Efteling: 'the Efteling',
  'Gran Torre Costanera': 'the Gran Torre Costanera',
  'Prudential Center': 'the Prudential Center',
  'Sundarbans National Park': 'the Sundarbans National Park',
  'Cairngorms National Park': 'the Cairngorms National Park',
  'Fitz Roy': 'Mount Fitz Roy',
  'Montserrat (mountain)': 'Montserrat in Catalonia',
};

/** Subjects whose figures mislead, that recall grim events, or whose names are disputed. */
const LEFT_OUT =
  /^(Mount Rushmore|Devils Tower|Île Amsterdam|Abu Raj|Mount Pelée|Nevado del Ruiz|Red River|Somme|2 World Trade Center|Equestrian statue.*|Empire State Building|Marco Polo Bridge|Mont d'Ambin Base Tunnel|Grand Canal|Hillsborough Stadium|Dry Falls|Chongqing|Singapore|Museum of Science and Industry|Virunga National Park|Babel|Stalker|Her|Brokeback Mountain|The Help|Silver Linings Playbook|Moulin Rouge!|King Kong|North Sentinel Island|Diego Garcia|Iwo Jima|Guadalcanal|Gulf of Mexico|Lake Nyos|Lake Monoun|Lake Vostok|Kati Thanda.*|Great Salt Lake|Salton Sea|Lake Chad|Aral Sea|.*Chaubunagungamaug|Colosseum|Camp Nou|Estadio Azteca|Olympic Stadium.*|Estadio Monumental.*|Anne Frank House|Guaíra Falls|American Falls|Horseshoe Falls|Brenner Base Tunnel|.*Bridge–Tunnel|Liverpool and Manchester Railway|Chesapeake and Ohio Canal|Río de la Plata|Cygnus X-1|UY Scuti|Eta Carinae|Kuala Lumpur|Leeds|Delhi|Athens|Beirut|Manila|Grand Lisboa|Ponte City|7 World Trade Center|Notre-Dame Basilica|.*Revolución|Monumento .*|Titanic|.*Britannic|USS .*|HMS .*|USNS .*|Oppenheimer|Once Upon a Time.*|.*Terminator.*|Alien|Aliens|The Dark Knight.*|The Sixth Sense|Donnie Darko|Blade Runner.*|Deadpool.*|Logan|Joker|Watchmen|V for Vendetta|Kill Bill.*|The Wolf of Wall Street|American Pie|The Hangover.*|Borat.*|Ted|Superbad|Pan's Labyrinth|Gremlins|Jaws|Godzilla.*|District 9|Children of Men|Twin Peaks|Dark|Supernatural|The X-Files|Game of Thrones|The Boys|Rick and Morty|South Park|Family Guy|American Dad.*|Archer|BoJack Horseman|Sex and the City|Two and a Half Men|It's Always Sunny.*|Arrested Development|Veep|Shameless|Lost|Black Mirror|Buffy.*|The Vampire Diaries|True Blood|Battlestar Galactica.*|Westworld|Desperate Housewives|Girls|Entourage|Californication|Weeds|Fleabag|Barry|Schitt's Creek)$/;

const tidyName = (title: string) => bare(title).replace(/\s+/g, ' ').trim();

/** Well-known animals by article title, with the name players read where it differs. */
const ANIMALS = Object.fromEntries(
  'Cheetah|African bush elephant|Asian elephant|Blue whale|Bowhead whale|Dog|Cat|Horse|Cattle=cow|Pig|Sheep|Goat|Donkey|Giraffe|Hippopotamus|White rhinoceros|Black rhinoceros|Indian rhinoceros|Lion|Tiger|Leopard|Jaguar|Cougar|Snow leopard|Wolf|Red fox|Arctic fox|Fennec fox|Coyote|Koala|Common wombat|Platypus|Short-beaked echidna|Virginia opossum|Raccoon|Striped skunk|North American beaver|Eurasian beaver|Capybara|House mouse|Brown rat|Golden hamster|Guinea pig|European rabbit|European hare|Eastern gray squirrel|Red squirrel|European hedgehog|Groundhog|North American porcupine|Chimpanzee|Bonobo|Western gorilla|Eastern gorilla|Bornean orangutan|Sumatran orangutan|Olive baboon|Mandrill|Rhesus macaque|Japanese macaque|Ring-tailed lemur|Brown-throated sloth|Giant anteater|Aardvark|Dromedary=dromedary camel|Bactrian camel|Llama|Alpaca|Moose|Elk|Red deer|White-tailed deer|Reindeer|American bison|European bison|Water buffalo|African buffalo|Domestic yak=yak|Muskox|Pronghorn|Impala|Blue wildebeest|Plains zebra|Okapi|Common warthog=warthog|Wild boar|South American tapir|Malayan tapir|Humpback whale|Sperm whale|Fin whale|Gray whale|Orca|Common bottlenose dolphin=bottlenose dolphin|Beluga whale|Narwhal|Harbor porpoise|Eurasian otter|North American river otter|Giant otter|West Indian manatee|Dugong|Spotted hyena|Meerkat|Ferret|Eurasian lynx|Canada lynx|Bobcat|Caracal|Serval|Ocelot|African wild dog|Dhole|Tasmanian devil|Sugar glider|Naked mole-rat|Indian flying fox|Long-tailed chinchilla=chinchilla|Mongolian gerbil|Springbok|Greater kudu|Common eland|Gemsbok|Saiga antelope|Chamois|Alpine ibex|Bighorn sheep|Mountain goat|Addax|Gaur|Clouded leopard|Fishing cat|Sand cat|Maned wolf|Ethiopian wolf|Common raccoon dog=raccoon dog|Fossa (animal)=fossa|Aye-aye|Indri|Philippine tarsier|Gelada|Hamadryas baboon|Proboscis monkey|Golden snub-nosed monkey|Common marmoset|Golden lion tamarin|Kinkajou|Binturong|Quokka|Numbat|Greater bilby=bilby|Dingo|Amazon river dolphin|North Atlantic right whale|Pygmy hippopotamus|Guanaco|Vicuña|Mule deer|Nutria|Muskrat|Black-tailed prairie dog|Snowshoe hare|Eastern cottontail|Siamang|Honey badger|Golden jackal'
    .split('|')
    .map((s) => {
      const [t, n] = s.split('=');
      return [t, n ?? t[0].toLowerCase() + t.slice(1)];
    }),
);
/** Animals whose names start with a proper adjective. */
for (const [t, n] of Object.entries(ANIMALS))
  if (
    /^(african|asian|indian|american|north|virginia|eurasian|european|bornean|sumatran|japanese|philippine|bactrian|malayan|california|hawaiian|west indian|canada|tasmanian|ethiopian|arctic|amazon|javan|mongolian|siberian|bengal|amur|kodiak|chinese|patagonian|alpine|etruscan|egyptian|sunda|senegal|sulawesi)\b/.test(
      n,
    )
  )
    ANIMALS[t] = n
      .split(' ')
      .map((w, i) =>
        i === 0 || /^(american|indian|sulawesi)$/.test(w) ? w[0].toUpperCase() + w.slice(1) : w,
      )
      .join(' ');

const BIRDS = Object.fromEntries(
  'Common ostrich=ostrich|Emu|Southern cassowary|Greater rhea|Emperor penguin|King penguin|Adélie penguin|Gentoo penguin|Little penguin|Wandering albatross|Laysan albatross|Bald eagle|Golden eagle|Harpy eagle|Peregrine falcon|Andean condor|California condor|Western barn owl=barn owl|Snowy owl|Great horned owl|Eurasian eagle-owl|Common raven|House sparrow|European robin|American robin|Common starling|Barn swallow|Common swift|Rock dove=rock pigeon|Mallard|Mute swan|Canada goose|Greater flamingo|American flamingo|Great white pelican|Brown pelican|Grey heron|Great blue heron|White stork|Common crane|Whooping crane|Indian peafowl|Wild turkey|Chicken|Common pheasant|Atlantic puffin|Ruby-throated hummingbird|Scarlet macaw|Grey parrot|Budgerigar|Kākāpō|Kea|Laughing kookaburra|Toco toucan|Great spotted woodpecker|Common kingfisher|Osprey|Red-tailed hawk|Turkey vulture|Shoebill|Secretarybird|Kori bustard|Great bustard|Common loon|Northern gannet|Great cormorant|Roseate spoonbill|African sacred ibis|Sulphur-crested cockatoo|Blue-and-yellow macaw|Resplendent quetzal|Greater roadrunner|Northern cardinal|Blue jay|Eurasian magpie|American crow|Carrion crow|European herring gull=herring gull|Arctic tern|Common tern|Magnificent frigatebird|Blue-footed booby|Great frigatebird|Black swan|Wood duck|Common eider|Mandarin duck|Japanese quail|Helmeted guineafowl|Red junglefowl|Superb lyrebird|Eurasian hoopoe|Great hornbill|Southern ground hornbill|Red-crowned crane|Sandhill crane|Sarus crane|Marabou stork|Jabiru'
    .split('|')
    .map((s) => {
      const [t, n] = s.split('=');
      const keep =
        /^(Adélie|Laysan|Andean|California|Eurasian|European|American|Canada|Indian|Atlantic|African|Japanese)\b/.test(
          t,
        );
      return [t, n ?? (keep ? t : t.toLowerCase())];
    }),
);

/** Long walks by article title. */
const TRAILS = Object.fromEntries(
  "Appalachian Trail|Pacific Crest Trail|Continental Divide Trail|Te Araroa=Te Araroa|West Highland Way|Pennine Way|South West Coast Path|Tour du Mont Blanc|John Muir Trail|Via Francigena|Hadrian's Wall Path|Great Divide Trail|Bruce Trail|Florida Trail|Arizona Trail|Colorado Trail|Long Trail|Ice Age Trail|North Country Trail|Bibbulmun Track|Kungsleden|Lycian Way|Coast to Coast Walk|Offa's Dyke Path|Wales Coast Path|Larapinta Trail|Heysen Trail|Australian Alps Walking Track|Haute Route|Rheinsteig|Rennsteig|Westweg|Via Alpina|Camino del Norte|Pilgrim's Route|Annapurna Circuit|Cotswold Way|Cleveland Way|Pembrokeshire Coast Path|Thames Path|South Downs Way|Ridgeway|Dales Way|Southern Upland Way|Great Glen Way|Camí de Cavalls|Superior Hiking Trail|Benton MacKaye Trail|Mountains-to-Sea Trail|Tahoe Rim Trail|Oregon Coast Trail|Camino Primitivo|Vía de la Plata|Kumano Kodō=the Kumano Kodō|Shikoku Pilgrimage|Camino Portugués|Portuguese Way|French Way=the French Way of St. James|Sentiero Italia=the Sentiero Italia|E1 European long distance path=the E1 European long-distance path|E4 European long distance path=the E4 European long-distance path"
    .split('|')
    .map((s) => {
      const [t, n] = s.split('=');
      return [t, n ?? withThe(t)];
    }),
);

// ---------- Kinds of measure ----------

interface Kind {
  set: string;
  topic: string;
  /** Wikidata classes, a SPARQL pattern, or named articles. */
  from: string | Record<string, string>;
  p: string;
  dim: keyof typeof DIMS;
  /** What a count counts. */
  unit?: string;
  range: [number, number];
  links: number;
  fame: number;
  most: number;
  /** Infobox keys that hold this measure. */
  key?: RegExp;
  /** The infobox key that settles the matter when an article has it. */
  strict?: RegExp;
  /** Takes the largest reading when several are given. */
  top?: boolean;
  /** Words a sentence must use for a figure in it to count. */
  says?: RegExp;
  /** How far the article may differ. */
  tol?: number;
  /** How far two Wikidata values may differ. */
  spread?: number;
  /** Qualifiers that still describe the whole. */
  whole?: RegExp;
  /** Qualifiers that rule a value out. */
  skip?: RegExp;
  /** Takes the newest value, no older than this many years. */
  fresh?: number;
  is?: RegExp;
  not?: RegExp;
  titled?: RegExp;
  /** Whether names take "the" when the article doesn't show it. */
  the?: boolean;
  /** A property that adds context, kept in `more`. */
  also?: [string, string];
  /** Most from one country. */
  each?: number;
}

const sub = (q: string) => `?c wdt:P279* wd:${q}. ?x wdt:P31 ?c.`;
const LAKES =
  'Q23397 Q211302 Q6341928 Q188025 Q9019918 Q2912558 Q3505788 Q204324 Q137690958 Q131681';
const RIVERS = 'Q4022 Q573344 Q4366834';
const MOONS = 'Q2537 Q1086783 Q85793519 Q1972 Q61702557 Q2152 Q2139 Q177268 Q184246';
const LENGTH = /length|distance|route|track|km\b/;
const HEIGHT = /height|elevation|roof|top|tip|antenna|spire|pinnacle|architectural|tallest|drop/;
const AREA = /area|size|surface/;

const KINDS: Kind[] = [
  {
    set: 'river-length',
    topic: 'Earth',
    from: RIVERS,
    p: 'P2043',
    dim: 'km',
    range: [150, 7100],
    links: 35,
    fame: 3.5,
    most: 90,
    key: LENGTH,
    tol: 0.08,
    spread: 0.12,
    the: true,
    not: /distributary|former|ancient|paleo/,
  },
  {
    set: 'river-flow',
    topic: 'Earth',
    from: RIVERS,
    p: 'P2225',
    dim: 'flow',
    range: [50, 250000],
    links: 40,
    fame: 4,
    most: 50,
    key: /discharge/,
    says: /discharge|flow/i,
    tol: 0.15,
    spread: 0.2,
    whole: /average|mean|mouth/,
    skip: /max|min/,
    the: true,
  },
  {
    set: 'mountain-height',
    topic: 'Earth',
    from: 'Q8502 Q169358 Q8072 Q1330974 Q1325302 Q1595289 Q1570358 Q212057',
    p: 'P2044',
    dim: 'm',
    range: [800, 8900],
    links: 40,
    fame: 6,
    most: 90,
    key: HEIGHT,
    tol: 0.03,
    spread: 0.03,
    not: /range|massif|submarine|seamount|mud|pass\b|hill in|plateau|ridge/,
  },
  {
    set: 'building-height',
    topic: 'Measure',
    from: 'Q11303 Q1440300 Q11166728 Q1440476 Q1798641 Q12518 Q797765 Q170980',
    p: 'P2048',
    dim: 'm',
    range: [100, 1000],
    links: 12,
    fame: 4,
    most: 80,
    key: HEIGHT,
    tol: 0.02,
    spread: 0.05,
    whole: /architectural|tip|pinnacle/,
    skip: /roof|floor|observ|occupied/,
    the: true,
    not: /mast|complex|district|twin|pair|two |group/,
    top: true,
    strict: /^(architectural|tip|antenna_spire|height)$/,
  },
  {
    set: 'monument-height',
    topic: 'Measure',
    from: 'Q1779653 Q179700 Q1051606 Q12516 Q175582 Q143912 Q2977 Q163687 Q120560 Q202570',
    p: 'P2048',
    dim: 'm',
    range: [40, 400],
    links: 18,
    fame: 6,
    most: 40,
    key: HEIGHT,
    tol: 0.05,
    spread: 0.06,
    whole: /total|max|tip|spire/,
    the: true,
    skip: /pedestal|plinth|base|partial/,
    strict: /^height(_m|_ft)?$/,
    not: /revolution|tomb|mausoleum|holocaust/,
  },
  {
    set: 'lake-area',
    topic: 'Earth',
    from: LAKES,
    p: 'P2046',
    dim: 'km2',
    range: [5, 400000],
    links: 28,
    fame: 3,
    most: 70,
    key: AREA,
    tol: 0.1,
    spread: 0.15,
    skip: /basin|catchment|watershed|max|min/,
    strict: /^area$/,
    not: /subglacial|ephemeral|intermittent/,
  },
  {
    set: 'lake-depth',
    topic: 'Earth',
    from: LAKES,
    p: 'P4511',
    dim: 'm',
    range: [50, 1700],
    links: 25,
    fame: 3,
    most: 50,
    key: /max.?depth|^depth/,
    says: /deep|depth/i,
    tol: 0.06,
    spread: 0.08,
    whole: /max/,
    skip: /average|mean/,
    strict: /^max.?depth$/,
  },
  {
    set: 'lake-volume',
    topic: 'Earth',
    from: LAKES,
    p: 'P2234',
    dim: 'km3',
    range: [1, 80000],
    links: 22,
    fame: 3,
    most: 50,
    key: /volume|capacity/,
    says: /volume|holds|contains|capacity/i,
    tol: 0.1,
    spread: 0.12,
    strict: /^volume$/,
    not: /subglacial|ephemeral|intermittent/,
  },
  {
    set: 'island-area',
    topic: 'Earth',
    from: 'Q23442 Q1161185 Q17308006',
    p: 'P2046',
    dim: 'km2',
    range: [10, 2300000],
    links: 50,
    fame: 12,
    most: 80,
    key: AREA,
    tol: 0.08,
    spread: 0.1,
    not: /archipelago|group|islands|country|sovereign|borough|neighborhood|district|atoll|base/,
    strict: /^area(_km2|_sqmi)?$/,
  },
  {
    set: 'sea-area',
    topic: 'Earth',
    from: 'Q9430 Q165 Q1973404 Q2578218 Q1322134',
    p: 'P2046',
    dim: 'km2',
    range: [5000, 2e8],
    links: 45,
    fame: 8,
    most: 30,
    key: AREA,
    tol: 0.12,
    spread: 0.15,
    the: true,
    titled: /Sea|Ocean|Gulf|Bay/,
  },
  {
    set: 'desert-area',
    topic: 'Earth',
    from: 'Q8514',
    p: 'P2046',
    dim: 'km2',
    range: [5000, 1.5e7],
    links: 20,
    fame: 4,
    most: 20,
    key: AREA,
    tol: 0.15,
    spread: 0.2,
    the: true,
    says: /area|covers|square|km/i,
    titled: /Desert|Sahara|Namib|Kalahari|Gobi/,
  },
  {
    set: 'bridge-length',
    topic: 'Travel',
    from: sub('Q12280'),
    p: 'P2043',
    dim: 'm',
    range: [200, 200000],
    links: 12,
    fame: 3,
    most: 60,
    key: /length/,
    tol: 0.06,
    spread: 0.08,
    whole: /total/,
    skip: /span|deck|approach/,
    the: true,
    titled: /Bridge|Viaduct|Causeway|Crossing/,
    strict: /^(length|total_length)$/,
  },
  {
    set: 'tunnel-length',
    topic: 'Travel',
    from: sub('Q44377'),
    p: 'P2043',
    dim: 'km',
    range: [2, 200],
    links: 6,
    fame: 2,
    most: 30,
    key: LENGTH,
    tol: 0.06,
    spread: 0.08,
    whole: /total/,
    the: true,
    titled: /Tunnel/,
    strict: /^(length|length_km|length_m|length_mi)$/,
  },
  {
    set: 'canal-length',
    topic: 'Travel',
    from: 'Q12284 Q949819 Q2936105',
    p: 'P2043',
    dim: 'km',
    range: [20, 2000],
    links: 10,
    fame: 2,
    most: 25,
    key: LENGTH,
    tol: 0.08,
    spread: 0.1,
    the: true,
    titled: /Canal/,
  },
  {
    set: 'trail-length',
    topic: 'Travel',
    from: TRAILS,
    p: 'P2043',
    dim: 'km',
    range: [100, 12000],
    links: 0,
    fame: 2,
    most: 30,
    key: LENGTH,
    tol: 0.1,
    spread: 0.1,
  },
  {
    set: 'rail-length',
    topic: 'Travel',
    from: 'Q728937 Q858485 Q3238851 Q1064041 Q420282 Q1497019',
    p: 'P2043',
    dim: 'km',
    range: [50, 10000],
    links: 10,
    fame: 3,
    most: 40,
    key: LENGTH,
    tol: 0.08,
    spread: 0.1,
    the: true,
    titled: /[Rr]ailway|[Rr]ailroad|[Ll]ine|Shinkansen/,
  },
  {
    set: 'road-length',
    topic: 'Travel',
    from: 'Q34442 Q46622 Q269949 Q1406331',
    p: 'P2043',
    dim: 'km',
    range: [150, 15000],
    links: 10,
    fame: 4,
    most: 40,
    key: LENGTH,
    tol: 0.08,
    spread: 0.1,
    the: true,
    titled: /Highway|Interstate|Route|Road|motorway|Parkway|Autobahn|Expressway/,
    each: 15,
  },
  {
    set: 'stadium-capacity',
    topic: 'Sport',
    from: 'Q483110 Q1154710 Q1049757 Q595452 Q682943 Q589481 Q15303456 Q641226 Q27951514 Q1076486',
    p: 'P1083',
    dim: 'n',
    unit: 'people',
    range: [15000, 160000],
    links: 20,
    fame: 10,
    most: 80,
    key: /capacity|seating/,
    says: /capacity|seat|hold|spectator/i,
    tol: 0.05,
    spread: 0.08,
    whole: /football|soccer|total|seat|sport|max/,
    skip: /concert|record/,
    each: 20,
    strict: /^(capacity|seating_capacity)$/,
    not: /amphitheat|ancient|roman|renovat|under construction/,
  },
  {
    set: 'track-length',
    topic: 'Sport',
    from: 'Q2338524 Q926439',
    p: 'P2043',
    dim: 'km',
    range: [2, 30],
    links: 12,
    fame: 6,
    most: 30,
    key: LENGTH,
    tol: 0.04,
    spread: 0.05,
    whole: /grand prix|oval|gp/,
    the: true,
    skip: /motorcycle|moto|club|national|short/,
    strict: /^length(_km|_mi)?$/,
  },
  {
    set: 'film-runtime',
    topic: 'Time',
    from: 'Q11424 Q202866 Q29168811',
    p: 'P2047',
    dim: 'min',
    range: [70, 260],
    links: 50,
    fame: 40,
    most: 90,
    key: /runtime|running/,
    tol: 0.03,
    spread: 0.04,
    whole: /theatrical/,
    skip: /extended|director|cut|dvd|television/,
    not: /horror|slasher|exploitation|documentary|war|erotic|crime|thriller|propaganda|concert|short|gangster|spy|heist|noir|disaster|adult|satir/,
    each: 60,
    is: /comedy|animated|family|fantasy|adventure|musical|science fiction|superhero|children|christmas|sports|romance|romantic/,
  },
  {
    set: 'series-episodes',
    topic: 'Time',
    from: 'Q5398426 Q117467246 Q581714',
    p: 'P1113',
    dim: 'n',
    unit: 'episodes',
    range: [20, 20000],
    links: 35,
    fame: 40,
    most: 50,
    key: /episodes/,
    says: /episodes/i,
    tol: 0.04,
    spread: 0.05,
    not: /soap|news|talk show|game show|reality|anime|telenovela|crime|thriller|horror|spy|police|war|political|erotic|anthology|dark|psychological|mystery|period|historical|teen/,
    strict: /^num_episodes$/,
    is: /comedy|sitcom|science fiction|fantasy|family|animated|children|medical|drama/,
  },
  {
    set: 'city-population',
    topic: 'People',
    from: 'Q1549591 Q51929311 Q200250 Q515 Q174844 Q108178728 Q208511 Q5119 Q1637706',
    p: 'P1082',
    dim: 'n',
    unit: 'people',
    range: [300000, 4e7],
    links: 120,
    fame: 40,
    most: 90,
    key: /population|pop/,
    says: /population|inhabitants|residents|people/i,
    tol: 0.08,
    spread: 0.06,
    fresh: 12,
    whole: /census|estimat|city|municip|official|projection|calculat/,
    skip: /metro|urban|agglomer|male|female/,
    each: 8,
    strict: /^population(_total)?$/,
  },
  {
    set: 'park-area',
    topic: 'Earth',
    from: sub('Q46169'),
    p: 'P2046',
    dim: 'km2',
    range: [50, 1e6],
    links: 18,
    fame: 3,
    most: 80,
    key: AREA,
    tol: 0.08,
    spread: 0.1,
    titled: /National Park/,
    not: /marine|underwater/,
    each: 25,
    skip: /buffer|marine|water/,
    strict: /^area(_km2|_ha|_acre)?$/,
  },
  {
    set: 'city-park-area',
    topic: 'Measure',
    from: 'Q22698 Q22746',
    p: 'P2046',
    dim: 'km2',
    range: [0.2, 50],
    links: 8,
    fame: 3,
    most: 25,
    key: AREA,
    tol: 0.08,
    spread: 0.1,
    titled: /Park|Garden|Garten|Bois|Common/,
  },
  {
    set: 'dam-height',
    topic: 'Measure',
    from: sub('Q12323'),
    p: 'P2048',
    dim: 'm',
    range: [50, 350],
    links: 6,
    fame: 2,
    most: 30,
    key: /height/,
    tol: 0.05,
    spread: 0.06,
    the: true,
    titled: /Dam/,
    strict: /^(dam_height|height)$/,
  },
  {
    set: 'waterfall-height',
    topic: 'Earth',
    from: sub('Q34038'),
    p: 'P2048',
    dim: 'm',
    range: [30, 1000],
    links: 10,
    fame: 2.5,
    most: 30,
    key: /height|drop/,
    tol: 0.06,
    spread: 0.08,
    whole: /total|max/,
    strict: /^(height|height_m|height_ft)$/,
  },
  {
    set: 'airport-passengers',
    topic: 'Travel',
    from: 'Q644371 Q1248784 Q94993988',
    p: 'P3872',
    dim: 'n',
    unit: 'passengers',
    range: [5e6, 1.5e8],
    links: 30,
    fame: 8,
    most: 60,
    key: /passeng|stat/,
    says: /passengers/i,
    tol: 0.06,
    spread: 0.05,
    fresh: 4,
    whole: /passenger|annual|year|total/,
    skip: /international|domestic|month/,
    titled: /Airport/,
    each: 15,
  },
  {
    set: 'metro-riders',
    topic: 'Travel',
    from: 'Q5503',
    p: 'P3872',
    dim: 'n',
    unit: 'trips',
    range: [5e7, 5e9],
    links: 20,
    fame: 6,
    most: 25,
    key: /ridership|annual|passeng/,
    says: /ridership|passengers|trips|journeys|rides/i,
    tol: 0.08,
    spread: 0.06,
    fresh: 10,
    whole: /passenger|annual|year|total/,
    skip: /daily|day|month/,
    the: true,
  },
  {
    set: 'visitors',
    topic: 'Travel',
    from: 'Q33506 Q207694 Q17431399 Q1970365 Q2416723 Q194195 Q43501 Q16560 Q23413',
    p: 'P1174',
    dim: 'n',
    unit: 'visitors',
    range: [300000, 3e7],
    links: 25,
    fame: 10,
    most: 45,
    key: /visit|attendance/,
    says: /visit|attend|guests/i,
    tol: 0.08,
    spread: 0.06,
    fresh: 11,
    whole: /annual|year|total/,
    the: true,
  },
  {
    set: 'ship-length',
    topic: 'Travel',
    from: 'Q39804 Q697196 Q2055880 Q17210 Q14928 Q575727',
    p: 'P2043',
    dim: 'm',
    range: [150, 500],
    links: 10,
    fame: 8,
    most: 25,
    key: /length/,
    tol: 0.03,
    spread: 0.03,
    whole: /overall|total/,
    skip: /between|waterline/,
    the: true,
    not: /class of|ship class|sunk|sank|wreck|disaster|hospital|navy|naval|battleship|troop/,
    each: 15,
    is: /cruise|ocean liner|container|passenger/,
  },
  {
    set: 'plane-wingspan',
    topic: 'Travel',
    from: 'Q15056993 Q15056995',
    p: 'P2050',
    dim: 'm',
    range: [20, 120],
    links: 30,
    fame: 15,
    most: 30,
    key: /span/,
    says: /wingspan|span/i,
    tol: 0.05,
    spread: 0.06,
    is: /airliner|passenger|transport|cargo|jet/,
    not: /fighter|bomber|attack|military|reconnaissance|tanker|trainer|helicopter/,
    each: 15,
    strict: /^span ?(m|ft)$/,
  },
  {
    set: 'moon-width',
    topic: 'Space',
    from: MOONS,
    p: 'P2120',
    dim: 'far',
    range: [100, 3000],
    links: 40,
    fame: 8,
    most: 20,
    key: /radius|diameter|dimensions/,
    says: /radius|diameter|across/i,
    tol: 0.03,
    spread: 0.04,
    whole: /mean|average|volumetric/,
    also: ['orbits', 'P397'],
  },
  {
    set: 'moon-orbit',
    topic: 'Space',
    from: MOONS,
    p: 'P2146',
    dim: 'days',
    range: [0.3, 600],
    links: 40,
    fame: 8,
    most: 20,
    key: /period/,
    says: /orbit|period/i,
    tol: 0.03,
    spread: 0.03,
    also: ['orbits', 'P397'],
  },
  {
    set: 'star-distance',
    topic: 'Space',
    from: 'Q1547772 Q523 Q13890 Q50053 Q5893 Q5898 Q1048379 Q6243 Q5871 Q1153690 Q2088753 Q878367',
    p: 'P2583',
    dim: 'ly',
    range: [4, 20000],
    links: 35,
    fame: 10,
    most: 35,
    key: /dist/,
    says: /light.years?|away|distance/i,
    tol: 0.12,
    spread: 0.15,
    not: /black hole|x-ray|hypergiant/,
  },
  {
    set: 'gestation',
    topic: 'Nature',
    from: ANIMALS,
    p: 'P3063',
    dim: 'days',
    range: [15, 700],
    links: 0,
    fame: 8,
    most: 70,
    says: /gestation|pregnan|born|birth|carried/i,
    tol: 0.1,
    spread: 0.15,
    whole: /average|mean|female/,
  },
  {
    set: 'incubation',
    topic: 'Nature',
    from: BIRDS,
    p: 'P7770',
    dim: 'days',
    range: [10, 90],
    links: 0,
    fame: 3,
    most: 40,
    says: /incubat|hatch/i,
    tol: 0.1,
    spread: 0.15,
    whole: /average|mean/,
  },
  {
    set: 'lifespan',
    topic: 'Nature',
    from: { ...ANIMALS, ...BIRDS },
    p: 'P4214',
    dim: 'years',
    range: [10, 400],
    links: 0,
    fame: 8,
    most: 50,
    says: /live|life|age|old|longevity|surviv/i,
    tol: 0.12,
    spread: 0.15,
    whole: /max|captiv|record/,
  },
];

/** Things gone, unbuilt, grim, or disputed. */
const UNFIT =
  /former|demolish|destroy|ruin|proposed|planned|under construction|unbuilt|never built|cancel|fictional|mytholog|legendary|abandoned|defunct|closed|disused|disputed|contested|occupied|prison|memorial|cemetery|massacre|disaster|martyr|death(?! Valley)|\bwar\b|military|casino|under-construction|Jeddah Tower|disambiguation|list of|wikimedia/i;
/** Genres of films and series left out. */
const GRIM =
  /horror|slasher|crime|thriller|\bwar\b|erotic|sex|porn|gangster|mafia|noir|exploitation|splatter|gore|zombie|rape|prison|holocaust|disaster|apocalyp|dystop|tragedy|satir|black comedy|dark comedy|stoner|spy|heist|western|political|biographical|historical|documentary|psychological|mystery|police|true crime|adult|drug|cannibal|vampire|monster|kaiju|martial|samurai|wuxia|propaganda|religio|surreal/i;
/** Countries left out while at war or in crisis. */
const AVOID =
  /Russia|Ukraine|Israel|Iran|Iraq|Syria|Afghanistan|Yemen|Sudan|Somalia|Myanmar|Libya|Mali|Haiti|Belarus|Venezuela|State of Palestine|Taiwan|Kosovo|North Korea|Sahrawi/;

/** The one value the readings agree on, in the kind's unit. */
function settle(
  k: Kind,
  list: Reading[] | undefined,
  now: number,
): { value: number; year?: number } | null {
  const dim = DIMS[k.dim];
  let l = (list ?? []).filter(
    (r) =>
      r.unit === dim.from &&
      r.value > 0 &&
      !k.skip?.test(r.of) &&
      !/buffer|basin|catchment/.test(r.of),
  );
  if (k.fresh) {
    if (k.p !== 'P1082') l = l.filter((r) => !ODD_YEARS.has(r.year ?? 0));
    const newest = Math.max(0, ...l.map((r) => r.year ?? 0));
    if (newest < now - k.fresh || newest > now) return null;
    l = l.filter((r) => r.year === newest);
  } else {
    // Prefer the usual reading, then the unqualified one.
    const best = k.whole ? l.filter((r) => k.whole!.test(r.of)) : [];
    const bare = l.filter((r) => !r.part);
    if (best.length) l = best;
    else if (bare.length) l = bare;
  }
  if (!l.length) return null;
  const vs = l.map((r) => r.value / dim.size).sort((a, b) => a - b);
  if (!k.top && vs[vs.length - 1] / vs[0] - 1 > (k.spread ?? 0.05)) return null;
  const value = k.top ? vs[vs.length - 1] : vs[vs.length >> 1];
  if (value < k.range[0] || value > k.range[1]) return null;
  // Animal figures are rough, so whole numbers say enough.
  const kept = k.topic === 'Nature' ? Math.round(value) : Number(value.toPrecision(5));
  return { value: kept, year: k.fresh ? l[0].year : undefined };
}

/** Figures in the sentences that speak of this measure. */
function nearby(text: string, says: RegExp): [number, string][] {
  return text
    .split(/(?<=[.!?])\s+|\n/)
    .filter((s) => s.length < 600 && says.test(s))
    .flatMap(read);
}

function confirmed(k: Kind, value: number, intro: string, src: string | undefined): boolean {
  const dim = DIMS[k.dim];
  const tol = k.tol ?? 0.05;
  if (k.strict) {
    if (!src) return false;
    const box = boxed(src, k.strict, k.dim === 'n').filter(([n, u]) => u in dim.also && n > 0);
    if (box.length) return box.some(([n, u]) => Math.abs((n * dim.also[u]) / value - 1) <= tol);
  }
  // A radius may be given as a diameter.
  const tries = k.p === 'P2120' ? [value, value * 2] : [value];
  const hit = (found: [number, string][]) => tries.some((v) => states(found, v, dim, tol));
  // An infobox field for a count needs no other proof.
  if (
    k.dim === 'n' &&
    src &&
    k.key &&
    boxed(src, k.key).some(([n]) => Math.abs(n / value - 1) <= tol)
  )
    return true;
  if (k.dim !== 'n' && !k.says && hit(read(intro))) return true;
  if (k.says && hit(nearby(intro, k.says))) return true;
  if (!src) return false;
  if (k.key && hit(boxed(src, k.key))) return true;
  return !!k.says && hit(nearby(src, k.says));
}

/** How players read a name inside a sentence. */
function spoken(k: Kind, title: string, intro: string): string {
  if (typeof k.from !== 'string') return k.from[title];
  if (RENAME[title]) return RENAME[title];
  const name = tidyName(title);
  if (k.set === 'film-runtime' || k.set === 'series-episodes') return name;
  if (k.set === 'plane-wingspan') return withThe(name.replace(/ (family|series)$/, ''));
  if (k.set === 'ship-length') return withThe(name);
  if (k.set === 'river-length' || k.set === 'river-flow') return withThe(name);
  if (k.set === 'road-length' && /\b(Interstate|Route|Highway) [A-Z]?\d/.test(name)) return name;
  if (k.set === 'dam-height' || k.set === 'rail-length' || k.set === 'canal-length')
    return withThe(name);
  if (k.set === 'lake-area' || k.set === 'lake-depth' || k.set === 'lake-volume')
    return /Reservoir$/.test(name) ? withThe(name) : name;
  if (k.set === 'waterfall-height') return name;
  if (k.set === 'track-length' && /Circuit|Speedway|Ring|ring$|Aut[oó]drom/.test(name))
    return withThe(name);
  if (k.set === 'stadium-capacity' && /^(Estadio|Estádio|Stadio|Estadi|Stade) /.test(name))
    return withThe(name);
  if (k.set === 'building-height' && /^\d|^(One|Two|Three) /.test(name)) return name;
  if (k.set === 'city-population') return name === 'The Hague' ? 'The Hague' : name;
  if (k.set === 'moon-width' || k.set === 'moon-orbit' || k.set === 'star-distance') return name;
  if (k.set === 'park-area' || k.set === 'airport-passengers')
    return / of |^National Park/.test(name) ? withThe(name) : name;
  return takesThe(name, intro, !!k.the) ? withThe(name) : name;
}

const odd = (s: string) => /[\p{C}\p{Zl}\p{Zp}<>{}[\]|_@#]|:\/\/|www\.|\.(com|org|net)\b/iu.test(s);

async function discover(k: Kind): Promise<Candidate[]> {
  if (typeof k.from !== 'string') {
    const titles = Object.keys(k.from);
    const rows = (
      await pool(chunks(titles, 150), 2, (c) =>
        sparql(
          `SELECT ?x ?t WHERE { VALUES ?t { ${c.map((t) => `${JSON.stringify(t)}@en`).join(' ')} } ?a schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?x. ?x wdt:${k.p} []. }`,
        ),
      )
    ).flat();
    return [...new Map(rows.map((r) => [r.x, { id: r.x, title: r.t, links: 0 }])).values()];
  }
  const where = k.from.startsWith('?') ? k.from : ofClass(k.from);
  return broad(`${where} ?x wdt:${k.p} [].`, k.links, Math.max(400, k.most * 6));
}

async function gatherKind(k: Kind, day: string): Promise<Fact[]> {
  const now = Number(day.slice(0, 4));
  const named = typeof k.from !== 'string';
  const animal = k.topic === 'Nature';
  const work = k.set === 'film-runtime' || k.set === 'series-episodes';
  const built = !animal && k.topic !== 'Space' && !work;
  const found = (await discover(k)).filter(
    (c) =>
      (!k.titled || k.titled.test(c.title)) &&
      !/^(List|History|Geography) of/.test(c.title) &&
      !odd(c.title) &&
      tidyName(c.title).length <= 40 &&
      !LEFT_OUT.test(tidyName(c.title)) &&
      (RENAME[c.title] || named || work || !/[,/]|\d{4}/.test(tidyName(c.title))),
  );
  const about = await described(found.map((c) => c.id));
  let list = found.filter((c) => {
    const d = about.get(c.id) ?? '';
    if (excluded(c.title, d) || contested(c.title, d)) return false;
    if (built && (UNFIT.test(d) || UNFIT.test(c.title))) return false;
    return (!k.is || k.is.test(d)) && !k.not?.test(d);
  });
  const seen = await views(list.map((c) => c.title));
  list = list
    .filter((c) => (seen.get(c.title) ?? 0) >= k.fame)
    .sort((x, y) => seen.get(y.title)! - seen.get(x.title)!);
  const got = await readings(
    list.map((c) => c.id),
    k.p,
  );
  const settled = new Map<string, { value: number; year?: number }>();
  for (const c of list) {
    const s = settle(k, got.get(c.id), now);
    if (s) settled.set(c.id, s);
  }
  list = list.filter((c) => settled.has(c.id)).slice(0, Math.ceil(k.most * (work ? 6 : 2.5)));
  const q = list.map((c) => c.id);
  const where =
    animal || k.topic === 'Space'
      ? new Map<string, string[]>()
      : await linked(q, work || k.set === 'plane-wingspan' ? 'P495' : 'P17');
  const gone = new Set(
    built
      ? (await batched(q, (v) => `SELECT DISTINCT ?x WHERE { ${v} ?x wdt:P576|wdt:P582 []. }`)).map(
          (r) => r.x,
        )
      : [],
  );
  // Episode counts of running series go stale.
  const genres = work ? await linked(q, 'P136') : new Map<string, string[]>();
  const also = k.also ? await linked(q, k.also[1]) : new Map<string, string[]>();
  list = list.filter((c) => {
    const cs = where.get(c.id) ?? [];
    if (gone.has(c.id)) return false;
    if (cs.some((n) => contested(n) || excluded(n))) return false;
    if (work && GRIM.test((genres.get(c.id) ?? []).join(', '))) return false;
    return work || !cs.some((n) => AVOID.test(n));
  });
  const intro = await intros(list.map((c) => c.title));
  const ok = new Set(
    list
      .filter((c) => confirmed(k, settled.get(c.id)!.value, intro.get(c.title) ?? '', undefined))
      .map((c) => c.id),
  );
  const rest = list.filter((c) => !ok.has(c.id));
  for (const part of chunks(rest, 60)) {
    if (ok.size >= k.most * 1.4) break;
    const src = await sources(part.map((c) => c.title));
    for (const c of part) {
      const s = src.get(c.title);
      const lead = k.strict ? (intro.get(c.title) ?? '') : '';
      if (s && confirmed(k, settled.get(c.id)!.value, lead, plain(s))) ok.add(c.id);
    }
  }
  const out: Fact[] = [];
  const per = new Map<string, number>();
  const names = new Set<string>();
  for (const c of list) {
    if (out.length >= k.most) break;
    if (!ok.has(c.id)) continue;
    const text = intro.get(c.title) ?? '';
    if (built && /\b(was an?|is a former|was a former)\b/.test(text.slice(0, 250))) continue;
    if (
      work &&
      /\b(murder|kill|rape|sex|drug|nazi|terror|massacre|genocide|suicide|prostitut|gangster|serial)/i.test(
        text.slice(0, 1500),
      )
    )
      continue;
    if (contested(text.slice(0, 300)) && built) continue;
    // Episode counts of running series go stale.
    if (
      k.set === 'series-episodes' &&
      !/\b(was an?|(aired|ran|broadcast|shown|telecast) (on [^.]{0,60} )?(from|between|for))\b/.test(
        text.slice(0, 700),
      )
    )
      continue;
    const cs = where.get(c.id) ?? [];
    const home = cs[0] ?? '';
    const each = k.each ?? Math.max(6, Math.ceil(k.most / 4));
    if (home && (per.get(home) ?? 0) >= each) continue;
    const say = spoken(k, c.title, text);
    if (!say || names.has(slug(say))) continue;
    const more: Record<string, string | number> = { say };
    const land = cs.length === 1 ? country(cs[0]) : '';
    if (
      built &&
      /^[A-Z]/.test(land.replace(/^the /, '')) &&
      !/realm|Kingdom of|Republic of/.test(land)
    )
      more.country = /Islands$/.test(land) ? withThe(land) : land;
    if (k.also) {
      const v = also.get(c.id);
      if (v?.length !== 1 || !/^(Mars|Jupiter|Saturn|Uranus|Neptune|Pluto)$/.test(v[0])) continue;
      more[k.also[0]] = v[0];
    }
    const { value, year } = settled.get(c.id)!;
    const f = fact({
      id: `measure:${c.id}:${k.set}`,
      kind: 'measure',
      subject: animal ? say : tidyName(c.title),
      set: k.set,
      topic: k.topic,
      value,
      unit: k.unit ?? DIMS[k.dim].unit,
      year,
      more,
      fame: Math.round(seen.get(c.title)!),
      source: 'wikidata',
      by: `Wikidata ${year ?? now}`,
      url: wikidataUrl(c.id),
      confirm: wikipediaUrl(c.title),
      checked: day,
      level: 2,
    });
    if (!usableMeasure(f)) continue;
    names.add(slug(say));
    per.set(home, (per.get(home) ?? 0) + 1);
    out.push(f);
  }
  console.log(
    `${k.set}: ${out.length} kept, ${ok.size} confirmed of ${list.length}, ${settled.size} settled, ${found.length} found`,
  );
  return grade(out);
}

// ---------- NASA ----------

const NASA = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/';
const cells = (row: string) =>
  [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
    m[1]
      .replace(/<[^>]*>|&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
const num = (s: string | undefined) => {
  const m = /^(-?[\d,]*\.?\d+)\.?$/.exec(s ?? '');
  return m ? Number(m[1].replace(/,/g, '')) : NaN;
};
const updated = (html: string, day: string) =>
  Number(/Last Updated:[^<]*?(\d{4})/i.exec(html)?.[1] ?? day.slice(0, 4));

/** Row of the fact sheet, set, unit, and scale. */
const PLANET_ROWS: [RegExp, string, string, number][] = [
  [/^Diameter/, 'planet-width', 'km', 1],
  [/^Length of Day/, 'planet-day', 'hours', 1],
  [/^Distance from Sun/, 'planet-distance', 'km', 1e6],
  [/^Orbital Period/, 'planet-year', 'days', 1],
  [/^Orbital Velocity/, 'planet-speed', 'km/s', 1],
  [/^Escape Velocity/, 'planet-escape', 'km/s', 1],
  [/^Number of Moons/, 'planet-moons', 'moons', 1],
];

async function planets(day: string): Promise<Fact[]> {
  const html = readFileSync(await download(NASA, 'nasa-planets.html'), 'utf8');
  const rows = html
    .split(/<tr/i)
    .map(cells)
    .filter((r) => r.length > 5);
  const bodies = rows[0].slice(1).map((b) => b[0] + b.slice(1).toLowerCase());
  const year = updated(html, day);
  const table = new Map<string, number[]>();
  for (const [re, set, , k] of PLANET_ROWS) {
    const r = rows.find((r) => re.test(r[0]));
    if (!r) throw new Error(`NASA fact sheet lacks ${set}`);
    table.set(
      set,
      r.slice(1).map((c) => num(c) * k),
    );
  }
  const earth = bodies.indexOf('Earth');
  const out: Fact[] = [];
  for (const [, set, unit] of PLANET_ROWS)
    bodies.forEach((b, i) => {
      const value = table.get(set)![i];
      if (!(value > 0)) return;
      const f = fact({
        id: `nasa:${slug(b)}:${set}`,
        kind: 'measure',
        subject: b,
        set,
        topic: 'Space',
        value,
        unit,
        more: { say: b === 'Moon' ? 'the Moon' : b, earthWidth: table.get('planet-width')![earth] },
        source: 'nasa',
        by: `NASA planetary fact sheets ${year}`,
        url: NASA,
        checked: day,
        level: b === 'Pluto' || b === 'Uranus' || b === 'Neptune' ? 2 : 1,
      });
      if (usableMeasure(f)) out.push(f);
    });
  const url = `${NASA}sunfact.html`;
  const sun = readFileSync(await download(url, 'nasa-sun.html'), 'utf8');
  const srows = sun.split(/<tr/i).map(cells);
  const SUN: [RegExp, string, string, number][] = [
    [/^Volumetric mean radius/, 'sun-radius', 'km', 1],
    [/^Volume/, 'sun-volume', 'Earth volumes', 3],
    [/^Mass/, 'sun-mass', 'Earth masses', 3],
    [/^Escape velocity/, 'sun-escape', 'km/s', 1],
  ];
  for (const [re, set, unit, col] of SUN) {
    const r = srows.find((r) => re.test(r[0] ?? ''));
    const value = num(r?.[col]);
    if (!r || !(value > 0)) continue;
    const f = fact({
      id: `nasa:sun:${set}`,
      kind: 'measure',
      subject: 'Sun',
      set,
      topic: 'Space',
      value,
      unit,
      more: { say: 'the Sun' },
      source: 'nasa',
      by: `NASA planetary fact sheets ${updated(sun, day)}`,
      url,
      checked: day,
      level: 2,
    });
    if (usableMeasure(f)) out.push(f);
  }
  return out;
}

// ---------- US Census ----------

const CENSUS = 'https://www2.census.gov';

/** The newest yearly file the Census Bureau has published. */
async function newest(day: string, url: (y: number) => string): Promise<[number, string, string]> {
  const now = Number(day.slice(0, 4));
  for (let y = now; y > now - 4; y--) {
    const u = url(y);
    try {
      return [y, u, await download(u, u.split('/').pop()!)];
    } catch {}
  }
  throw new Error('No recent Census file');
}

function table(text: string, sep: string): Record<string, string>[] {
  const [head, ...rows] = text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(sep).map((c) => c.trim()));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

async function census(day: string): Promise<Fact[]> {
  const [y, popUrl, popFile] = await newest(
    day,
    (y) =>
      `${CENSUS}/programs-surveys/popest/datasets/2020-${y}/state/totals/NST-EST${y}-ALLDATA.csv`,
  );
  const [g, gazUrl, gazFile] = await newest(
    day,
    (y) => `${CENSUS}/geo/docs/maps-data/data/gazetteer/${y}_Gazetteer/${y}_Gaz_state_national.zip`,
  );
  const land = new Map(table(unzip(readFileSync(gazFile)), '|').map((r) => [r.GEOID, r]));
  const rows = table(readFileSync(popFile, 'latin1'), ',').filter(
    (r) => r.SUMLEV === '040' && r.STATE !== '11' && r.STATE !== '72',
  );
  const sets: [string, string, string, (r: Record<string, string>) => number, boolean][] = [
    ['state-population', 'People', 'people', (r) => Number(r[`POPESTIMATE${y}`]), false],
    ['state-births', 'People', 'births', (r) => Number(r[`BIRTHS${y}`]), false],
    ['state-area', 'Earth', 'km²', (r) => Math.round(Number(land.get(r.STATE)?.ALAND) / 1e6), true],
  ];
  const out: Fact[] = [];
  for (const [set, topic, unit, of, gaz] of sets) {
    const year = gaz ? g : y;
    const list = rows.flatMap((r) => {
      const value = of(r);
      const f = fact({
        id: `census:${slug(r.NAME)}:${set}`,
        kind: 'measure',
        subject: r.NAME,
        set,
        topic,
        value,
        unit,
        year,
        more: {
          say:
            r.NAME === 'Washington'
              ? 'Washington state'
              : r.NAME === 'Georgia'
                ? 'the state of Georgia'
                : r.NAME,
          pop: Number(r[`POPESTIMATE${y}`]),
        },
        fame: Number(r[`POPESTIMATE${y}`]) / 1e6,
        source: 'census',
        by: `US Census Bureau ${year}`,
        url: gaz ? gazUrl.replace(/[^/]*$/, '') : popUrl.replace(/[^/]*$/, ''),
        checked: day,
        level: 2,
      });
      return value > 0 && usableMeasure(f) ? [f] : [];
    });
    out.push(...grade(list).map(({ fame, ...f }) => f));
  }
  return out;
}

/** Measured things from Wikidata, NASA, and the US Census. */
export async function gatherMeasures(day: string, only?: string[]): Promise<Fact[]> {
  const kinds = KINDS.filter((k) => !only || only.includes(k.set));
  const fixed = only ? [] : [...(await planets(day)), ...(await census(day))];
  const all = await pool(kinds, 3, async (k) => {
    try {
      return await gatherKind(k, day);
    } catch (e) {
      console.log(`${k.set}: failed, ${(e as Error).message}`);
      return [];
    }
  });
  // One thing may turn up under two kinds that measure the same.
  const seen = new Set<string>();
  return [...fixed, ...all.flat()].filter((f) => {
    const key = `${f.url} ${f.unit} ${f.value}`;
    return !seen.has(key) && !!seen.add(key);
  });
}
