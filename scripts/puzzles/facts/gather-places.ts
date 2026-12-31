// Gathers cities from GeoNames and landmarks from Wikidata, and confirms each
// location against the coordinates of its English Wikipedia article.
import { readFileSync } from 'node:fs';
import { distanceKm, type LatLon, withCommas } from '../../../packages/kit/src/play/geo';
import { download, naturalEarth, unzip } from '../sources';
import { pool, sparql, views } from '../trivia/wiki';
import { type Fact, fact, grade, slug, wikidataUrl, wikipediaUrl } from './bank';
import { contested, excluded } from './exclude';
import { at, BOUNDS, round, whereFor, within } from './places';
import { articles, bare, broad, chunks, described, ofClass, when } from './wikidata';

// ---------- Countries ----------

/** Countries on each map, by ISO code. Those left out are disputed, at war, or off every map. */
const HOMES: Record<string, string> = {
  usa: 'US',
  latin:
    'MX GT BZ HN SV NI CR PA CU JM DO PR BS BB TT AW CW LC MS MQ TC KY AG AI DM GD GP KN VC VG VI SX MF BL BQ',
  south: 'AR BO BR CL CO EC GY PY PE SR UY VE GF',
  europe:
    'AL AD AT BE BA BG HR CZ DK EE FI FR DE GR HU IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO SM RS SK SI ES SE CH GB IM JE GG AX VA',
  africa:
    'DZ AO BJ BW BI CM CV TD KM CD CG CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW MR MA MZ NA NG RW ST SN SL ZA TZ TG TN UG ZM ZW',
  mideast: 'TR CY GE AM AZ IR IQ JO KW SA BH QA AE OM LB TM',
  india: 'IN PK NP BT BD LK UZ KZ KG TJ',
  eastasia: 'CN JP KR MN',
  seasia: 'TH LA KH VN MY SG ID PH BN TL',
  oceania: 'AU NZ PG SB VU NC FJ TV',
};
const HOME = new Map<string, string>();
for (const [r, list] of Object.entries(HOMES)) for (const c of list.split(' ')) HOME.set(c, r);

/** Overseas territories Wikidata often files under another country: [owner, territory, west, south, east, north]. */
const OVERSEAS: [string, string, number, number, number, number][] = [
  ['FR', 'GF', -55, 2, -51, 6],
  ['FR', 'MQ', -61.3, 14.3, -60.8, 14.9],
  ['FR', 'GP', -61.9, 15.8, -61, 16.6],
  ['FR', 'BL', -62.95, 17.85, -62.78, 17.97],
  ['FR', 'MF', -63.16, 18.05, -62.97, 18.14],
  ['FR', 'NC', 163, -23, 169, -19],
  ['NL', 'CW', -69.2, 12, -68.7, 12.4],
  ['NL', 'AW', -70.1, 12.4, -69.8, 12.7],
  ['NL', 'BQ', -68.5, 12, -68.1, 12.4],
  ['NL', 'BQ', -63.3, 17.4, -62.9, 17.7],
  ['NL', 'SX', -63.16, 18, -63, 18.05],
  ['US', 'PR', -68, 17.8, -65.2, 18.6],
  ['US', 'VI', -65.1, 17.6, -64.55, 18.42],
  ['GB', 'VG', -64.9, 18.3, -64.25, 18.8],
  ['GB', 'KY', -81.5, 19.2, -79.7, 19.8],
  ['GB', 'TC', -72.6, 21.1, -71, 22],
  ['GB', 'AI', -63.5, 18.1, -62.9, 18.7],
  ['GB', 'MS', -62.3, 16.6, -62.1, 16.9],
  ['GB', 'IM', -4.9, 54, -4.3, 54.5],
  ['GB', 'JE', -2.3, 49.1, -2, 49.3],
  ['GB', 'GG', -2.7, 49.4, -2.1, 49.8],
  ['FI', 'AX', 19.3, 59.7, 21.4, 60.7],
];
const inside = ({ lat, lon }: LatLon, w: number, s: number, e: number, n: number) =>
  lon >= w && lon <= e && lat >= s && lat <= n;
const territory = (code: string, p: LatLon) =>
  OVERSEAS.find(([o, , ...box]) => o === code && inside(p, ...box))?.[1] ?? code;

const NAMES: Record<string, string> = {
  CD: 'DR Congo',
  CW: 'Curaçao',
  CV: 'Cape Verde',
  ST: 'São Tomé and Príncipe',
  VI: 'US Virgin Islands',
  BL: 'Saint Barthélemy',
  AX: 'Åland Islands',
  VA: 'Vatican City',
  BQ: 'Caribbean Netherlands',
  NL: 'Netherlands',
  BS: 'The Bahamas',
  GM: 'The Gambia',
  TL: 'Timor-Leste',
};
const THE = new Set([
  'NL',
  'US',
  'GB',
  'AE',
  'PH',
  'DO',
  'CG',
  'KM',
  'TC',
  'KY',
  'VG',
  'VI',
  'IM',
  'AX',
  'SB',
  'BQ',
]);
const the = (code: string, name: string) =>
  name.startsWith('The ') ? `t${name.slice(1)}` : THE.has(code) ? `the ${name}` : name;

/** Provinces left out: disputed or in conflict. */
const AVOID = new Set(
  (
    'IN.12 IN.41 IN.30 IN.17 PK.06 PK.07 CN.13 CN.14 GE.02 MD.58 MD.62 CY.01 CY.02 ' +
    'AZ.69 AZ.55 AZ.56 AZ.28 AZ.43 AZ.18 AZ.14 AZ.64 AZ.03 AZ.61 AZ.65 AZ.26 ' +
    'CD.11 CD.12 CD.17 MZ.01 NG.27 ET.53 ET.46 CM.12 CM.09 CM.07 MA.11 MA.12 ES.51 ES.52 IQ.15 IQ.01 IQ.13'
  ).split(' '),
);
/** The same, for places known only by their coordinates. */
const AVOID_BOXES: [string, number, number, number, number][] = [
  ['MA', -18, 20, 0, 27.7],
  ['GE', 42.4, 42.1, 44.5, 42.6],
  ['AZ', 45.9, 38.8, 47.4, 40.5],
  ['CY', 32.6, 35.17, 35, 36],
  ['CY', 33.6, 35.05, 35, 36],
  ['CD', 26.5, -5, 32, 4.5],
  ['IN', 73.5, 32.6, 76.2, 38],
  ['IN', 76.2, 33, 81, 38],
  ['PK', 73.2, 32.8, 78, 38],
  ['ES', -6, 35, -2, 36],
  ['CU', -75.3, 19.85, -75, 20.05],
  ['CN', 95, 27, 99, 33],
  ['IQ', 41, 35.5, 43.5, 37],
  ['AR', -60, -60, -20, -50],
];

/** Countries whose provinces players are likely to know. */
const BY_PROVINCE = new Set(['US', 'AU', 'IN', 'CN', 'BR', 'GB']);
/** Provinces too small to name for a landmark. */
const TINY = new Set(['IN.07', 'IN.05', 'IN.22', 'IN.52', 'IN.01', 'IN.14', 'AU.01', 'BR.07']);
const PROVINCES: Record<string, string> = {
  'Australian Capital Territory': 'the Australian Capital Territory',
  'Northern Territory': 'the Northern Territory',
  'Federal District': 'the Federal District',
  'Andaman and Nicobar': 'the Andaman and Nicobar Islands',
};

/** How many places each map gets. */
const QUOTA: Record<string, number> = {
  usa: 240,
  latin: 180,
  south: 210,
  europe: 260,
  africa: 210,
  mideast: 170,
  india: 200,
  eastasia: 200,
  seasia: 180,
  oceania: 140,
};
/** The share of a map's places one country may take. */
const SHARE: Record<string, number> = {
  US: 1,
  AU: 0.6,
  NZ: 0.25,
  MX: 0.5,
  BR: 0.35,
  IN: 0.6,
  CN: 0.45,
  JP: 0.35,
  KR: 0.2,
  TR: 0.3,
  IR: 0.2,
  ID: 0.3,
  AR: 0.2,
  PK: 0.12,
  BD: 0.07,
  IQ: 0.1,
};
/** The share of a map's places that are landmarks. */
const LANDMARKS = 0.4;
/** Fewest kilometers between two places. */
export const APART = 15;
/** Fewest kilometers between a new city and any other place, to keep suburbs out. */
const SPRAWL = 30;

interface Country {
  code: string;
  name: string;
  capital: string;
  geo: string;
}

interface Town extends LatLon {
  geo: string;
  name: string;
  code: string;
  kind: string;
  adm: string;
  people: number;
}

const GEONAMES = 'https://download.geonames.org/export/dump/';
const rows = (text: string) =>
  text
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t'));

async function geonames() {
  const get = (f: string) => download(GEONAMES + f, f);
  const [zip, adm, info] = await Promise.all([
    get('cities15000.zip'),
    get('admin1CodesASCII.txt'),
    get('countryInfo.txt'),
  ]);
  const countries = new Map<string, Country>();
  for (const r of rows(readFileSync(info, 'utf8')))
    countries.set(r[0], {
      code: r[0],
      name: NAMES[r[0]] ?? r[4].trim(),
      capital: r[5].trim(),
      geo: r[16],
    });
  const provinces = new Map(rows(readFileSync(adm, 'utf8')).map((r) => [r[0], r[1]]));
  const towns: Town[] = rows(unzip(readFileSync(zip))).map((r) => ({
    geo: r[0],
    name: r[1],
    lat: Number(r[4]),
    lon: Number(r[5]),
    kind: r[7],
    code: r[8],
    adm: `${r[8]}.${r[10]}`,
    people: Number(r[14]),
  }));
  return { countries, provinces, towns };
}

/** The map a place in this country belongs on. */
export function regionOf(code: string, p: LatLon): string | undefined {
  const r = code === 'ID' && p.lon > 130 ? 'oceania' : HOME.get(code);
  return r && within(r, p) ? r : undefined;
}

const avoided = (code: string, p: LatLon) =>
  AVOID_BOXES.some(([c, ...box]) => c === code && inside(p, ...box));

// ---------- Wording ----------

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const an = (s: string) => `${/^[aeiou]/i.test(s) && !/^(uni|eu|one)/i.test(s) ? 'An' : 'A'} ${s}`;

/** A figure rounded to two digits. */
export function roughly(n: number): number {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / step) * step;
}

export function people(n: number): string {
  const r = roughly(n);
  return r >= 1e6 ? `${r / 1e6} million` : withCommas(r);
}

const size = (n: number, unit: string) =>
  `${withCommas(n >= 10 ? roughly(n) : Math.round(n * 10) / 10)} ${unit}`;

/** Countries people divide along one axis: [axis, below, above]. Between the two is central. */
const AXES: Record<string, ['lat' | 'lon', number, number]> = {
  AR: ['lat', -39.5, -30],
  CL: ['lat', -39.5, -31],
  DE: ['lat', 49.6, 52],
  EG: ['lat', 27.5, 29.5],
  ES: ['lat', 39, 41.8],
  FR: ['lat', 45, 48],
  IQ: ['lat', 32.3, 35],
  NG: ['lat', 7.5, 10],
  TR: ['lon', 31, 38],
  VN: ['lat', 11.5, 19.5],
};

/** "northern", "central", or "southern" along a country's axis. */
export function along(code: string, p: LatLon): string | undefined {
  const axis = AXES[code];
  if (!axis) return undefined;
  const [k, low, high] = axis;
  const [a, b] = k === 'lat' ? ['southern', 'northern'] : ['western', 'eastern'];
  return p[k] < low ? a : p[k] > high ? b : 'central';
}

/** Plainer ways to place something in a few countries. */
function local(code: string, { lat, lon }: LatLon): string | undefined {
  if (code === 'IT')
    return lon < 10 && lat < 41.5
      ? 'on Sardinia, Italy'
      : lat < 38.4 && lon < 15.65
        ? 'on Sicily, Italy'
        : `in ${lat > 43.8 ? 'northern' : lat > 41.4 ? 'central' : 'southern'} Italy`;
  if (code === 'ES' && lon > 1 && lat < 40.3) return 'in the Balearic Islands, Spain';
  if (code === 'FR' && lon > 8.4 && lat < 43.1) return 'on Corsica, France';
  if (code === 'NZ')
    return lat > -40.4 || (lon > 174.5 && lat > -41.7)
      ? "on New Zealand's North Island"
      : "on New Zealand's South Island";
  if (code === 'JP')
    return lat < 27.2 && lon < 129
      ? 'in Okinawa, Japan'
      : (lat > 41.5 || (lat > 41.3 && lon < 140.6)) && lon > 139.3
        ? 'on Hokkaido, Japan'
        : lon > 129.5 && lon < 132 && lat < 33.97 && lat > 30.9 && !(lon > 130.85 && lat > 33.95)
          ? 'on Kyushu, Japan'
          : lon > 132 &&
              lon < 134.85 &&
              lat > 32.7 &&
              lat < (lon < 132.9 ? 33.95 : lon < 133.6 ? 34.05 : 34.4)
            ? 'on Shikoku, Japan'
            : 'in Japan';
  if (code === 'MY') return lon > 109 ? 'in Malaysian Borneo' : 'in Peninsular Malaysia';
  if (code === 'ID') {
    if (lon > 130.9) return 'in Indonesian New Guinea';
    if (lon > 114.43 && lon < 115.72 && lat < -8.05 && lat > -8.9) return 'on Bali, Indonesia';
    if (lon > 105.1 && lon < 114.6 && lat < -5.9 && lat > -8.9 && !(lon > 112.6 && lat > -7.25))
      return 'on Java, Indonesia';
    if (lon > 108.9 && lon < 119 && lat > -4.2 && lat < 4.3 && !(lon > 118.7 && lat < 1))
      return 'on Borneo, Indonesia';
    if (lon > 118.8 && lon < 125.2 && lat > -5.7 && lat < 1.8) return 'on Sulawesi, Indonesia';
    if (
      lon < 106 &&
      lat > -5.95 &&
      lat < 5.6 &&
      lon < 103.6 - lat * 0.85 &&
      lon > 99.3 - lat * 0.85
    )
      return 'on Sumatra, Indonesia';
    return 'in Indonesia';
  }
  if (code === 'MX' && lon < -114.7 + (32.7 - lat) * 0.56 && lat > 22.8)
    return 'on the Baja California peninsula, Mexico';
  if (code === 'MX' && lon > -91.5 && lat > 18.5) return 'on the Yucatán Peninsula, Mexico';
  if (code === 'TH')
    return `in ${lat < 11.5 ? 'southern' : lat > 17 && lon < 101.2 ? 'northern' : lon > 101.5 && lat > 14.2 ? 'northeastern' : lon > 101.3 && lat < 14 ? 'eastern' : 'central'} Thailand`;
  if (code === 'MX')
    return lat > 25
      ? 'in northern Mexico'
      : lat > 18.5 && lon > -106 && lon < -96.5
        ? 'in central Mexico'
        : lon > -96 && lat < 21
          ? 'in southern Mexico'
          : 'in Mexico';
}

interface Atlas {
  countries: Map<string, Country>;
  provinces: Map<string, string>;
}

/** "in northern Italy", "in Ohio", or "in Kerala, India". */
function place(a: Atlas, code: string, p: LatLon, adm?: string): string {
  const c = a.countries.get(code)!;
  const prov = adm && BY_PROVINCE.has(code) ? a.provinces.get(adm) : undefined;
  if (prov) {
    const said = PROVINCES[prov] ?? prov;
    if (code === 'US' || code === 'GB' || said.endsWith(' Australia')) return `in ${said}`;
    if (code === 'CN' && ['Beijing', 'Shanghai', 'Tianjin', 'Chongqing'].includes(prov))
      return 'in China';
    if (code === 'CN' && !['Inner Mongolia', 'Guangxi', 'Ningxia'].includes(prov))
      return `in ${prov} province, China`;
    if (code === 'BR' && prov !== 'Federal District') return `in ${said} state, Brazil`;
    return `in ${said}, ${c.name}`;
  }
  const said = local(code, p);
  if (said) return said;
  const name = the(code, c.name);
  const part = along(code, p);
  return part ? `in ${part} ${name}` : `in ${name}`;
}

/** Countries with more than one capital, or where it is unclear. */
const CAPITALS_UNCLEAR = new Set([
  'BO',
  'ZA',
  'LK',
  'CI',
  'BJ',
  'SZ',
  'GQ',
  'ID',
  'MY',
  'TZ',
  'BI',
  'NL',
  'CL',
]);

function cityFact(a: Atlas, t: Town, name: string, counted: boolean): string {
  const c = a.countries.get(t.code)!;
  const many = `about ${people(t.people)} people`;
  const home = counted ? `, home to ${many}` : '';
  const prov = a.provinces.get(t.adm);
  if (t.kind === 'PPLC' && !CAPITALS_UNCLEAR.has(t.code) && slug(c.capital) === slug(t.name))
    return `The capital of ${the(t.code, c.name)}${home}.`;
  const what = t.people >= 50_000 || / City$/.test(name) ? 'city' : 'town';
  if (
    t.kind === 'PPLA' &&
    prov &&
    ['US', 'AU', 'IN', 'BR'].includes(t.code) &&
    !TINY.has(t.adm) &&
    prov !== 'Northern Territory'
  )
    return `The capital of ${t.code === 'US' ? prov : `${prov}, ${c.name}`}${home}.`;
  const same = prov && t.code !== 'US' && t.code !== 'GB' && slug(prov) === slug(name);
  const where = place(a, t.code, t, same ? undefined : t.adm);
  if (counted) return `A ${what} of ${many} ${where}.`;
  return `A ${t.people >= 100_000 || / City$/.test(name) ? 'city' : 'town'} ${where}.`;
}

// ---------- Landmarks ----------

interface Kind {
  id: string;
  /** Wikidata classes. A trailing * includes subclasses. */
  classes: string;
  links: number;
  /** What it is, in plain words. */
  noun: string;
  /** How its fact line is built. */
  how: 'peak' | 'drop' | 'area' | 'park' | 'plain' | 'old' | 'plain' | 'open';
  /** How far apart the two sources may put it, in kilometers. */
  slack?: number;
  /** The name or description must match. */
  is?: RegExp;
  /** Most per map, as a share of its landmarks. */
  most?: number;
}

// Earlier kinds win when an item has several.
const KINDS: Kind[] = [
  { id: 'volcano', classes: 'Q8072*', links: 10, noun: 'volcano', how: 'peak' },
  { id: 'waterfall', classes: 'Q34038*', links: 8, noun: 'waterfall', how: 'drop' },
  {
    id: 'park',
    classes: 'Q46169*',
    links: 10,
    noun: 'national park',
    how: 'park',
    slack: 40,
    most: 0.25,
  },
  { id: 'mountain', classes: 'Q8502', links: 15, noun: 'mountain', how: 'peak', most: 0.15 },
  {
    id: 'mountain',
    classes: 'Q1595289 Q1139493',
    links: 10,
    noun: 'mountain',
    how: 'peak',
    most: 0.15,
  },
  {
    id: 'island',
    classes: 'Q23442',
    links: 15,
    noun: 'island',
    how: 'area',
    slack: 30,
    most: 0.12,
  },
  {
    id: 'island',
    classes: 'Q1161185',
    links: 12,
    noun: 'volcanic island',
    how: 'area',
    slack: 30,
    most: 0.12,
  },
  {
    id: 'island',
    classes: 'Q42523',
    links: 12,
    noun: 'coral atoll',
    how: 'plain',
    slack: 30,
    most: 0.12,
  },
  { id: 'lake', classes: 'Q23397', links: 15, noun: 'lake', how: 'area', slack: 30, most: 0.1 },
  {
    id: 'lake',
    classes: 'Q211302 Q9019918 Q204324',
    links: 12,
    noun: 'lake',
    how: 'area',
    slack: 30,
    most: 0.1,
  },
  {
    id: 'lake',
    classes: 'Q188025',
    links: 12,
    noun: 'salt lake',
    how: 'area',
    slack: 30,
    most: 0.1,
  },
  {
    id: 'lake',
    classes: 'Q131681',
    links: 15,
    noun: 'reservoir',
    how: 'area',
    slack: 30,
    most: 0.1,
    is: /reservoir|artificial|man-made|impound/i,
  },
  { id: 'cave', classes: 'Q35509*', links: 10, noun: 'cave', how: 'plain', most: 0.08 },
  { id: 'canyon', classes: 'Q150784 Q1744266', links: 8, noun: 'canyon', how: 'plain', slack: 25 },
  {
    id: 'glacier',
    classes: 'Q35666',
    links: 12,
    noun: 'glacier',
    how: 'plain',
    slack: 20,
    most: 0.05,
    is: /glacier|icefield|ice field/i,
  },
  { id: 'nature', classes: 'Q631305', links: 6, noun: 'rock formation', how: 'plain' },
  { id: 'nature', classes: 'Q954501', links: 6, noun: 'natural arch', how: 'plain' },
  { id: 'nature', classes: 'Q83471', links: 6, noun: 'geyser', how: 'plain' },
  { id: 'nature', classes: 'Q177380', links: 10, noun: 'hot spring', how: 'plain' },
  { id: 'nature', classes: 'Q935277', links: 8, noun: 'salt flat', how: 'area', slack: 30 },
  { id: 'nature', classes: 'Q133056', links: 15, noun: 'mountain pass', how: 'peak', most: 0.1 },
  { id: 'nature', classes: 'Q185113', links: 15, noun: 'headland', how: 'plain', most: 0.1 },
  { id: 'castle', classes: 'Q23413*', links: 15, noun: 'castle', how: 'plain', most: 0.12 },
  { id: 'castle', classes: 'Q57831 Q88291', links: 10, noun: 'fortress', how: 'plain', most: 0.12 },
  { id: 'castle', classes: 'Q1785071', links: 10, noun: 'fort', how: 'plain', most: 0.12 },
  { id: 'palace', classes: 'Q16560*', links: 18, noun: 'palace', how: 'plain', most: 0.08 },
  { id: 'temple', classes: 'Q842402', links: 12, noun: 'Hindu temple', how: 'plain', most: 0.12 },
  {
    id: 'temple',
    classes: 'Q5393308 Q427287 Q1566035',
    links: 12,
    noun: 'Buddhist temple',
    how: 'plain',
    most: 0.12,
  },
  { id: 'temple', classes: 'Q845945', links: 18, noun: 'Shinto shrine', how: 'plain', most: 0.12 },
  { id: 'temple', classes: 'Q337986', links: 8, noun: 'Sikh gurdwara', how: 'plain', most: 0.12 },
  { id: 'temple', classes: 'Q180987', links: 8, noun: 'Buddhist stupa', how: 'plain', most: 0.12 },
  { id: 'temple', classes: 'Q199451', links: 10, noun: 'pagoda', how: 'plain', most: 0.12 },
  {
    id: 'temple',
    classes: 'Q44539 Q2736554 Q58621988',
    links: 12,
    noun: 'temple',
    how: 'plain',
    most: 0.12,
  },
  { id: 'temple', classes: 'Q32815', links: 18, noun: 'mosque', how: 'plain', most: 0.12 },
  { id: 'church', classes: 'Q2977', links: 22, noun: 'cathedral', how: 'plain', most: 0.1 },
  { id: 'church', classes: 'Q160742', links: 18, noun: 'abbey', how: 'plain', most: 0.1 },
  { id: 'church', classes: 'Q44613*', links: 18, noun: 'monastery', how: 'plain', most: 0.1 },
  {
    id: 'church',
    classes: 'Q120560 Q163687',
    links: 22,
    noun: 'basilica',
    how: 'plain',
    most: 0.1,
  },
  { id: 'ruins', classes: 'Q12516', links: 10, noun: 'pyramid', how: 'old', most: 0.18 },
  {
    id: 'ruins',
    classes: 'Q15661340 Q148837',
    links: 15,
    noun: 'archaeological site',
    how: 'old',
    most: 0.18,
  },
  {
    id: 'ruins',
    classes: 'Q839954',
    links: 18,
    noun: 'archaeological site',
    how: 'old',
    most: 0.18,
  },
  {
    id: 'ruins',
    classes: 'Q755017 Q93342462 Q11269813',
    links: 15,
    noun: 'archaeological site',
    how: 'old',
    most: 0.18,
  },
  {
    id: 'monument',
    classes: 'Q162875',
    links: 15,
    noun: 'mausoleum',
    how: 'plain',
    most: 0.05,
    is: /mausoleum|tomb/i,
  },
  {
    id: 'monument',
    classes: 'Q1779653 Q179700',
    links: 12,
    noun: 'statue',
    how: 'drop',
    most: 0.06,
    is: /statue|buddha|sculpture/i,
  },
  {
    id: 'monument',
    classes: 'Q143912',
    links: 12,
    noun: 'triumphal arch',
    how: 'plain',
    most: 0.1,
  },
  { id: 'monument', classes: 'Q12518 Q1440300', links: 18, noun: 'tower', how: 'drop', most: 0.1 },
  { id: 'monument', classes: 'Q39715', links: 12, noun: 'lighthouse', how: 'plain', most: 0.1 },
  {
    id: 'monument',
    classes: 'Q893775',
    links: 6,
    noun: 'national monument',
    how: 'park',
    slack: 30,
    most: 0.1,
  },
  { id: 'historic', classes: 'Q2087181', links: 10, noun: 'historic house', how: 'old', most: 0.1 },
  {
    id: 'works',
    classes: 'Q12323 Q1244922 Q357679',
    links: 12,
    noun: 'dam',
    how: 'plain',
    most: 0.05,
    is: /\bdam\b/i,
  },
  {
    id: 'works',
    classes: 'Q12570 Q158555',
    links: 20,
    noun: 'bridge',
    how: 'plain',
    most: 0.08,
    is: /bridge/i,
  },
  { id: 'works', classes: 'Q1254933', links: 18, noun: 'observatory', how: 'plain', most: 0.08 },
  { id: 'works', classes: 'Q184356', links: 12, noun: 'radio telescope', how: 'plain', most: 0.08 },
  {
    id: 'fun',
    classes: 'Q2416723 Q194195',
    links: 18,
    noun: 'theme park',
    how: 'plain',
    most: 0.04,
    is: /theme park|amusement park/i,
  },
  {
    id: 'fun',
    classes: 'Q2338524',
    links: 25,
    noun: 'motor racing circuit',
    how: 'plain',
    most: 0.03,
    is: /circuit|track|raceway|speedway|ring|autodrom|motorsport|racing/i,
  },
  {
    id: 'reserve',
    classes: 'Q179049 Q1377575 Q473972 Q158454 Q955236',
    links: 12,
    noun: 'protected area',
    how: 'park',
    slack: 40,
    most: 0.1,
    is: /reserve|sanctuary|refuge|park|protected|conservation|geopark/i,
  },
];
/** World Heritage sites of no kind above. */
const HERITAGE: Kind = {
  id: 'heritage',
  classes: '',
  links: 8,
  noun: '',
  how: 'open',
  slack: 25,
  most: 0.15,
};

const EN = '?a schema:about ?x; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t.';
const batched = async (list: string[], q: (v: string) => string, n = 300) =>
  (
    await pool(chunks(list, n), 3, (c) =>
      sparql(q(`VALUES ?x { ${c.map((i) => `wd:${i}`).join(' ')} }`)),
    )
  ).flat();

async function ofKind(k: Kind): Promise<string[]> {
  const where = k.classes.endsWith('*')
    ? `?c wdt:P279* wd:${k.classes.slice(0, -1)}. ?x wdt:P31 ?c.`
    : ofClass(k.classes);
  return (await broad(where, k.links, 5000)).map((c) => c.id);
}

/** Things that make grim or poor places to find. */
const GRIM =
  /\b(prison|penitentiary|jail|gaol|internment|detention|asylum|cemetery|graveyard|memorial|massacre|battlefield|military|naval|air base|air force|missile|nuclear|atomic|testing|disaster|plantation|slaves?|slavery|execution|martyrs?|war|camp|demolished|destroyed|proposed|planned|under construction|fictional|mythical|mythological|legendary|unbuilt|cancell?ed|casino|refugees?|disputed|occupied|contested|de facto|unrecogni[sz]ed|separatist|ghost town|abandoned|shipwreck|wreck|defunct|submerged|underwater|seamount|submarine|mud volcano|volcanic field|mao zedong|lenin|khomeini|killed|crash|victims?|graves|catacombs?|leper|leprosy|penal|convicts?|witch(es)?|haunted|nudist|navy|army|base|forces|former|ex-|collapsed|collapse|decommissioned|drained|dried|dry lake|paleolake|palaeolake|artificial island|private island|oil|mining|quarry|accident|trapped|notorious|infamous|controversial|gallows|scaffold|torture|ancient wonder|wonder of|pseudoarchaeolog\w*|hoax|claims|culture|failure|failed|battle|d-day|unfinished|incomplete|on hold|stalled|never completed|hypothetical|lost city|uncontacted|off-limits|closed to|espionage|surveillance|radar|bunker)\b/i;
/** Things too spread out to pin, or not landmarks. */
const WIDE =
  /^(an? |the )?([\w-]+ )?(region|mountain range|range of|peninsula|desert|plateau|ecoregion|river|delta|coast|coastline|strait|railway|railroad|canal|road|route|trail|cultural landscape|landscape|municipality|province|district|county|prefecture|country|city|town|village|group of|series|collection|network|system|set of|ensemble)\b/i;
const WIDE_NAME =
  /\b(Mountains|Range|Peninsula|Desert|Coast|River|Delta|Railway|Railroad|Canal|Road|Route|Trail|Limes|Frontiers?|Landscape|Basin|Plateau|Massif|Sea|Gulf|Strait|Reef|Rainforests?|Forests|Wetlands|Karst|Complex|Sites|Monuments|Churches|Monasteries|Temples|Castles|Forts|Tombs|Mines?|Works|Towns|Villages|Cities|Palaces|Belt|Highlands|Hills|Locks|Base|Airfield|Spaceport|Starbase|Pagodas|Bridges|and)\b/;

/** Descriptions of places that are part of a larger city, or no city at all. */
const SUBURB =
  /\b(suburb|neighbou?rhood|census-designated|unincorporated|barangay|mahalle|arrondissement|barrio|ghost town|abandoned|refugee|military|air base|planned city|satellite (city|town)|residential|retirement|disputed|de facto|occupied|prison|camp|former (prefecture-level |county-level )?(city|town|county|municipality|district)|village|hamlet|kelurahan|kecamatan|tambon|upazila|tehsil|taluka?|mandal|mukim|poblacion|bedroom community|commuter|dormitory|gated|slum|shanty|informal|squatter)\b|^(an? )?(ancient|archaeological|ruins|classical|hellenistic|(ancient )?(roman|greek) (city|colony|settlement|port|town))\b|\b(archaeological site|ancient (greek|roman|city|settlement|town|port)|ruins of)\b|^(an? )?(?!city|town)([\w-]+ )?(district|subdistrict|sub-district|ward|quarter|county|province|region|prefecture|regency|department|governorate|oblast|division|zone|township|metropolitan area|conurbation|agglomeration|part of|section|estate|airport|island|archipelago)(?![-\w])/i;

const PROPER =
  /^(Roman|Greek|Maya|Mayan|Inca|Incan|Aztec|Egyptian|Persian|Buddhist|Hindu|Mughal|Ottoman|Byzantine|Gothic|Baroque|Neolithic|Paleolithic|Bronze Age|Iron Age|Khmer|Spanish|Portuguese|Minoan|Mycenaean|Hittite|Assyrian|Babylonian|Sumerian|Olmec|Etruscan|Phoenician|Celtic|Viking|Mesoamerican|Pre-Columbian|Pre-Hispanic|Mississippian|Hellenistic|Sasanian|Achaemenid|Nabataean|Thracian|Dacian|Jesuit|Cistercian|Benedictine|Franciscan|Crusader)\b/;
const COMMON =
  /^(Historic|Historical|Ancient|Medieval|Ruined|Archaeological|Archeological|Rock|Old|Fortified|Royal|Sacred|Prehistoric|Megalithic|Stone|Walled|Colonial|Former|Imperial|Monastic|Carved|Country|Summer|Fossil|Classical|Hill|Rock-cut|Rock-hewn)\b/;
const HEAD =
  /\b(site|city|settlement|ruins|remains|caves?|temple|sanctuary|fortress|fort|hillfort|castle|palace|villa|house|mansion|manor|residence|estate|hacienda|mission|monastery|abbey|church|necropolis|citadel|complex|port|colony|amphitheat(re|er)|baths|paintings|carvings|petroglyphs|mounds|tombs|pyramid|monument|stronghold|garden|gardens|reserve|park|refuge|mosque|cathedral|basilica|stupa|pagoda|mausoleum|tomb|observatory|lighthouse|bridge|aqueduct|dam|tower|obelisk|cliff dwellings|stepwell|rock art)$/i;

/** A Wikidata description fit to show players, or ''. */
export function tidy(d: string | undefined): string {
  if (!d) return '';
  let s = d
    .normalize('NFC')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .replace(/^(a|an) /i, '')
    .replace(/\b(United States of America|USA|US|U\.S\.A?)$/, 'the United States')
    .replace(/\bUK$/, 'the United Kingdom')
    .replace(
      /\b(in|of) (United States|United Kingdom|Netherlands|Philippines|Dominican Republic|Bahamas|Gambia|United Arab Emirates|Comoros|Solomon Islands)\b/,
      '$1 the $2',
    )
    .replace(/(the )?Czech Republic/, 'Czechia')
    .replace(/People's Republic of China/, 'China')
    .replace(/(the )?Democratic Republic of the Congo/, 'DR Congo')
    .replace(/rcheolog/g, 'rchaeolog')
    .trim();
  if (s.length < 15 || s.length > 75) return '';
  if (!/^[A-Za-z\u00c0-\u024f\u1e00-\u1eff0-9' ,-]+$/.test(s)) return '';
  if (/,.*,/.test(s) || /\d/.test(s)) return '';
  if (
    /\b(wikimedia|wikipedia|unesco|heritage|located|situated|which|that|is|was|are|were|known|called|also|famous|largest|oldest|biggest|one of|part of|where|now|currently|originally|formerly|built by|owned|used|seat|capital of|home of|home to|residence of|site of|place|area|structure|building|county|district|municipality|regency|prefecture|oblast|governorate|voivodeship|department|commune|province of|state of|region of|former|small|large|big|major|important|main|type|example|typical|various|several|multiple|two|three|four|five|many|some|other|another|this|its|their|his|her|it)\b/i.test(
      s,
    )
  )
    return '';
  if (COMMON.test(s)) s = s[0].toLowerCase() + s.slice(1);
  if (!/^[a-z]/.test(s) && !PROPER.test(s)) return '';
  const m = /^(.+?) (in|near|on|of) (the )?[A-Z\u00c0-\u024f]/.exec(s);
  if (
    !m ||
    m[1].split(' ').length > 4 ||
    / and |,| or | with | by | from | for | to | at | in | near | on | of /.test(m[1]) ||
    !HEAD.test(m[1])
  )
    return '';
  if (
    /^(site|city|town|house|port|park|complex|remains|colony|residence|estate|monument|valley|forest|grove)$/.test(
      m[1],
    )
  )
    return '';
  if (m[2] === 'of' || /\b(a|an|the|and|or)\b/.test(m[1]) || /\b(and|or)\b/.test(s)) return '';
  if (/ [A-Z]/.test(m[1].replace(/ Age/, ''))) return '';
  return /(ruins|remains|caves|baths|paintings|carvings|petroglyphs|mounds|tombs|gardens|dwellings|rock art)$/.test(
    m[1],
  )
    ? `${cap(s)}.`
    : `${an(s)}.`;
}

interface Details {
  name: string;
  about: string;
  where: string;
  height?: number;
  tall?: number;
  area?: number;
  listed?: number;
}

const km2 = (n: number) => size(n, 'square kilometers');

function reserveNoun(d: string) {
  const m =
    /\b(nature reserve|wildlife sanctuary|wildlife refuge|game reserve|biosphere reserve|tiger reserve|national reserve|state park|nature park|geopark|conservation area|national forest|national seashore|national lakeshore|national recreation area|transfrontier park|marine park)\b/i.exec(
      d,
    );
  return m ? m[1].toLowerCase() : 'protected area';
}

const FOLK =
  /\b(Maya|Mayan|Inca|Aztec|Olmec|Minoan|Mycenaean|Etruscan|Phoenician|Neolithic|Paleolithic|Bronze Age|Iron Age|[Pp]rehistoric|Mesoamerican|[Pp]re-Columbian|Khmer|Nabataean|Hittite|Sumerian|Assyrian|Mississippian|Indus Valley)\b/;

const NOUNS: Record<string, string> = {
  Lorelei: 'rock cliff',
  'Waw an Namus': 'volcanic caldera',
  'Fatehpur Sikri': 'historic city',
  'Takht-e Soleymān': 'archaeological site',
  'Rock of Cashel': 'historic site',
  'The Pitons': 'pair of volcanic peaks',
  Zacatón: 'sinkhole',
  Shiprock: 'rock formation',
  'Kata Tjuta': 'group of rock domes',
  'Budj Bim': 'volcano',
  'Lake Assal': 'salt lake',
  'Kawah Putih': 'crater lake',
  Derinkuyu: 'underground city',
  'Carnac Stones': 'prehistoric site',
  'Ol Doinyo Lengai': 'volcano',
  'Seongsan Ilchulbong': 'volcanic cone',
  'Petra tou Romiou': 'sea stack',
  'Kuno National Park': 'national park',
};

/** A plainer or more exact noun, when the description gives one. */
function nounOf(k: Kind, d: string, name: string) {
  if (k.id === 'reserve') return reserveNoun(`${name} ${d}`);
  if (/caldera/i.test(name)) return 'volcanic caldera';
  if (k.noun === 'mountain' && /volc[aá]n|volcano/i.test(`${name} ${d}`)) return 'volcano';
  if (Object.hasOwn(NOUNS, name)) return NOUNS[name];
  if (/National Monument/.test(name)) return 'national monument';
  if (k.noun === 'national park' && !/park|taman|parc|parque|parco/i.test(name))
    return /archaeolog|maya|ruins|ancient/i.test(d) ? 'archaeological site' : reserveNoun(name);
  if (/^(Salar|Salinas)\b|Salt (Flat|Pan)/.test(name)) return 'salt flat';
  if (k.id === 'canyon' && /Gorge/.test(name)) return 'gorge';
  if (k.id === 'church' && /Cathedral/.test(name)) return 'cathedral';
  if (k.id === 'church' && /Abbey/.test(name)) return 'abbey';
  if (['castle', 'palace'].includes(k.id) && /Castle/.test(name)) return 'castle';
  if (['castle', 'palace'].includes(k.id) && /\bFort\b/.test(name)) return 'fort';
  if (k.noun === 'lake' && /crater|caldera/i.test(d)) return 'crater lake';
  if (k.id === 'mountain' && /Island/.test(name)) return 'island';
  if (k.noun === 'mosque' && /shrine/i.test(name)) return 'shrine';
  if (k.noun === 'bridge')
    return /suspension/i.test(`${name} ${d}`) ? 'suspension bridge' : 'bridge';
  const folk = FOLK.exec(d)?.[1].replace(/^(Pre)/, 'pre');
  if (k.noun === 'archaeological site' && folk) return `${folk} archaeological site`;
  if (k.noun === 'lake' && /\b(salt|saline|hypersaline|soda) lake\b/i.test(`${name} ${d}`))
    return 'salt lake';
  if (k.noun === 'temple') {
    const m = /\b(Hindu|Buddhist|Jain|Taoist|Confucian|Khmer|Maya|Mayan)\b/.exec(d);
    if (m) return `${m[1]} temple`;
  }
  if (
    k.id === 'castle' &&
    d &&
    !/castle|fort|citadel|kremlin|stronghold|alc[aá]zar|kasbah|qasr|schloss|ch[aâ]teau|burg|castel|castil|hrad|zamek|qal/i.test(
      `${name} ${d}`,
    )
  )
    return 'historic site';
  if (k.noun === 'monastery' && /\bBuddhist\b/.test(d)) return 'Buddhist monastery';
  if (k.noun === 'cave' && /caves|caverns/i.test(name)) return 'cave system';
  if (k.noun === 'cave' && /sinkhole|cenote/i.test(d)) return 'sinkhole';
  if (k.noun === 'mountain' && /\b(inselberg|monolith|rock formation)\b/i.test(d))
    return 'rock formation';
  return k.noun;
}

function landmarkFact(k: Kind, d: Details): string {
  const noun = nounOf(k, d.about, d.name);
  const w = d.where;
  const listed = d.listed ? `a World Heritage Site since ${d.listed}` : '';
  const end = (s: string) => {
    if (!listed) return `${s}.`;
    const both = s.includes(', ') ? `${s}. It has been ${listed}.` : `${s}, ${listed}.`;
    return both.length <= 120 ? both : `${s}.`;
  };
  const what = `${an(noun)} ${w}`;
  switch (k.how) {
    case 'peak':
      if (d.height && d.height > 100 && d.height < 8900 && noun !== 'volcanic caldera')
        return /pass|rock|island/.test(noun)
          ? `${what}, about ${size(d.height, 'meters')} above sea level.`
          : `${what}, about ${size(d.height, 'meters')} high.`;
      return end(what);
    case 'drop':
      if (d.tall && d.tall >= 10 && d.tall < 1000)
        return noun === 'waterfall'
          ? `${what}${w.includes(',') ? ',' : ''} with a drop of about ${size(d.tall, 'meters')}.`
          : `${what}, about ${size(d.tall, 'meters')} tall.`;
      return end(what);
    case 'area':
    case 'park':
      return end(
        d.area && d.area >= 1
          ? `${what}${w.includes(',') ? ',' : ''} covering about ${km2(d.area)}`
          : what,
      );
    case 'open': {
      const nice = tidy(d.about);
      if (!nice) return '';
      return listed ? end(nice.slice(0, -1)) : `${nice.slice(0, -1)}, a World Heritage Site.`;
    }
    default:
      return end(what);
  }
}

// ---------- Names ----------

/** Hand fixes for names and places found wanting on inspection. */
const RENAME: Record<string, string> = {
  Ifẹ: 'Ife',
  'Arar City': 'Arar',
  'Ordos City': 'Ordos',
  'San Fernando del Valle de Catamarca': 'Catamarca',
  'Derinkuyu underground city': 'Derinkuyu',
  'Dendera temple complex': 'Dendera Temple',
  'Carnac stones': 'Carnac Stones',
  'Gommateshwara statue': 'Gommateshwara Statue',
  'Bhimbetka rock shelters': 'Bhimbetka Caves',
  'Equestrian statue of Genghis Khan': 'Genghis Khan Equestrian Statue',
  'Garuda Wisnu Kencana statue': 'Garuda Wisnu Kencana',
  'Zhoukoudian Peking Man Site': 'Zhoukoudian',
  'Kraton Ngayogyakarta Hadiningrat': 'Kraton of Yogyakarta',
  'Hoa Lư Ancient Capital': 'Hoa Lư',
  'Berenice Troglodytica': 'Berenice',
  'Memphis, Egypt': 'Memphis, Egypt',
  Pitons: 'The Pitons',
  'Villarrica (volcano)': 'Villarrica Volcano',
  'Cayambe (volcano)': 'Cayambe Volcano',
  'Osorno (volcano)': 'Osorno Volcano',
  Pacaya: 'Pacaya Volcano',
};
const SKIP = new Set(
  "Nutty Putty Cave|Lake Peigneur|Devils Hole|Jacob's Well|Hart Island|Just Room Enough Island|San Nicolas Island|Fort Gordon|Lake Chaubunagungamaug|Universal Studios Hollywood|Epcot|Death Valley National Park|Arecibo Observatory|Lake Texcoco|Necker Island|Ernst Thälmann Island|Islas Marías|Autódromo Internacional Nelson Piquet|Santa Cruz del Islote|Lake Poopó|Laguna del Carbón|El Tatio|Les Eclaireurs Lighthouse|Interlagos Circuit|Cotswolds|Colossus of Rhodes|Bosnian pyramid claims|Offa's Dyke|Transfăgărășan|Agrigento|Lake Monoun|Kitum Cave|Bir Hakeim|Bunce Island|Prince George Circuit|Great Bitter Lake|Al-Askari Shrine|Musa Dagh|Dubailand|İmralı|Das Island|Beaufort Castle|North Sentinel Island|Ram Mandir|Roopkund|Buddh International Circuit|Abu Raj|St. Mary's Islands|Iwo Jima|The Big Buddha|Aoshima|Banqiao Dam|Mount Takamagahara|Motegi Circuit|Eastern Qing tombs|Tham Luang Nang Non|Wat Phra Dhammakaya|Pedra Branca|Preah Vihear|Kavachi|Bougainville Island|Ninety Mile Beach|Hanging Rock|Burning Mountain|Taman Mini Indonesia Indah|Hinulugang Taktak|Les Abymes|Guantánamo|Iguala|Soshanguve|Somerset West|Tikrit|Khomeyn|Al-Faw|Umm Qasr|Ras Tanura|Tungipara|Fukushima|Ishinomaki|Hồ Tràm|Kuala Kubu Bharu|Wallan|Bacchus Marsh|Paraparaumu|Nicomedia|Heraclea Pontica|Sirte|Derna|Kirkuk|Bannu|Mingora|Pattani|Flint, Michigan|Waco, Texas|Three Sisters|Tepeyac|Socorro Island|La Garita Caldera|Eternal Flame Falls|The Wave|Little White House|Tula|Ball's Pyramid|Trowulan|Saint Martin's Island|Utah Beach|Juno Beach|Omaha Beach|Montserrat|San Clemente Island|Glass House|Dry Falls|Martín García Island|Paulo Afonso Falls|Fort Amsterdam|Fort Capuzzo|Jamkaran Mosque|Ilısu Dam|Sriharikota|Alexandria Eschate|South Sentinel Island|Palakkad Gap|Mount Suribachi|Browne Falls|Billy Mitchell|Cuautitlán Izcalli|Samarra|Faridabad|Kalyan|Victoria, Labuan|Arawa|Hammond, Indiana|La Plata|Ilha da Queimada Grande".split(
    '|',
  ),
);
/** City names too plain or too common to stand alone. */
const PLAIN = new Set(
  'Orange|George|David|Mary|Nancy|Worms|Reading|Mobile|Independence|Florence|Victoria|Kingston|Hamilton|Nelson|Richmond|Newcastle|Cambridge|Birmingham|Manchester|York|Lincoln|Salem|Aurora|Columbus|Jackson|Columbia|Augusta|Athens|Paris|London|Rome|Venice|Berlin|Moscow|Cairo|Memphis|Lebanon|Peru|Mexico|Armenia|Ontario|Florida|Georgia|Delaware|Washington|Madison|Franklin|Clinton|Marion|Lawrence|Liberty|Union|Concord|Troy|Sparta|Corinth|Ithaca|Syracuse|Alexandria|Antioch|Damascus|Sur|Batman|Hail|Formosa|León|Guadalupe|Colón|Santa Ana|San Miguel|Santa Clara|Santa Rosa|San Rafael|San Cristóbal|La Unión|Córdoba|Valencia|Barcelona|Cartagena|Mérida|Granada|Toledo|Santiago|Concepción|Trinidad|La Paz|Santa Cruz|San Juan|San José|San Pedro|San Fernando|San Carlos|San Luis|San Marcos|San Mateo|San Antonio|Santa María|Santa Marta|Santa Bárbara|Santa Fe|Los Angeles|Guadalajara|Valladolid|Salamanca|Cuenca|Durango|Zamora|Trujillo|Laredo|Matamoros|Nogales|Rio Grande|Río Grande|Portsmouth|Plymouth|Dover|Bath|Boston|Bristol|Chester|Derby|Durham|Exeter|Gloucester|Halifax|Lancaster|Norwich|Oxford|Perth|Peterborough|Rochester|Stratford|Warwick|Wellington|Windsor|Worcester|Taiping|Gujrat|Kota|Fuzhou|Suzhou|Taizhou|Yichun'.split(
    '|',
  ),
);
/** Names that read as something else without a qualifier. */
const WORDY = new Set(
  'Orange|George|David|Mary|Nancy|Worms|Reading|Mobile|Independence|Armenia|Sur|Batman|Hail|Formosa|Gujrat|Guadalupe|Peru|Mexico|Lebanon|Florida|Georgia|Ontario'.split(
    '|',
  ),
);

const ADMIN =
  /\b(District|County|Municipality|Prefecture|Province|Township|Oblast|Governorate|Regency|Subdistrict|Ward|Borough|Parish|Department|Region|Metropolitan|Greater|Suburb|Commune|Tehsil|Taluk|Upazila|Barangay|Poblacion|Kecamatan|Amphoe|Tambon|Xian|Zhen)\b/;
const VAGUE =
  /^(List|History|Geography|Ruins|Remains|Site|Archaeological|Historic|Historical|Old [Tt]own|Old [Cc]ity|Cultural|Group|Ensemble|Rock [Aa]rt|Prehistoric|Megalithic|Neolithic|Medieval|Ancient|Sacred|Natural|Great Mosque|Grand Mosque|Friday Mosque|Jameh|Jama Masjid|Cathedral of|Church of|Basilica of|Monastery of|Abbey of|Sanctuary of|Shrine of|Tomb of|Mausoleum of|Temple of|Palace of|Castle of|Fortress of|Citadel of|Statue of|Monument|House of|Villa of|Baths of|Necropolis|Acropolis|Walls of|Tower of|Caves? of|Grotto|National Park of|Petroglyphs|Rock [Pp]aintings|Town of|City of)\b/;
/** Names many places share. */
const GENERIC =
  /^(The )?((Old|New|Great|Grand|Big|Little|Upper|Lower|Blue|Green|Black|White|Red|Round|Bald|Long|High|Clear|Crystal|Silver|Golden|Royal|Summer|Winter|North|South|East|West|Middle|Eagle|Bear|Pine|Cedar|Table|Castle|Church|Sugar|Salt|Sandy|Rocky|Hot|Twin|Hidden|Paradise|Emerald|Devil's|Devils|Rainbow|Bridal Veil|Horseshoe|Lion|Lion's|Elephant|Camel|Signal|Lookout|Beacon|Holy|Sacred|Sun|Moon|Stone|Iron|Diamond|Coral|Shell|Bird|Seal|Turtle|Snake|Monkey|Tiger|Wolf|Fox|Deer|Buffalo|Horse|Goat|Cat|Bat|Dragon|Giant|Fairy|Ghost|Angel|St\.? \w+|Saint \w+|Santa? \w+|Notre[- ]Dame) )?(Castle|Fort|Fortress|Citadel|Cathedral|Church|Abbey|Priory|Monastery|Convent|Chapel|Basilica|Palace|Temple|Mosque|Shrine|Pagoda|Stupa|Bridge|Dam|Tower|Lighthouse|Observatory|Falls|Waterfalls?|Caves?|Caverns?|Grotto|Lake|Lagoon|Island|Islands|Isle|Mountain|Mount|Peak|Hill|Hills|Rock|Rocks|Point|Head|Cape|Beach|Pass|Canyon|Gorge|Glacier|Springs?|Park|House|Hall|Manor|Arch|Needle|Pyramid|Obelisk|Gate|Baths|Gardens?)$/i;

const LOWER =
  /\b(culture|claims|complex|site|ruins|stones|statues?|tombs?|city|shelters|mounds?|pyramids?|temples?|caves?|falls|lake|island|mountain|volcano|castle|fort|palace|monastery|church|mosque|bridge|dam|tower|park|reserve|valley|canyon|glacier|beach|springs|petroglyphs|paintings|carvings|inscriptions?|settlement|hillfort|monuments?|baths|walls|gardens?|estate|lighthouse|observatory|museum|circuit|formation|crater|caldera|geyser|arch|rocks?|hills?|peak|cliffs?|dunes|forest|fortress|citadel|abbey|cathedral|chapel|shrine|sanctuary|stupa|pagoda|mausoleum|necropolis|obelisk|sculptures?|figures|geoglyphs|buddha|treasure|wreck|fountain|gate|house|villa|mine|trees?|area|kingdom|civili[sz]ation|town|village|state)\b/;

/** A name players can read, or ''. */
export function cleanName(title: string, city = false): string {
  if (Object.hasOwn(RENAME, title)) return RENAME[title];
  // "Austin, Texas" and the like.
  const s = bare(title)
    .normalize('NFC')
    .replace(/[’‘ʻʼ`]/g, "'")
    .replace(/–/g, '-')
    .replace(/, .*$/, '');
  if (s.length < 3 || s.length > 40 || !/^\p{Lu}/u.test(s)) return '';
  if (!/^[A-Za-z\u00c0-\u024f\u1e00-\u1eff' .-]+$/.test(s)) return '';
  if (ADMIN.test(s)) return '';
  if (!city && (VAGUE.test(s) || GENERIC.test(s) || WIDE_NAME.test(s))) return '';
  // Lowercase tails such as "Erligang culture" read poorly.
  if (!city && LOWER.test(s)) return '';
  // "Santa María (volcano)" says too little alone.
  if (
    !city &&
    /\((volcano|mountain|hill|island|lake|cave|waterfall|river)\)$/.test(title) &&
    /^(Santa?|Santo|San) /.test(s)
  )
    return '';
  return s;
}

const FILLER =
  /\b(the|of|national|park|preserve|reserve|nature|natural|wildlife|sanctuary|monument|historic|historical|site|archaeological|ruins|mount|mountain|mt|mont|monte|pico|cerro|volcan|volcano|lake|lago|lac|loch|island|islands|isle|isla|ilha|ko|koh|pulau|falls|waterfall|waterfalls|cave|caves|cavern|caverns|canyon|gorge|glacier|castle|fort|fortress|palace|temple|monastery|abbey|cathedral|mosque|city|dam|bridge|observatory|cape|cabo|valley|valle|pass|complex|area|protected|conservation|biosphere|crater|caldera|peak|gunung|jebel|jabal|gebel)\b/g;
/** What is left of a name without words like "National Park". */
export const core = (name: string) =>
  slug(name.replace(/, .*$/, ''))
    .replace(/-/g, ' ')
    .replace(FILLER, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ---------- Gathering ----------

interface Spot extends LatLon {
  q: string;
  title: string;
  name: string;
  region: string;
  code: string;
  adm?: string;
  links: number;
  fame: number;
  town?: Town;
  kind?: Kind;
  /** A second country, for places on a border. */
  also?: string;
}

const point = (wkt: string): LatLon | null => {
  const m = /^Point\(([-\d.eE]+) ([-\d.eE]+)\)$/.exec(wkt);
  return m ? { lat: Number(m[2]), lon: Number(m[1]) } : null;
};

/** Places already kept, for checking distance and names. */
class Taken {
  spots: (LatLon & { name: string; core: string; region: string; room: number })[] = [];
  names = new Set<string>();
  qs = new Set<string>();
  add(p: LatLon, name: string, region: string, room = 0) {
    this.spots.push({ lat: p.lat, lon: p.lon, name, core: core(name), region, room });
    this.names.add(slug(name));
  }
  near(p: LatLon, km: number) {
    const deg = Math.max(km, SPRAWL) / 100;
    return this.spots.some(
      (s) => Math.abs(s.lat - p.lat) < deg && distanceKm(s, p) < Math.max(km, s.room),
    );
  }
  /** Whether another place goes by much the same name. */
  alike(p: LatLon, name: string, region: string) {
    const c = core(name);
    return this.spots.some(
      (s) =>
        s.region === region &&
        c.length > 2 &&
        s.core.length > 2 &&
        (s.core === c ||
          (distanceKm(s, p) < 150 &&
            (` ${c} `.includes(` ${s.core} `) || ` ${s.core} `.includes(` ${c} `)))),
    );
  }
}

function inRing(x: number, y: number, ring: number[][]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const holds = (g: any, { lat, lon }: LatLon) =>
  (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some(
    (poly: number[][][]) =>
      inRing(lon, lat, poly[0]) && !poly.slice(1).some((h) => inRing(lon, lat, h)),
  );

/** Whether a point lies clearly inside some other country's borders. */
function elsewhere(lands: any[], codes: string[], p: LatLon) {
  const land = lands.find((f) => holds(f.geometry, p));
  if (!land) return false;
  const c = land.properties.ISO_A2_EH;
  if (codes.includes(c) || OVERSEAS.some(([o, t]) => o === c && codes.includes(t))) return false;
  const d = 0.15;
  return [
    [d, 0],
    [-d, 0],
    [0, d],
    [0, -d],
  ].every(([y, x]) => holds(land.geometry, { lat: p.lat + y, lon: p.lon + x }));
}

function nearest(towns: Town[], p: LatLon, code?: string): Town | undefined {
  let best: Town | undefined;
  let least = Infinity;
  const k = Math.cos((p.lat * Math.PI) / 180);
  for (const t of towns) {
    if (code && t.code !== code) continue;
    const d = (t.lat - p.lat) ** 2 + ((t.lon - p.lon) * k) ** 2;
    if (d < least) {
      least = d;
      best = t;
    }
  }
  return best;
}

const TOWN_KINDS = new Set(['PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLC', 'PPLG']);

/** The largest towns of each map, spread over its countries. */
function pickTowns(towns: Town[], taken: Taken): Town[] {
  const out: Town[] = [];
  for (const r of Object.keys(QUOTA)) {
    const mine = towns
      .filter(
        (t) =>
          TOWN_KINDS.has(t.kind) &&
          !AVOID.has(t.adm) &&
          regionOf(t.code, t) === r &&
          !avoided(t.code, t) &&
          !taken.near(t, SPRAWL),
      )
      .sort((a, b) => b.people - a.people);
    const want = QUOTA[r] * 2.2;
    const per = new Map<string, number>();
    const kept: Town[] = [];
    for (const t of mine) {
      if (kept.length >= want) break;
      const key = r === 'usa' ? t.adm : t.code;
      const most = r === 'usa' ? 16 : Math.ceil(want * (SHARE[t.code] ?? 0.15) * 1.3);
      if ((per.get(key) ?? 0) >= most) continue;
      if (kept.some((o) => Math.abs(o.lat - t.lat) < 0.3 && distanceKm(o, t) < SPRAWL)) continue;
      per.set(key, (per.get(key) ?? 0) + 1);
      kept.push(t);
    }
    out.push(...kept);
  }
  return out;
}

async function findTowns(towns: Town[], atlas: Atlas): Promise<Spot[]> {
  const found = (
    await pool(chunks(towns, 400), 3, (c) =>
      sparql(
        `SELECT ?g ?x ?l ?t WHERE { VALUES ?g { ${c.map((t) => `"${t.geo}"`).join(' ')} } ?x wdt:P1566 ?g; wikibase:sitelinks ?l. ${EN} }`,
      ),
    )
  ).flat();
  const best = new Map<string, { q: string; title: string; links: number }>();
  for (const f of found) {
    const had = best.get(f.g);
    const l = Number(f.l);
    if (!had || l > had.links || (l === had.links && f.x < had.q))
      best.set(f.g, { q: f.x, title: f.t, links: l });
  }
  // Many cities carry no GeoNames id. Find those by name, kept only where the coordinates agree.
  const guesses = new Map<Town, string[]>();
  for (const t of towns) {
    if (best.has(t.geo)) continue;
    const home = t.code === 'US' ? atlas.provinces.get(t.adm) : atlas.countries.get(t.code)!.name;
    guesses.set(t, [t.name, `${t.name}, ${home}`, `${t.name} (${home})`]);
  }
  const pages = await articles([...guesses.values()].flat());
  for (const [t, list] of guesses)
    for (const g of list) {
      const pg = pages.get(g);
      if (pg?.at && distanceKm(t, { lat: pg.at[0], lon: pg.at[1] }) <= 10) {
        best.set(t.geo, { q: pg.id, title: pg.title, links: 0 });
        break;
      }
    }
  return towns.flatMap((t) => {
    const b = best.get(t.geo);
    if (!b) return [];
    return [
      {
        ...b,
        name: cleanName(b.title, true),
        lat: t.lat,
        lon: t.lon,
        region: regionOf(t.code, t)!,
        code: t.code,
        adm: t.adm,
        fame: 0,
        town: t,
      },
    ];
  });
}

async function findLandmarks(atlas: Atlas, towns: Town[], taken: Taken) {
  const kindOf = new Map<string, Kind>();
  const lists = await pool(KINDS, 2, ofKind);
  lists.forEach((l, i) => {
    for (const q of l) if (!kindOf.has(q)) kindOf.set(q, KINDS[i]);
  });
  const heritage = new Set(
    (
      await sparql(
        `SELECT DISTINCT ?x WHERE { ?x wdt:P1435 wd:Q9259; wikibase:sitelinks ?l. FILTER(?l >= ${HERITAGE.links}) }`,
      )
    ).map((r) => r.x),
  );
  for (const q of heritage) if (!kindOf.has(q)) kindOf.set(q, HERITAGE);

  const byGeo = new Map([...atlas.countries.values()].map((c) => [c.geo, c.code]));
  const codeOf = new Map<string, string>();
  for (const r of await sparql(
    'SELECT ?n ?k ?g WHERE { ?n wdt:P297 ?k. OPTIONAL { ?n wdt:P1566 ?g } }',
  ))
    if (atlas.countries.has(r.k) && (!r.g || byGeo.get(r.g) === r.k)) codeOf.set(r.n, r.k);

  const all = [...kindOf.keys()].filter((q) => !taken.qs.has(q)).sort();
  const found = await batched(
    all,
    (v) =>
      `SELECT ?x ?l ?t (SAMPLE(?c) AS ?p) (GROUP_CONCAT(DISTINCT ?n; separator=" ") AS ?ns) WHERE { ${v} ?x wdt:P625 ?c; wikibase:sitelinks ?l. ${EN} OPTIONAL { ?x wdt:P17 ?n } FILTER NOT EXISTS { ?x wdt:P576 [] } } GROUP BY ?x ?l ?t`,
  );
  const states = (await naturalEarth('admin_1_states_provinces')).filter((f) =>
    ['USA', 'AUS', 'IND', 'CHN', 'BRA'].includes(f.properties.adm0_a3),
  );
  const lands = await naturalEarth('admin_0_countries');
  const admByName = new Map<string, string>();
  for (const [k, v] of atlas.provinces) admByName.set(`${k.slice(0, 2)}:${slug(v)}`, k);

  const out: Spot[] = [];
  for (const f of found) {
    const p = point(f.p);
    if (!p || !Object.keys(BOUNDS).some((r) => within(r, p))) continue;
    const ns = (f.ns ?? '')
      .split(' ')
      .filter(Boolean)
      .map((n) => n.split('/').pop()!);
    let codes = ns.map((n) => codeOf.get(n));
    if (!codes.length || codes.some((c) => !c)) continue;
    codes = [...new Set(codes.map((c) => territory(c!, p)))];
    if (codes.length > 2) continue;
    const kind = kindOf.get(f.x)!;
    if (codes.length === 2 && !['peak', 'drop'].includes(kind.how)) continue;
    const regions = codes.map((c) => regionOf(c!, p));
    if (!regions[0] || regions.some((r) => r !== regions[0])) continue;
    if (taken.near(p, APART)) continue;
    const close = nearest(towns, p)!;
    const code = codes.includes(close.code) ? close.code : codes[0]!;
    const also = codes.find((c) => c !== code);
    const local = nearest(towns, p, code);
    let adm = local?.adm;
    if (BY_PROVINCE.has(code) && code !== 'GB') {
      const st = states.find((s) => s.properties.iso_a2 === code && holds(s.geometry, p));
      const hit =
        st &&
        admByName.get(
          `${code}:${slug(STATE_NAMES[st.properties.name] ?? st.properties.name ?? '')}`,
        );
      adm =
        hit || (local && distanceKm(local, p) < (code === 'US' ? 150 : 15) ? local.adm : undefined);
      if (adm && TINY.has(adm)) adm = undefined;
    }
    if ((adm && AVOID.has(adm)) || codes.some((c) => avoided(c!, p))) continue;
    if (elsewhere(lands, codes as string[], p)) continue;
    out.push({
      q: f.x,
      title: f.t,
      name: cleanName(f.t),
      ...p,
      region: regions[0],
      code,
      adm,
      also,
      links: Number(f.l),
      fame: 0,
      kind,
    });
  }
  return { spots: out, heritage };
}

const STATE_NAMES: Record<string, string> = {
  'Inner Mongol': 'Inner Mongolia',
  Xizang: 'Tibet',
  'Distrito Federal': 'Federal District',
};

/** Keeps the best covered landmarks of each map. */
function shortlist(spots: Spot[]): Spot[] {
  const out: Spot[] = [];
  for (const r of Object.keys(QUOTA)) {
    const want = QUOTA[r] * 3;
    const per = new Map<string, number>();
    let n = 0;
    for (const s of spots
      .filter((s) => s.region === r)
      .sort((a, b) => b.links - a.links || (a.q < b.q ? -1 : 1))) {
      if (n >= want) break;
      const k = `${s.code}`;
      const kk = `kind:${s.kind!.id}`;
      if ((per.get(k) ?? 0) >= want * (SHARE[s.code] ?? 0.15) * 1.5) continue;
      if ((per.get(kk) ?? 0) >= want * (s.kind!.most ?? 0.1) * 1.6) continue;
      per.set(k, (per.get(k) ?? 0) + 1);
      per.set(kk, (per.get(kk) ?? 0) + 1);
      out.push(s);
      n++;
    }
  }
  return out;
}

/** Elevation and height in meters and area in square kilometers. */
async function sizes(list: string[]) {
  const out = new Map<string, number>();
  const found = await batched(
    list,
    (v) => `SELECT ?x ?k (MAX(?v) AS ?n) WHERE { ${v}
    VALUES (?k ?p ?q) { ("e" p:P2044 psn:P2044) ("h" p:P2048 psn:P2048) ("a" p:P2046 psn:P2046) }
    ?x ?p ?s. ?s a wikibase:BestRank; ?q ?m. ?m wikibase:quantityAmount ?v. } GROUP BY ?x ?k`,
    200,
  );
  for (const r of found) out.set(r.k + r.x, Number(r.n) / (r.k === 'a' ? 1e6 : 1));
  return out;
}

/** New places for future batches, clear of those in `taken`. */
export async function gatherPlaces(taken: Fact[], day: string): Promise<Fact[]> {
  const { countries, provinces, towns } = await geonames();
  const atlas: Atlas = { countries, provinces };

  const bigs = towns.filter((t) => t.people >= 1e6 && TOWN_KINDS.has(t.kind));
  const kept = new Taken();
  for (const f of taken) {
    if (f.kind !== 'place' || !Array.isArray(f.value)) continue;
    const p = at(f);
    // Landmarks inside a big city would only repeat the city.
    const big = bigs.some((t) => Math.abs(t.lat - p.lat) < 0.3 && distanceKm(t, p) < 20);
    kept.add(p, f.subject, f.set, big ? SPRAWL : 0);
    for (const s of [f.id, f.url ?? '', String(f.more?.wikidata ?? '')]) {
      const q = /\b(Q\d+)$/.exec(s);
      if (q) kept.qs.add(q[1]);
    }
  }

  const cities = await findTowns(pickTowns(towns, kept), atlas);
  console.log(`${cities.length} cities`);
  const { spots, heritage } = await findLandmarks(atlas, towns, kept);
  console.log(`${spots.length} landmarks`);

  const fit = (s: Spot) =>
    !!s.name &&
    !kept.qs.has(s.q) &&
    !SKIP.has(s.title) &&
    !SKIP.has(s.name) &&
    !excluded(s.title) &&
    !contested(s.title, s.town?.name, provinces.get(s.adm ?? '')) &&
    !kept.alike(s, s.name, s.region);
  const seenQ = new Set<string>();
  const pool0 = [...cities.filter(fit), ...shortlist(spots.filter(fit))].filter(
    (s) => !seenQ.has(s.q) && !!seenQ.add(s.q),
  );

  const about = await described(pool0.map((s) => s.q));
  const pool1 = pool0.filter((s) => {
    const d = about.get(s.q) ?? '';
    if (excluded(s.title, d) || contested(d)) return false;
    if (s.town) return !SUBURB.test(d);
    if (
      /\b(Islands|Isles|Islas|Ilhas|Archipelago|Keys|Cays)\b/.test(s.name) &&
      s.kind!.id !== 'park'
    )
      return false;
    const k = s.kind!;
    if (GRIM.test(d) || GRIM.test(s.name)) return false;
    if (k.is && !k.is.test(`${s.name} ${d}`)) return false;
    if (
      /\b(mountain range|range of mountains|archipelago|island group|group of islands|chain of islands|island chain|massif|peninsula|mound)\b/i.test(
        d,
      ) &&
      k.id !== 'park'
    )
      return false;
    const own = slug(countries.get(s.code)!.name);
    if (own === slug(s.name) || (k.id === 'island' && own.includes(slug(s.name)))) return false;
    return !(k === HERITAGE && (WIDE.test(d) || !tidy(d)));
  });
  console.log(`${pool1.length} after reading descriptions`);
  const seen = await views(pool1.map((s) => s.title));
  for (const s of pool1) s.fame = seen.get(s.title) ?? 0;
  const ranked = pool1
    .filter((s) => s.fame >= (s.region === 'oceania' ? 0.3 : 0.6))
    .sort((a, b) => b.fame - a.fame || (a.q < b.q ? -1 : 1));
  console.log(`${ranked.length} read often enough`);
  const pages = await articles(ranked.map((s) => s.title));
  const sure = ranked.filter((s) => {
    const pg = pages.get(s.title);
    if (!pg?.at || pg.id !== s.q) return false;
    return distanceKm(s, { lat: pg.at[0], lon: pg.at[1] }) <= (s.kind?.slack ?? 10);
  });
  console.log(`${sure.length} confirmed of ${pool0.length}`);

  const marks = sure.filter((s) => s.kind);
  const of = (...hows: string[]) => marks.filter((s) => hows.includes(s.kind!.how)).map((s) => s.q);
  const sized = await sizes(of('peak', 'drop', 'area', 'park'));
  const listed = await when(
    marks.filter((s) => heritage.has(s.q)).map((s) => s.q),
    'P1435',
    ['Q9259'],
    'P580',
  );

  // GeoNames counts are sometimes stale or cover a whole district.
  const census = new Map<string, number>();
  for (const c of await batched(
    sure.filter((s) => s.town).map((s) => s.q),
    (v) => `SELECT ?x (MAX(?n) AS ?c) WHERE { ${v} ?x wdt:P1082 ?n } GROUP BY ?x`,
  ))
    census.set(c.x, Number(c.c));

  const say = (s: Spot, name: string): string => {
    if (s.town) {
      const ratio = s.town.people / (census.get(s.q) ?? 0);
      return cityFact(atlas, s.town, name, ratio > 0.75 && ratio < 1.33);
    }
    const where = s.also
      ? `on the border of ${the(s.code, countries.get(s.code)!.name)} and ${the(s.also, countries.get(s.also)!.name)}`
      : place(atlas, s.code, s, s.adm);
    const w =
      s.kind!.id === 'island'
        ? where
            .replace(
              /^on (Sardinia|Sicily|Corsica|Hokkaido|Kyushu|Shikoku|Bali|Java|Borneo|Sulawesi|Sumatra), /,
              'in ',
            )
            .replace(/^on New Zealand's .*/, 'in New Zealand')
            .replace(/^on the .*, Mexico$/, 'in Mexico')
        : where;
    const km = sized.get(`a${s.q}`) ?? 0;
    // Too broad for one pin.
    if (['area', 'park'].includes(s.kind!.how) && km > (s.kind!.how === 'area' ? 12_000 : 40_000))
      return '';
    const y = listed.get(s.q)?.[0]?.year;
    return landmarkFact(s.kind!, {
      name,
      about: about.get(s.q) ?? '',
      where: w,
      height: sized.get(`e${s.q}`),
      tall: sized.get(`h${s.q}`),
      area: sized.get(`a${s.q}`),
      listed: y && y >= 1978 && y <= 2026 ? y : undefined,
    });
  };

  const out: Fact[] = [];
  for (const r of Object.keys(QUOTA)) {
    const mine = sure.filter((s) => s.region === r);
    const per = new Map<string, number>();
    const got: Fact[] = [];
    const count = (k: string) => per.get(k) ?? 0;
    const marksWanted = Math.round(QUOTA[r] * LANDMARKS);
    const take = (s: Spot, loose: number) => {
      const ck = `c:${r === 'usa' ? s.adm : s.code}`;
      const kk = `k:${s.kind?.id}`;
      const cap1 = r === 'usa' ? 14 : Math.ceil(QUOTA[r] * (SHARE[s.code] ?? 0.15));
      if (count(ck) >= cap1 * loose) return;
      if (s.kind && count(kk) >= Math.ceil(marksWanted * (s.kind.most ?? 0.1)) * loose) return;
      const gap = s.town
        ? SPRAWL
        : ['park', 'reserve', 'lake', 'island'].includes(s.kind!.id)
          ? 25
          : APART;
      if (kept.qs.has(s.q) || kept.near(s, gap) || kept.alike(s, s.name, r)) return;
      const country = countries.get(s.code)!.name;
      const home = s.also
        ? `${country} and ${countries.get(s.also)!.name}`
        : r === 'usa'
          ? s.adm === 'US.DC'
            ? ''
            : (provinces.get(s.adm ?? '') ?? '')
          : country;
      let name = s.name;
      if (
        kept.names.has(slug(name)) ||
        (s.town && PLAIN.has(name) && (s.title !== name || WORDY.has(name)))
      ) {
        // A namesake elsewhere keeps its country or state.
        if (!home || s.also || (s.kind && !s.title.includes(','))) return;
        name = `${name}, ${home}`;
        if (name.length > 40 || kept.names.has(slug(name))) return;
      }
      const text = say(s, s.name);
      if (!text || text.length > 120 || excluded(name, text)) return;
      const shown = r !== 'usa' ? whereFor(name, home) : home || undefined;
      const more: Record<string, string | number> = { type: s.kind?.id ?? 'city', country };
      if (shown && !name.includes(', ')) more.where = shown;
      if (s.town) more.wikidata = s.q;
      kept.add(s, name, r, s.town ? SPRAWL : 0);
      kept.qs.add(s.q);
      per.set(ck, count(ck) + 1);
      per.set(kk, count(kk) + 1);
      got.push(
        fact({
          id: `place:${s.q}`,
          kind: 'place',
          subject: name,
          set: r,
          topic: 'Geography',
          value: [round(s.lat), round(s.lon)],
          more,
          fame: Math.round(s.fame * 10) / 10,
          source: s.town ? 'geonames' : 'wikidata',
          url: s.town ? `https://www.geonames.org/${s.town.geo}` : wikidataUrl(s.q),
          confirm: wikipediaUrl(pages.get(s.title)!.title),
          checked: day,
          level: 2,
          text: { fact: text },
        }),
      );
    };
    for (const s of mine) if (s.kind && got.length < marksWanted) take(s, 1);
    for (const s of mine) if (s.town && got.length < QUOTA[r]) take(s, 1);
    for (const loose of [1, 1.3]) for (const s of mine) if (got.length < QUOTA[r]) take(s, loose);
    console.log(`${r}: ${got.length} of ${mine.length}`);
    // Cities draw more readers than landmarks, so each is graded among its own.
    for (const src of ['geonames', 'wikidata']) grade(got.filter((f) => f.source === src));
    out.push(...got.sort((a, b) => a.level - b.level || b.fame! - a.fame!));
  }
  return out;
}
