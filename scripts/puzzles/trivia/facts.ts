// Reviewed facts for the trivia games. Reads the snapshot written by
// `pnpm puzzles trivia-facts` and corrects what the open data gets wrong or
// leaves unclear. A fact in `maybe` is arguable: games accept it either way.
import { readFileSync } from 'node:fs';
import { HERE } from './source';

const raw = JSON.parse(readFileSync(`${HERE}/facts.json`, 'utf8'));
const set = (s: string) => new Set(s.trim().split(/\s+/));
const pairs = (s: string): Record<string, string> =>
  Object.fromEntries(
    s
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => x.split('=') as [string, string]),
  );

export interface Country {
  id: string;
  name: string;
  /** Name and aliases for `matchTyped`. */
  entry: string;
  continent: string;
  region: string;
  at: [number, number];
  area: number;
  population: number;
  year: number;
  capital: string;
  /** Other accepted capitals. */
  capitals: string[];
  near: string[];
  /** 3 is widely known, 1 is obscure. */
  fame: number;
  tags: Set<string>;
  maybe: Set<string>;
}

const NAMES = pairs(
  'USA=United States; CHN=China; COD=DR Congo; COG=Republic of the Congo; GMB=Gambia; BHS=Bahamas; FSM=Micronesia; CZE=Czechia; TLS=Timor-Leste',
);
const ALIASES = pairs(`
USA=USA|US|United States of America|America; GBR=UK|Britain|Great Britain|England;
ARE=UAE|Emirates; COD=DRC|Democratic Republic of the Congo|Democratic Republic of Congo|Congo Kinshasa|Congo DRC|Zaire;
COG=Republic of Congo|Congo Brazzaville|Congo Republic; CZE=Czech Republic;
CIV=Cote d'Ivoire; TLS=East Timor; MMR=Burma; SWZ=Swaziland; CPV=Cabo Verde; MKD=Macedonia;
TUR=Turkiye; NLD=Holland; VAT=Vatican|Holy See; BIH=Bosnia|Herzegovina; PNG=PNG;
CAF=CAR|Central Africa; DOM=Dominican Rep; TTO=Trinidad; ATG=Antigua; KNA=Saint Kitts;
VCT=Saint Vincent; STP=Sao Tome; BFA=Burkina; SAU=Saudi|KSA; KOR=Republic of Korea;
PRK=DPRK; RUS=Russian Federation; IRN=Persia; LAO=Lao; FSM=Federated States of Micronesia;
SLB=Solomons; MHL=Marshalls; LKA=Ceylon; THA=Siam; GNQ=Eq Guinea; ZAF=RSA; NZL=NZ;
BRN=Brunei Darussalam; KGZ=Kirghizia; BLR=Byelorussia; MDA=Moldavia; CHN=PRC|Peoples Republic of China;
VNM=Viet Nam; GMB=The Gambia; BHS=The Bahamas; COM=Comoro Islands`);

const AREA: Record<string, number> = {
  AUS: 7692024,
  BIH: 51197,
  FIN: 338455,
  DEU: 357600,
  LVA: 64589,
  LSO: 30355,
  MAR: 446550,
  NLD: 41850,
  NOR: 323802,
  PHL: 300000,
  RUS: 17098246,
  SDS: 644329,
  SWE: 450295,
  VAT: 0.44,
  YEM: 527968,
  SAU: 2149690,
  ETH: 1104300,
  ECU: 283561,
  NIC: 130370,
  SLB: 28896,
  COM: 1862,
};

const CAPITALS = pairs(`
BOL=Sucre|La Paz; ZAF=Pretoria|Cape Town|Bloemfontein; LKA=Sri Jayawardenepura Kotte|Colombo|Kotte;
SWZ=Mbabane|Lobamba; YEM=Sanaa|Aden; NRU=Yaren; ATG=Saint John's; GRD=Saint George's;
TON=Nuku'alofa; USA=Washington, D.C.|Washington|Washington DC; CIV=Yamoussoukro|Abidjan;
TZA=Dodoma|Dar es Salaam; BEN=Porto-Novo|Cotonou; MYS=Kuala Lumpur|Putrajaya; NLD=Amsterdam|The Hague;
GNQ=Ciudad de la Paz|Malabo; BDI=Gitega|Bujumbura; IDN=Jakarta|Nusantara; KIR=South Tarawa|Tarawa;
UKR=Kyiv|Kiev; EGY=Cairo|New Capital|New Administrative Capital; IND=New Delhi|Delhi; KAZ=Astana|Nur-Sultan; MNG=Ulaanbaatar|Ulan Bator;
MMR=Naypyidaw|Nay Pyi Taw|Naypyitaw; CHN=Beijing|Peking; MDA=Chișinău|Kishinev; GEO=Tbilisi|Tiflis;
KGZ=Bishkek|Pishpek; LUX=Luxembourg|Luxembourg City; SMR=San Marino|City of San Marino;
DJI=Djibouti|Djibouti City; MCO=Monaco|Monaco City; SGP=Singapore|Singapore City;
KWT=Kuwait City|Kuwait; GTM=Guatemala City|Guatemala; PAN=Panama City|Panama; MEX=Mexico City|Mexico;
BRN=Bandar Seri Begawan|Bandar; TTO=Port of Spain|Port-of-Spain; VNM=Hanoi|Ha Noi`);

const LANDLOCKED =
  set(`AFG AND ARM AUT AZE BLR BTN BOL BWA BFA BDI CAF TCD CZE SWZ ETH HUN KAZ KGZ LAO
LSO LIE LUX MWI MLI MDA MNG NPL NER MKD PRY RWA SMR SRB SVK SDS CHE TJK TKM UGA UZB VAT ZMB ZWE`);
const ISLANDS = set(`ATG AUS BHS BHR BRB CPV COM CUB CYP DMA DOM FJI GRD HTI ISL IDN IRL JAM JPN KIR
MDG MDV MLT MHL MUS FSM NRU NZL PLW PNG PHL KNA LCA VCT WSM STP SYC SGP SLB LKA TLS TON TTO TUV GBR VUT BRN`);
const ISLAND_MAYBE = set('AUS BRN DOM HTI IDN IRL PNG TLS');
const MONARCHY =
  set(`AND ATG AUS BHS BHR BEL BLZ BTN BRN KHM CAN DNK SWZ GRD JAM JPN JOR KWT LSO LIE
LUX MYS MCO MAR NLD NZL NOR OMN PNG QAT KNA LCA VCT SAU SLB ESP SWE THA TON TUV ARE GBR VAT`);
const EU = set(`AUT BEL BGR HRV CYP CZE DNK EST FIN FRA DEU GRC HUN IRL ITA LVA LTU LUX MLT NLD POL
PRT ROU SVK SVN ESP SWE`);
const EURO = set(
  'AUT BEL BGR HRV CYP EST FIN FRA DEU GRC IRL ITA LVA LTU LUX MLT NLD PRT SVK SVN ESP',
);
const EURO_MAYBE = set('AND MCO SMR VAT MNE');
const LEFT =
  set(`ATG AUS BHS BGD BRB BTN BWA BRN CYP DMA SWZ FJI GRD GUY IND IDN IRL JAM JPN KEN KIR
LSO MWI MYS MDV MLT MUS MOZ NAM NRU NPL NZL PAK PNG KNA LCA VCT WSM SYC SGP SLB ZAF LKA SUR TZA THA
TLS TON TTO TUV UGA GBR ZMB ZWE`);
const LANG: Record<string, [string, string]> = {
  spanish: [
    'ARG BOL CHL COL CRI CUB DOM ECU SLV GNQ GTM HND MEX NIC PAN PRY PER ESP URY VEN',
    'AND BLZ USA PHL',
  ],
  french: [
    'BEL BEN BDI CMR CAN CAF TCD COM COD COG DJI GNQ FRA GAB GIN HTI CIV LUX MDG MCO RWA SEN SYC CHE TGO VUT',
    'BFA MLI NER MRT MUS DZA MAR TUN LBN AND',
  ],
  english: [
    `ATG AUS BHS BRB BLZ BWA BDI CMR CAN DMA SWZ FJI GMB GHA GRD GUY IND IRL JAM KEN KIR LSO LBR MWI MLT
    MHL FSM NAM NRU NZL NGA PAK PLW PNG PHL RWA KNA LCA VCT WSM SYC SLE SGP SLB ZAF SDS SDN TZA TON TTO
    TUV UGA GBR USA VUT ZMB ZWE`,
    'MUS ERI BRN MYS LKA NLD SWE NOR DNK ISR CYP ETH ARE',
  ],
  arabic: [
    'DZA BHR COM TCD DJI EGY IRQ JOR KWT LBN LBY MRT MAR OMN QAT SAU SOM SDN SYR TUN ARE YEM',
    'ERI ISR MLI',
  ],
  portuguese: ['AGO BRA CPV GNB GNQ MOZ PRT STP TLS', ''],
  german: ['AUT BEL DEU LIE LUX CHE', 'NAM ITA'],
};
const GROUPS: Record<string, [string, string]> = {
  equator: ['ECU COL BRA STP GAB COG COD UGA KEN SOM IDN KIR', 'MDV GNQ NRU'],
  mediterranean: [
    'ESP FRA MCO ITA MLT SVN HRV BIH MNE ALB GRC TUR CYP SYR LBN ISR EGY LBY TUN DZA MAR',
    'PRT GBR JOR',
  ],
  atlantic: [
    `ISL NOR GBR IRL FRA ESP PRT CAN USA BHS CUB DOM HTI ATG DMA BRB KNA LCA VCT GRD TTO VEN GUY SUR BRA
    URY ARG MAR MRT CPV SEN GMB GNB GIN SLE LBR CIV GHA TGO BEN NGA CMR GNQ GAB STP COG COD AGO NAM ZAF`,
    'DNK NLD BEL DEU MEX BLZ GTM HND NIC CRI PAN COL JAM SWE',
  ],
  pacific: [
    `RUS JPN KOR PRK CHN PHL IDN PNG AUS NZL CAN USA MEX GTM SLV HND NIC CRI PAN COL ECU PER CHL FJI SLB
    VUT KIR TON WSM TUV NRU MHL FSM PLW`,
    'VNM MYS BRN TLS KHM THA SGP',
  ],
  indian: [
    `ZAF MOZ TZA KEN SOM MDG COM MUS SYC MDV YEM OMN IRN PAK IND LKA BGD MMR THA MYS IDN TLS AUS`,
    'ARE SAU EGY SDN ERI DJI IRQ KWT BHR QAT SGP ISR JOR',
  ],
  sahara: ['DZA TCD EGY LBY MLI MRT MAR NER SDN TUN', 'ERI NGA SEN BFA'],
  alps: ['AUT FRA DEU ITA LIE CHE SVN MCO', ''],
  andes: ['ARG BOL CHL COL ECU PER VEN', ''],
  himalaya: ['BTN CHN IND NPL PAK', 'AFG MMR BGD'],
  danube: ['DEU AUT SVK HUN HRV SRB BGR ROU MDA UKR', ''],
  amazon: ['BRA PER COL', 'BOL ECU VEN GUY SUR'],
  nile: ['EGY SDN SDS UGA', 'ETH RWA BDI TZA KEN COD ERI'],
  worldcup: ['BRA DEU ITA ARG FRA URY GBR ESP', ''],
  olympics: [
    'GRC FRA USA GBR SWE BEL NLD DEU FIN AUS ITA JPN MEX CAN KOR ESP CHN BRA',
    'RUS CHE AUT NOR BIH',
  ],
  soviet: ['ARM AZE BLR EST GEO KAZ KGZ LVA LTU MDA RUS TJK TKM UKR UZB', ''],
  nordic: ['DNK FIN ISL NOR SWE', 'EST'],
  scandinavia: ['DNK NOR SWE', 'FIN ISL'],
  balkan: ['ALB BIH BGR GRC MNE MKD SRB HRV', 'ROU SVN TUR'],
  mideast: ['BHR CYP EGY IRN IRQ ISR JOR KWT LBN OMN QAT SAU SYR TUR ARE YEM', 'AFG'],
  caribbean: ['ATG BHS BRB CUB DMA DOM GRD HTI JAM KNA LCA VCT TTO', 'BLZ GUY SUR'],
  centralam: ['BLZ CRI SLV GTM HND NIC PAN', 'MEX'],
  caspian: ['AZE IRN KAZ RUS TKM', ''],
  blacksea: ['BGR GEO ROU RUS TUR UKR', 'MDA'],
  baltic: ['DNK EST FIN DEU LVA LTU POL RUS SWE', ''],
  redsea: ['DJI EGY ERI SAU SDN YEM', 'ISR JOR'],
  northsea: ['BEL DNK FRA DEU NLD NOR GBR', 'SWE'],
  gulfmexico: ['USA MEX CUB', ''],
  persiangulf: ['BHR IRN IRQ KWT QAT SAU ARE OMN', ''],
  arctic: ['CAN DNK FIN ISL NOR RUS SWE USA', ''],
  mekong: ['CHN MMR LAO THA KHM VNM', ''],
  rhine: ['CHE LIE AUT DEU FRA NLD', ''],
  niger: ['GIN MLI NER BEN NGA', 'BFA CIV CMR TCD'],
  zambezi: ['ZMB AGO NAM BWA ZWE MOZ', 'MWI TZA'],
  congo: ['COD COG AGO', 'CAF CMR ZMB TZA BDI RWA'],
  g7: ['CAN FRA DEU ITA JPN GBR USA', ''],
  g20: ['ARG AUS BRA CAN CHN FRA DEU IND IDN ITA JPN KOR MEX RUS SAU ZAF TUR GBR USA', 'ESP'],
  asean: ['BRN KHM IDN LAO MYS MMR PHL SGP THA VNM TLS', ''],
  commonwealth: [
    `ATG AUS BHS BGD BRB BLZ BWA BRN CMR CAN CYP DMA SWZ FJI GAB GMB GHA GRD GUY IND JAM KEN KIR LSO MWI
    MYS MDV MLT MUS MOZ NAM NRU NZL NGA PAK PNG RWA KNA LCA VCT WSM SYC SLE SGP SLB ZAF LKA TZA TGO TON
    TTO TUV UGA GBR VUT ZMB`,
    'ZWE IRL',
  ],
};
const ALSO_IN: Record<string, string> = {
  RUS: 'Asia',
  TUR: 'Europe',
  KAZ: 'Europe',
  GEO: 'Europe',
  ARM: 'Europe',
  AZE: 'Europe',
  EGY: 'Asia',
  PAN: 'South America',
  IDN: 'Oceania',
  TLS: 'Oceania',
  TTO: 'South America',
};
const CONTINENT: Record<string, string> = {
  CYP: 'Europe',
  SYC: 'Africa',
  MUS: 'Africa',
  MDV: 'Asia',
};

const FAMOUS =
  set(`USA CAN MEX BRA ARG CHL PER COL CUB JAM GBR IRL FRA ESP PRT ITA DEU NLD BEL CHE AUT
SWE NOR DNK FIN ISL POL GRC RUS UKR TUR EGY MAR NGA KEN ETH ZAF GHA CHN JPN KOR PRK IND PAK IDN THA VNM
PHL SGP IRN IRQ SAU ISR AUS NZL HUN CZE AFG NPL MNG MDG VEN`);
const KNOWN =
  set(`BOL ECU URY PRY CRI PAN GTM HND SLV NIC DOM HTI BHS BRB HRV SRB ROU BGR SVK SVN LUX
MCO EST LVA LTU BLR ALB MLT CYP BIH GEO ARM KAZ DZA TUN LBY SDN SOM TZA UGA RWA ZWE ZMB AGO CMR SEN CIV
COD MLI BGD LKA MMR MYS KHM LAO SYR LBN JOR QAT ARE KWT YEM OMN FJI BTN MDV VAT UZB AZE`);

const NEAR_ADD = [['BWA', 'ZMB']];
const NEAR_MAYBE = [
  ['FRA', 'BRA'],
  ['FRA', 'SUR'],
  ['FRA', 'NLD'],
  ['ESP', 'MAR'],
  ['GBR', 'ESP'],
  ['GBR', 'CYP'],
  ['DNK', 'CAN'],
  ['SRB', 'ALB'],
  ['MAR', 'MRT'],
  ['NGA', 'TCD'],
  ['IND', 'AFG'],
];

export const countries: Country[] = raw.countries.map((c: any): Country => {
  const id: string = c.id;
  const name = NAMES[id] ?? c.name;
  const continent = CONTINENT[id] ?? c.continent;
  const [capital, ...capitals] = (CAPITALS[id] ?? c.capital.join('|')).split('|');
  const tags = new Set<string>([continent]);
  const maybe = new Set<string>();
  if (ALSO_IN[id]) maybe.add(ALSO_IN[id]);
  if (id === 'CYP') maybe.add('Asia');
  const tag = (t: string, yes: Set<string>, perhaps?: Set<string>) => {
    if (perhaps?.has(id)) maybe.add(t);
    else if (yes.has(id)) tags.add(t);
  };
  tag('landlocked', LANDLOCKED);
  tag('island', ISLANDS, ISLAND_MAYBE);
  tag('monarchy', MONARCHY);
  tag('eu', EU);
  tag('euro', EURO, EURO_MAYBE);
  tag('left', LEFT);
  for (const [t, [yes, perhaps]] of Object.entries({ ...LANG, ...GROUPS }))
    tag(t, set(yes), set(perhaps));
  let near: string[] = c.near.slice();
  for (const [a, b] of NEAR_ADD) {
    if (a === id && !near.includes(b)) near.push(b);
    if (b === id && !near.includes(a)) near.push(a);
  }
  for (const [a, b] of NEAR_MAYBE) {
    const o = a === id ? b : b === id ? a : '';
    if (!o) continue;
    near = near.filter((n) => n !== o);
    maybe.add(`near:${o}`);
  }
  return {
    id,
    name,
    entry: ALIASES[id] ? `${name}|${ALIASES[id]}` : name,
    continent,
    region: c.region,
    at: c.at,
    area: AREA[id] ?? c.area[0],
    population: id === 'VAT' ? 800 : c.population,
    year: c.year,
    capital,
    capitals,
    near: near.sort(),
    fame: FAMOUS.has(id) ? 3 : KNOWN.has(id) ? 2 : 1,
    tags,
    maybe,
  };
});
export const country = (id: string) => {
  const c = countries.find((x) => x.id === id);
  if (!c) throw new Error(`No country ${id}`);
  return c;
};
export const tagged = (t: string) => countries.filter((c) => c.tags.has(t));
export const perhaps = (t: string) => countries.filter((c) => c.maybe.has(t));

// Check that every code above names a country.
for (const s of [LANDLOCKED, ISLANDS, MONARCHY, EU, EURO, LEFT, FAMOUS, KNOWN])
  for (const id of s) country(id);
for (const [a, b] of Object.values({ ...LANG, ...GROUPS }))
  for (const id of set(`${a} ${b}`)) if (id) country(id);

export interface State {
  id: string;
  name: string;
  entry: string;
  region: string;
  at: [number, number];
  area: number;
  population: number;
  capital: string;
  joined: string;
  near: string[];
  fame: number;
  tags: Set<string>;
  maybe: Set<string>;
}

const US: Record<string, [string, string]> = {
  atlantic: ['ME NH MA RI CT NY NJ DE MD VA NC SC GA FL', 'PA VT'],
  pacific: ['CA OR WA AK HI', ''],
  gulf: ['TX LA MS AL FL', ''],
  lakes: ['MN WI IL IN MI OH PA NY', ''],
  canada: ['WA ID MT ND MN MI OH PA NY VT NH ME AK', ''],
  mexico: ['CA AZ NM TX', ''],
  mississippi: ['MN WI IA IL MO KY TN AR MS LA', ''],
  colony: ['NH MA RI CT NY NJ PA DE MD VA NC SC GA', 'ME VT WV'],
  newengland: ['ME NH VT MA RI CT', ''],
  rockies: ['MT ID WY CO NM UT', 'AZ NV'],
  plains: ['ND SD NE KS OK TX MT WY CO NM', 'IA MN MO'],
  fourcorners: ['AZ CO NM UT', ''],
  colorado: ['CO UT AZ NV CA', 'WY NM'],
  missouri: ['MT ND SD NE IA KS MO', ''],
  ohio: ['PA OH WV KY IN IL', ''],
};
const US_NEAR_MAYBE = [
  ['IL', 'MI'],
  ['MI', 'MN'],
  ['DE', 'NJ'],
  ['NY', 'RI'],
  ['AZ', 'CO'],
  ['NM', 'UT'],
];
const US_FAMOUS = set('CA TX FL NY WA IL GA AZ CO NV HI AK OH PA MA MI NJ LA TN OR');
const US_KNOWN = set('VA NC SC KY AL IN MO WI MN UT NM OK KS IA MD CT ME ID MT');

export const states: State[] = raw.states.map((s: any): State => {
  const id: string = s.id;
  const tags = new Set<string>([s.region]);
  const maybe = new Set<string>();
  if (id === 'MD' || id === 'DE') maybe.add('Northeast');
  if (id === 'OK' || id === 'TX') maybe.add('West');
  if (id === 'MO' || id === 'KY' || id === 'WV')
    maybe.add(s.region === 'South' ? 'Midwest' : 'South');
  for (const [t, [a, b]] of Object.entries(US)) {
    if (set(a).has(id)) tags.add(t);
    if (set(b).has(id)) maybe.add(t);
  }
  let near: string[] = s.near.slice();
  for (const [a, b] of US_NEAR_MAYBE) {
    const o = a === id ? b : b === id ? a : '';
    if (!o) continue;
    near = near.filter((n) => n !== o);
    maybe.add(`near:${o}`);
  }
  return {
    id,
    name: s.name,
    entry: id === 'WA' ? 'Washington|Washington State' : s.name,
    region: s.region,
    at: s.at,
    area: Math.max(...s.area),
    population: s.population,
    capital: s.capital[0],
    joined: s.joined[s.joined.length - 1],
    near,
    fame: US_FAMOUS.has(id) ? 3 : US_KNOWN.has(id) ? 2 : 1,
    tags,
    maybe,
  };
});
export const state = (id: string) => {
  const s = states.find((x) => x.id === id);
  if (!s) throw new Error(`No state ${id}`);
  return s;
};

export interface Element {
  n: number;
  name: string;
  entry: string;
  symbol: string;
  period: number;
  /** Column 1 to 18, or 0 for the f-block. */
  group: number;
  fame: number;
  tags: Set<string>;
  maybe: Set<string>;
}

const EL_NAMES: Record<string, string> = { aluminium: 'Aluminum', caesium: 'Cesium' };
const EL_ALSO: Record<string, string> = {
  Aluminum: 'Aluminium',
  Cesium: 'Caesium',
  Sulfur: 'Sulphur',
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const EL: Record<string, [number[], number[]]> = {
  gas: [[1, 2, 7, 8, 9, 10, 17, 18, 36, 54, 86], [118]],
  liquid: [
    [35, 80],
    [31, 55, 87, 112],
  ],
  noble: [[2, 10, 18, 36, 54, 86], [118]],
  halogen: [[9, 17, 35, 53, 85], [117]],
  alkali: [[3, 11, 19, 37, 55, 87], []],
  alkaline: [[4, 12, 20, 38, 56, 88], []],
  transition: [
    [...range(21, 30), ...range(39, 48), ...range(72, 80)],
    [57, 71, 89, 103, ...range(104, 112)],
  ],
  metalloid: [
    [5, 14, 32, 33, 51, 52],
    [84, 85, 34, 13],
  ],
  nonmetal: [
    [1, 2, 6, 7, 8, 9, 10, 15, 16, 17, 18, 34, 35, 36, 53, 54, 86],
    [5, 14, 32, 33, 51, 52, 85],
  ],
  radioactive: [[43, 61, ...range(84, 118)], [83]],
  synthetic: [range(95, 118), [43, 61, 85, 93, 94]],
  ancient: [
    [6, 16, 26, 29, 47, 50, 79, 80, 82],
    [30, 33, 51, 83, 78],
  ],
  person: [
    [64, 96, 99, 100, 101, 102, 103, 104, 106, 107, 109, 111, 112, 114, 118],
    [62, 105, 31, 23, 41, 61, 73, 90],
  ],
  place: [
    [
      21, 29, 31, 32, 38, 39, 44, 63, 65, 67, 68, 70, 71, 72, 75, 84, 87, 95, 97, 98, 105, 108, 110,
      113, 115, 116, 117,
    ],
    [12, 25, 30, 49, 66, 69, 4, 114],
  ],
  sky: [
    [34, 52, 80, 92, 93, 94],
    [2, 46, 58],
  ],
  myth: [
    [22, 23, 41, 61, 73, 90],
    [27, 28, 77, 80, 46, 2, 92, 93, 94, 58],
  ],
  latin: [[11, 19, 26, 29, 47, 50, 51, 74, 79, 80, 82], []],
  davy: [
    [11, 19, 20, 38, 56],
    [5, 12, 13, 17, 53],
  ],
  ramsay: [
    [10, 18, 36, 54],
    [2, 86],
  ],
  curie: [[84, 88], []],
};

function place(n: number): [number, number] {
  const ends = [2, 10, 18, 36, 54, 86, 118];
  const period = ends.findIndex((e) => n <= e) + 1;
  const i = n - (ends[period - 2] ?? 0);
  if (period === 1) return [1, n === 1 ? 1 : 18];
  if (period <= 3) return [period, i <= 2 ? i : i + 10];
  if (period <= 5) return [period, i];
  if (i <= 2) return [period, i];
  if (i <= 17) return [period, 0];
  return [period, i - 14];
}

const EL_FAMOUS = set(
  `1 2 3 6 7 8 9 10 11 12 13 14 15 16 17 19 20 22 26 28 29 30 47 50 53 78 79 80 82 92 94`,
);
const EL_KNOWN = set(`4 5 18 24 25 27 33 35 36 38 54 55 56 74 83 86 88 46 77 99 98`);

export const elements: Element[] = raw.elements.map((e: any): Element => {
  const n: number = e.n;
  const name = EL_NAMES[e.name] ?? e.name[0].toUpperCase() + e.name.slice(1);
  const [period, group] = place(n);
  const tags = new Set<string>();
  const maybe = new Set<string>();
  for (const [t, [a, b]] of Object.entries(EL)) {
    if (a.includes(n)) tags.add(t);
    if (b.includes(n)) maybe.add(t);
  }
  if (n >= 57 && n <= 71) tags.add('lanthanide');
  if (n >= 89 && n <= 103) tags.add('actinide');
  return {
    n,
    name,
    entry: EL_ALSO[name] ? `${name}|${EL_ALSO[name]}` : name,
    symbol: e.symbol,
    period,
    group,
    fame: EL_FAMOUS.has(String(n)) ? 3 : EL_KNOWN.has(String(n)) ? 2 : 1,
    tags,
    maybe,
  };
});
