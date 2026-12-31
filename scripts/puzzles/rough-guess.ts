// Builds the daily sets of Rough Guess. Questions combine figures from the
// fact bank with templates, and each keeps its working and its source.
// Country figures come from the World Bank's World Development Indicators (CC BY 4.0).
import { type Question, ROUNDS, readQuestions, show } from '../../games/rough-guess/numbers';
import { type Fact, readCollection, slug, today, writeCollection } from './facts/bank';
import { keepPlaces, readDealt } from './facts/dealt';
import { creditFor, fetchCountries, storedFigures, COUNTRY_YEAR as YEAR } from './facts/figures';
import { agrees } from './facts/working';
import { dayKey, seeded, WRITE, writeData } from './trivia/wiki';

interface Made extends Question {
  family: string;
  /** Things named, so one day doesn't ask about the same thing twice. */
  about: string[];
}
const made: Made[] = [];
const random = await seeded('rough-guess');

const sig = (n: number) => Number(n.toPrecision(3));
/** A figure in working, exact when short. */
const f = (n: number) => {
  if (n >= 100000) return show(n);
  if (n < 1e6 && Number.isInteger(n)) return n.toLocaleString('en-US');
  if (n < 1e6)
    return Number(n.toPrecision(4)).toLocaleString('en-US', { maximumFractionDigits: 6 });
  return show(n);
};
/** A rounded figure in working. */
const r = (n: number, digits = 3) => f(Number(n.toPrecision(digits)));
/** Possessive form. */
const of = (s: string) => (s.endsWith('s') ? `${s}'` : `${s}'s`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// Facts read since the last question was made become the next one's credit.
const figures = storedFigures();
let used: Fact[] = [];
function read<T>(fact: Fact | undefined, id: string): T {
  if (!fact) throw new Error(`No fact ${id} in the bank`);
  used.push(fact);
  return fact.value as T;
}
const fig = (id: string) => read<number>(figures.get(id), id);
const at = (city: string) => read<[number, number]>(figures.get(`city-${slug(city)}`), city);
/** Figures several questions share, read afresh each time so each question credits them. */
const live = <K extends string>(defs: Record<K, () => number>): Record<K, number> =>
  Object.defineProperties(
    {} as Record<K, number>,
    Object.fromEntries(Object.entries<() => number>(defs).map(([k, get]) => [k, { get }])),
  );

/** Marks a question that needs no figure beyond what it states. */
const MATH = 'Arithmetic';
const NOW = 2026;
const LIGHT_SPEED = 299792.458;
const LIGHT_YEAR = LIGHT_SPEED * 31557600;
const GALLON = 3.78541;
const MILE = 1.609344;

function family(topic: string, name: string) {
  return (
    ask: string,
    answer: number,
    unit: string,
    steps: string[],
    about: string[] = [],
    plain?: string,
  ) => {
    if (!(answer >= 1 && answer < 1e15)) throw new Error(`Bad answer for ${ask}`);
    if (!used.length === !plain) throw new Error(`Needs facts or ${MATH}, not both: ${ask}`);
    made.push({
      ask: cap(ask),
      unit,
      answer: sig(answer),
      topic,
      steps: steps.map(cap),
      source: plain ?? creditFor(used),
      family: name,
      about,
    });
    used = [];
  };
}
const some = <T>(list: readonly T[], n: number) => random.shuffle(list).slice(0, n);

// ---------- Countries ----------

const COUNTRIES: Record<string, string> = {
  USA: 'the United States',
  CAN: 'Canada',
  MEX: 'Mexico',
  BRA: 'Brazil',
  ARG: 'Argentina',
  CHL: 'Chile',
  PER: 'Peru',
  COL: 'Colombia',
  GBR: 'the United Kingdom',
  FRA: 'France',
  DEU: 'Germany',
  ITA: 'Italy',
  ESP: 'Spain',
  PRT: 'Portugal',
  NLD: 'the Netherlands',
  CHE: 'Switzerland',
  SWE: 'Sweden',
  NOR: 'Norway',
  FIN: 'Finland',
  IRL: 'Ireland',
  POL: 'Poland',
  GRC: 'Greece',
  ISL: 'Iceland',
  TUR: 'Turkey',
  EGY: 'Egypt',
  NGA: 'Nigeria',
  KEN: 'Kenya',
  ETH: 'Ethiopia',
  ZAF: 'South Africa',
  GHA: 'Ghana',
  MAR: 'Morocco',
  IND: 'India',
  PAK: 'Pakistan',
  BGD: 'Bangladesh',
  CHN: 'China',
  JPN: 'Japan',
  KOR: 'South Korea',
  IDN: 'Indonesia',
  PHL: 'the Philippines',
  VNM: 'Vietnam',
  THA: 'Thailand',
  AUS: 'Australia',
  NZL: 'New Zealand',
  SAU: 'Saudi Arabia',
  MNG: 'Mongolia',
  NPL: 'Nepal',
  CUB: 'Cuba',
  JAM: 'Jamaica',
  DNK: 'Denmark',
  AUT: 'Austria',
};
const INDICATORS = {
  pop: 'SP.POP.TOTL',
  land: 'AG.LND.TOTL.K2',
  births: 'SP.DYN.CBRT.IN',
  forest: 'AG.LND.FRST.K2',
  power: 'EG.USE.ELEC.KH.PC',
  air: 'IS.AIR.PSGR',
  farm: 'AG.LND.ARBL.ZS',
} as const;
type Ind = keyof typeof INDICATORS;
const COUNTRY_FACTS = 'countries-2022';
let countryFacts = readCollection(COUNTRY_FACTS);
if (process.argv.includes('--refresh')) {
  const names = Object.entries(COUNTRIES).map(([id, n]) => [id, n.replace(/^the /, '')]);
  countryFacts = await fetchCountries(Object.fromEntries(names), today());
  if (WRITE) writeCollection(COUNTRY_FACTS, countryFacts);
}
const byId = new Map(countryFacts.map((x) => [x.id, x]));
type Country = Record<Ind, number> & { name: string };
const countries: Country[] = Object.entries(COUNTRIES).map(([id, name]) => {
  const c = { name } as Country;
  for (const [k, code] of Object.entries(INDICATORS)) {
    const key = `wb${YEAR}:${id}:${code}`;
    const x = byId.get(key);
    if (x) Object.defineProperty(c, k, { get: () => read<number>(x, key) });
  }
  return c;
});
const deck = random.shuffle(countries);
let dealt = 0;
/** Deals countries in turn so each appears about equally. */
function deal(n: number, need: Ind[], ok: (c: Country) => boolean = () => true): Country[] {
  const out: Country[] = [];
  for (let tries = 0; out.length < n && tries < 500; tries++) {
    const c = deck[dealt++ % deck.length];
    if (need.every((k) => c[k] > 0) && ok(c) && !out.includes(c)) out.push(c);
  }
  // Looking for candidates uses no figures.
  used = [];
  return out;
}
const popLine = (c: Country) => `${c.name} has about ${f(sig(c.pop))} people.`;

{
  let q = family('People', 'births');
  for (const c of deal(10, ['pop', 'births']))
    q(
      `How many babies are born in ${c.name} on an average day?`,
      (c.pop * c.births) / 1000 / 365,
      'babies',
      [
        popLine(c),
        `About ${f(sig(c.births))} babies are born each year per 1,000 people.`,
        `That is about ${f(sig((c.pop * c.births) / 1000))} a year. Divide by 365.`,
      ],
      [c.name],
    );

  q = family('People', 'birthday');
  for (const c of deal(8, ['pop']))
    q(
      `About how many people in ${c.name} share your birthday?`,
      c.pop / 365,
      'people',
      [popLine(c), 'Spread evenly over the year, about 1 in 365 has any given birthday.'],
      [c.name],
    );

  q = family('People', 'density');
  for (const c of deal(10, ['pop', 'land']))
    q(
      `If the land of ${c.name} were shared equally, how many square meters would each person get?`,
      (c.land * 1e6) / c.pop,
      'square meters',
      [
        `${c.name} has about ${f(sig(c.land))} square kilometers of land.`,
        'Each square kilometer is a million square meters.',
        popLine(c),
      ],
      [c.name],
    );

  q = family('People', 'queue');
  for (const c of deal(8, ['pop']))
    q(
      `Giving each person half a meter, how many kilometers long would a line of everyone in ${c.name} be?`,
      (c.pop * 0.5) / 1000,
      'kilometers',
      [popLine(c), 'Each person takes half a meter.', 'That puts 2,000 people in each kilometer.'],
      [c.name],
    );

  q = family('People', 'stadium');
  for (const c of deal(8, ['pop'], (c) => c.pop > 2e6))
    q(
      `How many times would the people of ${c.name} fill Wembley Stadium?`,
      c.pop / fig('wembley-seats'),
      'times',
      [popLine(c), `Wembley Stadium in London holds ${f(fig('wembley-seats'))} people.`],
      [c.name],
    );

  q = family('People', 'count');
  for (const c of deal(8, ['pop'], (c) => c.pop > 5e6))
    q(
      `Counting one person per second without stopping, how many days would it take to count everyone in ${c.name}?`,
      c.pop / 86400,
      'days',
      [popLine(c), 'A day has 86,400 seconds.'],
      [c.name],
    );

  q = family('People', 'buses');
  for (const c of deal(6, ['pop']))
    q(
      `How many 50-seat buses would it take to carry everyone in ${c.name} at once?`,
      c.pop / 50,
      'buses',
      [popLine(c), 'Divide by 50 seats per bus.'],
      [c.name],
    );

  q = family('People', 'hearts');
  for (const c of deal(6, ['pop']))
    q(
      `About how many times do all the hearts in ${c.name} beat in one minute?`,
      c.pop * fig('heart-rate'),
      'beats',
      [popLine(c), `A typical resting heart beats about ${f(fig('heart-rate'))} times a minute.`],
      [c.name],
    );

  q = family('People', 'class');
  for (const c of deal(6, ['pop', 'births']))
    q(
      `If every baby born in ${c.name} in one year later joined a class of 25, how many classrooms would they need?`,
      (c.pop * c.births) / 1000 / 25,
      'classrooms',
      [
        popLine(c),
        `About ${f(sig(c.births))} births per 1,000 people makes ${f(sig((c.pop * c.births) / 1000))} a year.`,
        'Divide by 25.',
      ],
      [c.name],
    );

  q = family('People', 'planes');
  for (const c of deal(6, ['pop']))
    q(
      `How many 180-seat jets would it take to seat everyone in ${c.name} at once?`,
      c.pop / 180,
      'jets',
      [popLine(c), 'Divide by 180 seats per jet.'],
      [c.name],
    );

  q = family('People', 'meals-c');
  for (const c of deal(6, ['pop']))
    q(
      `At three meals each, how many meals are eaten in ${c.name} in a week?`,
      c.pop * 21,
      'meals',
      [popLine(c), 'Three meals a day is 21 a week per person.'],
      [c.name],
    );

  q = family('Earth', 'forest');
  for (const c of deal(8, ['pop', 'forest'], (c) => c.forest > 5000))
    q(
      `How many square meters of forest does ${c.name} have per person?`,
      (c.forest * 1e6) / c.pop,
      'square meters',
      [
        `${c.name} has about ${f(sig(c.forest))} square kilometers of forest.`,
        'Each square kilometer is a million square meters.',
        popLine(c),
      ],
      [c.name],
    );

  q = family('Earth', 'farm');
  for (const c of deal(8, ['pop', 'land', 'farm']))
    q(
      `How many square meters of cropland does ${c.name} have per person?`,
      (((c.land * c.farm) / 100) * 1e6) / c.pop,
      'square meters',
      [
        `About ${f(sig(c.farm))}% of ${of(c.name)} ${f(sig(c.land))} square kilometers is arable cropland.`,
        `That is ${f(sig((c.land * c.farm) / 100))} square kilometers, each a million square meters.`,
        popLine(c),
      ],
      [c.name],
    );

  q = family('Everyday', 'power');
  for (const c of deal(10, ['power']))
    q(
      `How many 10-watt bulbs running all year match the electricity ${c.name} uses per person?`,
      (c.power * 1000) / (10 * 8760),
      'bulbs',
      [
        `${c.name} uses about ${f(sig(c.power))} kilowatt-hours of electricity per person a year.`,
        'One 10-watt bulb on for 8,760 hours uses about 88 kilowatt-hours.',
      ],
      [c.name],
    );

  q = family('Travel', 'air');
  for (const c of deal(8, ['air'], (c) => c.air > 1e6))
    q(
      `In ${YEAR}, how many passengers did airlines based in ${c.name} carry on an average day?`,
      c.air / 365,
      'passengers',
      [
        `Carriers registered in ${c.name} flew about ${f(sig(c.air))} passengers in ${YEAR}.`,
        'Divide by 365 days.',
      ],
      [c.name],
    );

  q = family('Earth', 'square');
  for (const c of deal(8, ['land'], (c) => c.land > 50000))
    q(
      `If ${c.name} were reshaped into a square, how many hours would it take to walk along one side?`,
      Math.sqrt(c.land) / fig('walk-speed'),
      'hours',
      [
        `${c.name} covers about ${f(sig(c.land))} square kilometers.`,
        `A square that size is about ${f(sig(Math.sqrt(c.land)))} km on a side.`,
        `Walking pace is about ${f(fig('walk-speed'))} km per hour.`,
      ],
      [c.name],
    );
}

// ---------- Space ----------

const K = live({
  moon: () => fig('moon-distance'),
  earth: () => 2 * fig('earth-radius'),
  equator: () => Math.round(2 * Math.PI * fig('earth-equator-radius')),
  moonWide: () => Math.round(2 * fig('moon-radius')),
  sun: () => 2 * fig('sun-radius'),
  au: () => fig('earth-distance'),
  people: () => fig('world-pop'),
  pool: () => fig('pool-volume'),
  bath: () => fig('bath-volume'),
  pitch: () => fig('pitch-area'),
  marathon: () => fig('marathon'),
  walk: () => fig('walk-speed'),
  water: () => fig('water-density'),
});

const PLANETS = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
const planet = (p: string, what: string) => fig(`${p.toLowerCase()}-${what}`);
const light = family('Space', 'light');
const toLight = (p: string) =>
  light(
    `How many minutes does sunlight take to reach ${p}?`,
    planet(p, 'distance') / LIGHT_SPEED / 60,
    'minutes',
    [
      `${p} is about ${f(planet(p, 'distance'))} km from the Sun.`,
      'Light travels about 300,000 km per second.',
    ],
  );
const drive = family('Space', 'drive-planet');
const toDrive = (p: string) => {
  const dia = planet(p, 'diameter');
  drive(
    `Driving nonstop at 100 km/h, how many days would one lap around the equator of ${p} take?`,
    (dia * Math.PI) / 2400,
    'days',
    [
      `${p} is about ${f(dia)} km across.`,
      `Its equator is about ${f(sig(dia * Math.PI))} km around.`,
      'At 100 km/h you cover 2,400 km a day.',
    ],
  );
};
const fly = family('Space', 'fly-sun');
const toFly = (p: string) => {
  const d = planet(p, 'distance');
  fly(
    `How many years would an airliner flying at 900 km/h need to travel from the Sun to ${p}?`,
    d / 900 / 8766,
    'years',
    [
      `The distance is about ${f(d)} km.`,
      'At 900 km/h a plane covers about 7.9 million km a year.',
    ],
  );
};
PLANETS.forEach(toLight);
const driven = some(PLANETS, 5);
driven.forEach(toDrive);
{
  const q = family('Space', 'birthdays');
  for (const p of PLANETS.slice(0, 4)) {
    const y = planet(p, 'year');
    q(
      `How many times does ${p} orbit the Sun during an 80-year human life?`,
      (80 * 365.25) / y,
      'orbits',
      ['80 Earth years is about 29,200 days.', `One year on ${p} lasts about ${f(y)} Earth days.`],
    );
  }
  const v = family('Space', 'volume');
  // Giant planets bulge at the equator, so volume follows the mean width.
  for (const p of PLANETS.slice(3))
    v(`About how many Earths would fit inside ${p} by volume?`, planet(p, 'volume'), 'Earths', [
      `Averaged in every direction, ${p} is about ${f(planet(p, 'width'))} times as wide as Earth.`,
      'Volume grows with the cube of width.',
    ]);
}
const flown = some(PLANETS, 4);
flown.forEach(toFly);

const one = (
  topic: string,
  name: string,
  ask: string,
  answer: number,
  unit: string,
  steps: string[],
  plain?: string,
) => family(topic, name)(ask, answer, unit, steps, [], plain);

one(
  'Space',
  'moon1',
  'How many Earths could you line up side by side between Earth and the Moon?',
  K.moon / K.earth,
  'Earths',
  [
    `The Moon is about ${f(K.moon)} km away on average.`,
    `Earth is about ${f(Math.round(K.earth / 10) * 10)} km across.`,
  ],
);
one(
  'Space',
  'moon2',
  'How many days would it take to drive to the Moon at 100 km/h?',
  K.moon / 2400,
  'days',
  [`The Moon is about ${f(K.moon)} km away.`, 'At 100 km/h you cover 2,400 km a day.'],
);
one(
  'Space',
  'moon3',
  'Walking 8 hours a day at 5 km/h, how many years would it take to walk the distance to the Moon?',
  K.moon / 40 / 365,
  'years',
  [`The Moon is about ${f(K.moon)} km away.`, 'You cover 40 km a day, or 14,600 km a year.'],
);
one(
  'Space',
  'iss1',
  'How many times does the International Space Station circle Earth in a week?',
  (7 * 1440) / fig('iss-orbit'),
  'orbits',
  [
    `One orbit takes about ${f(fig('iss-orbit'))} minutes.`,
    `That is about ${r(1440 / fig('iss-orbit'))} orbits a day for 7 days.`,
  ],
);
one(
  'Space',
  'iss2',
  'How many kilometers does the International Space Station travel in one day?',
  fig('iss-speed') * 24,
  'kilometers',
  [`The station moves at about ${f(fig('iss-speed'))} km/h.`, 'Multiply by 24 hours.'],
);
one(
  'Space',
  'iss3',
  'At the speed of the International Space Station, how many minutes would it take to go from London to New York?',
  (apart('London', 'New York') / fig('iss-speed')) * 60,
  'minutes',
  [
    `London to New York is about ${f(apart('London', 'New York'))} km.`,
    `The station moves at about ${f(fig('iss-speed'))} km/h, or ${r(fig('iss-speed') / 60)} km a minute.`,
  ],
);
one(
  'Space',
  'orbit1',
  'How many kilometers does Earth travel around the Sun while you sleep for 8 hours?',
  fig('earth-speed') * 3600 * 8,
  'kilometers',
  [
    `Earth orbits the Sun at about ${r(fig('earth-speed'), 2)} km per second.`,
    'Eight hours is 28,800 seconds.',
  ],
);
one(
  'Space',
  'orbit2',
  'How many kilometers does a point on the equator travel in one hour as Earth spins?',
  K.equator / 24,
  'kilometers',
  [`Earth's equator is about ${f(K.equator)} km around.`, 'It turns once in about 24 hours.'],
);
one(
  'Space',
  'voyager',
  `How many hours does a radio signal take to reach Voyager 1, about ${r(fig('voyager-distance'), 2)} km away?`,
  fig('voyager-distance') / LIGHT_SPEED / 3600,
  'hours',
  [
    'Radio waves travel at the speed of light, about 300,000 km/s.',
    'That is about 1.08 billion km per hour.',
  ],
);
one(
  'Space',
  'proxima',
  'How many years would a car at 100 km/h take to reach Proxima Centauri, the nearest star after the Sun?',
  (fig('proxima-distance') * LIGHT_YEAR) / 100 / 8766,
  'years',
  [
    `Proxima Centauri is about ${f(fig('proxima-distance'))} light-years, or ${r(fig('proxima-distance') * LIGHT_YEAR, 2)} km, away.`,
    'A car at 100 km/h covers about 877,000 km a year.',
  ],
);
one(
  'Space',
  'sun1',
  'About how many Earths would fit inside the Sun by volume?',
  fig('sun-volume'),
  'Earths',
  [
    `The Sun is about ${r(K.sun / K.earth)} times as wide as Earth.`,
    `Cube that: ${r(K.sun / K.earth)} × ${r(K.sun / K.earth)} × ${r(K.sun / K.earth)}.`,
  ],
);
one(
  'Space',
  'sun2',
  'How many Moons lined up side by side would stretch across the Sun?',
  K.sun / K.moonWide,
  'Moons',
  [`The Sun is about ${f(K.sun)} km across.`, `The Moon is about ${f(K.moonWide)} km across.`],
);
one(
  'Space',
  'ly',
  'How many round trips from Earth to the Sun add up to one light-year?',
  LIGHT_YEAR / (2 * K.au),
  'round trips',
  [
    'A light-year is about 9.46 trillion km.',
    `A round trip to the Sun is about ${r(2 * K.au, 2)} km.`,
  ],
);
one(
  'Space',
  'marble',
  'If Earth were shrunk to a 1.3 cm marble, how many meters away would the Sun be?',
  (K.au / K.earth) * 0.013,
  'meters',
  [`The Sun is about ${r(K.au / K.earth)} Earth-widths away.`, 'Multiply by 1.3 cm.'],
);
one(
  'Space',
  'marble2',
  'If the Sun were a ball 1 meter wide, how many meters away would Neptune be?',
  fig('neptune-distance') / K.sun,
  'meters',
  [
    `Neptune is about ${r(fig('neptune-distance'), 2)} km from the Sun.`,
    `That is about ${r(fig('neptune-distance') / K.sun)} Sun-widths.`,
  ],
);
one(
  'Space',
  'gps',
  'How many times does a GPS satellite circle Earth in a 30-day month?',
  30 * fig('gps-orbits'),
  'orbits',
  [
    `GPS satellites orbit about ${f(fig('gps-height'))} km up.`,
    `Each one makes ${f(fig('gps-orbits'))} orbits a day.`,
  ],
);
one(
  'Space',
  'moonwalk',
  'How many marathons would add up to one lap around the Moon?',
  (2 * Math.PI * fig('moon-equator-radius')) / K.marathon,
  'marathons',
  [
    `The Moon's equator is about ${r(2 * Math.PI * fig('moon-equator-radius'))} km around.`,
    `A marathon is ${r(K.marathon)} km.`,
  ],
);

// ---------- Travel ----------

const ROUTES: [string, string][] = [
  ['London', 'New York'],
  ['Paris', 'Tokyo'],
  ['Los Angeles', 'New York'],
  ['Sydney', 'Singapore'],
  ['Cairo', 'Cape Town'],
  ['Madrid', 'Moscow'],
  ['San Francisco', 'Honolulu'],
  ['Mumbai', 'London'],
  ['Rome', 'Athens'],
  ['Chicago', 'Mexico City'],
  ['Buenos Aires', 'Lima'],
  ['Beijing', 'Delhi'],
  ['Toronto', 'Vancouver'],
  ['Perth', 'Sydney'],
  ['Nairobi', 'Lagos'],
  ['Berlin', 'Istanbul'],
  ['Anchorage', 'Miami'],
  ['Rio de Janeiro', 'Lisbon'],
  ['Seoul', 'Bangkok'],
  ['Dublin', 'Boston'],
  ['Oslo', 'Rome'],
  ['Johannesburg', 'Dubai'],
  ['Auckland', 'Santiago'],
  ['Denver', 'Seattle'],
  ['Stockholm', 'Warsaw'],
  ['Accra', 'Dakar'],
  ['Bogotá', 'Caracas'],
  ['Montreal', 'Houston'],
  ['Melbourne', 'Brisbane'],
  ['Jakarta', 'Manila'],
  ['Shanghai', 'Hong Kong'],
  ['Karachi', 'Tehran'],
  ['Helsinki', 'Prague'],
  ['Edinburgh', 'Barcelona'],
  ['Casablanca', 'Cairo'],
  ['Addis Ababa', 'Nairobi'],
  ['Hanoi', 'Kolkata'],
  ['Dallas', 'Calgary'],
  ['São Paulo', 'Quito'],
  ['Paris', 'Dakar'],
];
function apart(a: string, b: string) {
  const rad = Math.PI / 180;
  const [y1, x1] = at(a).map((v) => v * rad);
  const [y2, x2] = at(b).map((v) => v * rad);
  const h =
    Math.sin((y2 - y1) / 2) ** 2 + Math.cos(y1) * Math.cos(y2) * Math.sin((x2 - x1) / 2) ** 2;
  return Math.round((2 * fig('earth-radius') * Math.asin(Math.sqrt(h))) / 10) * 10;
}
const far = (a: string, b: string) =>
  `${a} and ${b} are about ${f(apart(a, b))} km apart in a straight line.`;
/** Meters a wheel rolls in one turn. */
const roll = (id: string) => Math.PI * fig(id);
/** Liters of fuel per 100 km. */
const thirst = () => (GALLON / (fig('fuel-economy') * MILE)) * 100;
{
  const routes = random.shuffle(ROUTES);
  const take = (n: number) => routes.splice(0, n);
  let q = family('Travel', 'walk');
  for (const [a, b] of take(5))
    q(
      `Walking 6 hours a day, how many days would it take to cover the distance from ${a} to ${b}?`,
      apart(a, b) / (6 * K.walk),
      'days',
      [far(a, b), `At ${f(K.walk)} km/h for 6 hours you cover ${f(6 * K.walk)} km a day.`],
      [a, b],
    );
  q = family('Travel', 'steps');
  for (const [a, b] of take(5)) {
    const s = fig('step-length');
    q(
      `About how many steps would it take to walk the distance from ${a} to ${b}?`,
      (apart(a, b) * 1000) / s,
      'steps',
      [far(a, b), `A step is about ${f(s)} m, so roughly ${r(1000 / s)} steps per km.`],
      [a, b],
    );
  }
  q = family('Travel', 'sound');
  for (const [a, b] of take(5)) {
    const s = fig('sound-speed');
    q(
      `How many minutes would a sound take to travel from ${a} to ${b}?`,
      (apart(a, b) * 1000) / s / 60,
      'minutes',
      [far(a, b), `Sound covers about ${r(s * 0.06)} km a minute in air.`],
      [a, b],
    );
  }
  q = family('Travel', 'wheels');
  for (const [a, b] of take(5))
    q(
      `How many times would a car wheel turn while covering the distance from ${a} to ${b}?`,
      (apart(a, b) * 1000) / roll('tire-width'),
      'turns',
      [far(a, b), `A typical car tire rolls about ${r(roll('tire-width'))} meters per turn.`],
      [a, b],
    );
  q = family('Travel', 'fuel');
  for (const [a, b] of take(5))
    q(
      `How many liters of fuel would an average car use covering the distance from ${a} to ${b}?`,
      (apart(a, b) * thirst()) / 100,
      'liters',
      [far(a, b), `An average US car uses about ${r(thirst())} liters per 100 km.`],
      [a, b],
    );
  q = family('Travel', 'bike');
  for (const [a, b] of take(5)) {
    const s = fig('bike-speed');
    q(
      `Cycling 5 hours a day at a steady pace, how many days would the distance from ${a} to ${b} take?`,
      apart(a, b) / (5 * s),
      'days',
      [far(a, b), `At ${f(s)} km/h for 5 hours you cover ${f(5 * s)} km a day.`],
      [a, b],
    );
  }
  q = family('Travel', 'pigeon');
  for (const [a, b] of take(5))
    q(
      `Flying nonstop at 80 km/h like a racing pigeon, how many hours would the trip from ${a} to ${b} take?`,
      apart(a, b) / 80,
      'hours',
      [far(a, b), 'Divide by 80 km each hour.'],
      [a, b],
    );
  q = family('Travel', 'balloon');
  for (const [a, b] of routes)
    q(
      `Drifting nonstop at 10 km/h in a balloon, how many days would the trip from ${a} to ${b} take?`,
      apart(a, b) / 240,
      'days',
      [far(a, b), 'At 10 km/h you drift 240 km a day.'],
      [a, b],
    );
}

// ---------- Heights ----------

type Named = [name: string, id: string];
const TALL: Named[] = [
  ['Mount Everest', 'everest'],
  ['the Burj Khalifa', 'burj'],
  ['the Eiffel Tower', 'eiffel'],
  ['the tip of the Empire State Building', 'empire'],
  ['Mount Kilimanjaro', 'kilimanjaro'],
  ['Mount Fuji', 'fuji'],
  ['the CN Tower', 'cn'],
  ['Denali', 'denali'],
  ['the Matterhorn', 'matterhorn'],
  ['One World Trade Center', 'onewtc'],
  ['the Gateway Arch', 'arch'],
  ['the Great Pyramid of Giza', 'giza'],
  ['Tokyo Skytree', 'skytree'],
  ['Ben Nevis', 'nevis'],
  ['the Washington Monument', 'washington'],
];
/** Makes questions that divide a named figure by a familiar one. */
const ratio = (
  topic: string,
  name: string,
  kind: string,
  ask: (t: string) => string,
  unit: string,
  per: () => number,
  steps: (t: string, v: number, p: number) => string[],
) => {
  const q = family(topic, name);
  return ([t, id]: Named) => {
    const v = fig(`${id}-${kind}`);
    const p = per();
    q(ask(t), v / p, unit, steps(t, v, p), [t]);
  };
};
const high = (t: string, h: number) => `${t} is about ${f(h)} m tall.`;
const stackPeople = ratio(
  'Measure',
  'stack-people',
  'height',
  (t) => `How many adults standing on each other's heads would reach the height of ${t}?`,
  'people',
  () => fig('adult-height'),
  (t, h, p) => [high(t, h), `An average adult is about ${f(p)} m tall.`],
);
const stackPaper = ratio(
  'Measure',
  'stack-paper',
  'height',
  (t) => `How many sheets of printer paper stacked up would reach the top of ${t}?`,
  'sheets',
  () => fig('paper-thick') / 1000,
  (t, h, p) => [
    high(t, h),
    `A sheet is about ${f(p * 1000)} mm thick, so ${f(Math.round(1 / p))} sheets make a meter.`,
  ],
);
const stairs = ratio(
  'Measure',
  'stairs',
  'height',
  (t) => `How many ordinary stair steps would it take to climb the height of ${t}?`,
  'steps',
  () => fig('stair-rise'),
  (t, h, p) => [high(t, h), `A stair rises about ${f(p * 100)} cm at most.`],
);
const giraffes = ratio(
  'Measure',
  'giraffe',
  'height',
  (t) => `How many giraffes stacked up would match the height of ${t}?`,
  'giraffes',
  () => fig('giraffe-height'),
  (t, h, p) => [high(t, h), `An adult giraffe stands about ${f(p)} m tall.`],
);
{
  const tall = random.shuffle(TALL);
  tall.splice(0, 4).forEach(stackPeople);
  tall.splice(0, 3).forEach(stackPaper);
  tall.splice(0, 4).forEach(stairs);
  tall.forEach(giraffes);
}

// ---------- Lengths ----------

const LONG: Named[] = [
  ['the Nile', 'nile'],
  ['the Amazon River', 'amazon'],
  ['the Mississippi River', 'mississippi'],
  ['the Danube', 'danube'],
  ['the Yangtze', 'yangtze'],
  ['the River Thames', 'thames'],
  ['the Appalachian Trail', 'appalachian'],
  ['the Panama Canal', 'panama'],
  ['the Suez Canal', 'suez'],
  ['the Channel Tunnel', 'tunnel'],
  ['historic Route 66', 'route66'],
  ['the Trans-Siberian Railway', 'siberian'],
  ['the Erie Canal', 'erie'],
  ['the Mekong', 'mekong'],
  ['the Pacific Crest Trail', 'pct'],
  ['the Rhine', 'rhine'],
];
const along = (t: string, d: number) => `${t} is about ${f(d)} km long.`;
const marathons = ratio(
  'Earth',
  'marathons',
  'length',
  (t) => `How many marathons would equal the length of ${t}?`,
  'marathons',
  () => K.marathon,
  (t, d, p) => [along(t, d), `A marathon is ${p} km.`],
);
const endToEnd = ratio(
  'Travel',
  'endtoend',
  'length',
  (t) => `How many school buses parked end to end would span the length of ${t}?`,
  'buses',
  () => fig('bus-length') / 1000,
  (t, d, p) => [along(t, d), `A full-size school bus is about ${f(p * 1000)} m long.`],
);
const drift = ratio(
  'Travel',
  'drift',
  'length',
  (t) =>
    `Moving nonstop at walking pace, how many hours would it take to cover the length of ${t}?`,
  'hours',
  () => K.walk,
  (t, d, p) => [along(t, d), `Walking pace is about ${f(p)} km/h.`],
);
{
  const long = random.shuffle(LONG);
  long
    .splice(0, 6)
    .filter(([, id]) => (figures.get(`${id}-length`)?.value as number) > 150)
    .forEach(marathons);
  long.splice(0, 5).forEach(endToEnd);
  long.forEach(drift);
}

// ---------- Areas ----------

const STATES = [
  'Texas',
  'California',
  'Florida',
  'Alaska',
  'Rhode Island',
  'Kansas',
  'Ohio',
  'Montana',
  'Vermont',
  'Arizona',
  'Iowa',
  'Delaware',
  'Colorado',
  'Maine',
  'Hawaii',
  'Illinois',
];
const area = (s: string) => fig(`state-${slug(s)}`);
const land = (s: string) => `${s} has about ${f(area(s))} square km of land.`;
const pitches = (s: string) =>
  family('Measure', 'pitches')(
    `How many soccer pitches would cover ${s}?`,
    (area(s) * 1e6) / K.pitch,
    'pitches',
    [
      land(s),
      `A standard pitch is ${f(K.pitch)} square meters, about ${r(1e6 / K.pitch, 2)} per square km.`,
    ],
    [s],
  );
const manhattans = (s: string) =>
  family('Measure', 'manhattan')(
    `How many Manhattans would fit in ${s}?`,
    area(s) / fig('manhattan-area'),
    'Manhattans',
    [land(s), `Manhattan has about ${r(fig('manhattan-area'), 2)} square km.`],
    [s],
  );
const parking = (s: string) =>
  family('Measure', 'parking')(
    `How many parking spaces would cover ${s}?`,
    (area(s) * 1e6) / fig('parking-area'),
    'spaces',
    [
      land(s),
      `A parking space is about ${f(fig('parking-area'))} square meters, with no room left for lanes.`,
    ],
    [s],
  );
{
  const st = random.shuffle(STATES);
  st.splice(0, 4).forEach(pitches);
  st.splice(0, 6).forEach(manhattans);
  st.splice(0, 3).forEach(parking);
  const q = family('Measure', 'crowd');
  for (const s of st)
    q(
      `Standing four to a square meter, how many people could fit on the land of ${s}?`,
      area(s) * 4e6,
      'people',
      [land(s), 'That is 4 million people per square km.'],
      [s],
    );
}

// ---------- Water ----------

const RIVERS: Named[] = [
  ['the Amazon River', 'amazon'],
  ['the Congo River', 'congo'],
  ['the Mississippi River', 'mississippi'],
  ['the Nile', 'nile'],
  ['Niagara Falls', 'niagara'],
  ['the Danube', 'danube'],
  ['the Thames', 'thames'],
  ['the Rhine', 'rhine'],
];
const pools = ratio(
  'Earth',
  'pools',
  'flow',
  (t) => `How many Olympic swimming pools could the flow of ${t} fill in one hour?`,
  'pools',
  () => K.pool / 3600,
  (t, v, p) => [
    `${t} carries about ${f(v)} cubic meters of water a second.`,
    `An Olympic pool holds about ${f(p * 3600)} cubic meters.`,
  ],
);
const baths = ratio(
  'Earth',
  'baths',
  'flow',
  (t) => `How many baths' worth of water does ${t} carry in one minute?`,
  'baths',
  () => K.bath / 60000,
  (t, v) => [
    `${t} carries about ${f(v)} cubic meters a second, each 1,000 liters.`,
    `A bath takes about ${f(K.bath)} liters.`,
  ],
);
RIVERS.slice(0, 6).forEach(pools);
RIVERS.slice(4).forEach(baths);
one(
  'Measure',
  'pool1',
  "How many baths' worth of water does an Olympic swimming pool hold?",
  (K.pool * 1000) / K.bath,
  'baths',
  [
    `An Olympic pool holds about ${f(K.pool)} cubic meters, or ${f(K.pool * 1000)} liters.`,
    `A bath takes about ${f(K.bath)} liters.`,
  ],
);

one(
  'Measure',
  'pool3',
  'How many African elephants weigh as much as the water in an Olympic pool?',
  (K.pool * K.water) / fig('elephant-mass'),
  'elephants',
  [
    `The pool holds ${f(K.pool)} cubic meters, which is ${f((K.pool * K.water) / 1000)} tonnes.`,
    `A large African elephant weighs about ${f(fig('elephant-mass') / 1000)} tonnes.`,
  ],
);
one(
  'Measure',
  'pool4',
  'How many 330 ml cans would it take to fill an Olympic swimming pool?',
  (K.pool * 1000) / 0.33,
  'cans',
  [`An Olympic pool holds about ${f(K.pool * 1000)} liters.`, 'Three cans make about one liter.'],
);
one(
  'Earth',
  'rain1',
  'How many liters of rain fall on a soccer pitch when 10 mm of rain falls?',
  K.pitch * 10,
  'liters',
  [`A pitch is about ${f(K.pitch)} square meters.`, '1 mm of rain is 1 liter per square meter.'],
);
one(
  'Earth',
  'rain2',
  'How many liters does a 100 square meter roof catch in a year with 800 mm of rain?',
  80000,
  'liters',
  ['1 mm of rain on 1 square meter is 1 liter.', 'Multiply 800 by 100.'],
  MATH,
);
one(
  'Earth',
  'rain3',
  'How many tonnes of water fall on one square kilometer in a 25 mm downpour?',
  (25000 * K.water) / 1000,
  'tonnes',
  [
    '25 mm over a square kilometer is 25,000 cubic meters.',
    `Each cubic meter of water weighs ${f(K.water)} kg.`,
  ],
);
one(
  'Earth',
  'superior',
  'If Lake Superior were shared among everyone on Earth, how many liters would each person get?',
  (fig('superior-volume') * 1e12) / K.people,
  'liters',
  [
    `Lake Superior holds about ${f(fig('superior-volume'))} cubic km of water.`,
    'Each cubic km is a trillion liters.',
    `About ${r(K.people, 2)} people share it.`,
  ],
);
one(
  'Earth',
  'trench',
  'How many Eiffel Towers stacked up would reach from the deepest point of the ocean to the surface?',
  fig('deep-depth') / fig('eiffel-height'),
  'towers',
  [
    `Challenger Deep is about ${r(fig('deep-depth'))} m down.`,
    `The Eiffel Tower is ${f(fig('eiffel-height'))} m tall.`,
  ],
);
one(
  'Earth',
  'ice',
  "If Antarctica's ice sheet were spread evenly over the contiguous United States, how many meters thick would it be?",
  (fig('antarctic-ice') / fig('us48-area')) * 1000,
  'meters',
  [
    `Antarctic ice totals about ${f(fig('antarctic-ice'))} cubic km.`,
    `The contiguous US covers about ${r(fig('us48-area'), 2)} square km.`,
  ],
);
one(
  'Everyday',
  'drip',
  'How many liters does a faucet waste in a year if it drips once a second?',
  fig('drip-waste'),
  'liters',
  [
    'That is about 31.5 million drips a year.',
    `Each drip is roughly ${r((fig('drip-waste') * 1000) / (86400 * 365), 2)} milliliters.`,
  ],
);
one(
  'Everyday',
  'shower',
  'How many liters of water does one person use showering for 8 minutes a day for a year?',
  8 * fig('shower-flow') * 365,
  'liters',
  [
    `A standard US shower head flows at about ${f(fig('shower-flow'))} liters a minute.`,
    `That is ${f(8 * fig('shower-flow'))} liters a day for 365 days.`,
  ],
);

// ---------- Body ----------

const YR_MIN = 525960;
one(
  'Body',
  'blink',
  'About how many times do you blink in a year?',
  fig('blink-rate') * 16 * 60 * 365,
  'blinks',
  [
    `People blink around ${f(fig('blink-rate'))} times a minute.`,
    'Count 16 waking hours a day for 365 days.',
  ],
);
one(
  'Body',
  'sleep',
  'How many full years does a person spend asleep over an 80-year life?',
  (80 * fig('sleep-rec')) / 24,
  'years',
  [`${f(fig('sleep-rec'))} hours of sleep out of every 24.`, 'Take that share of 80 years.'],
);
one(
  'Body',
  'hair',
  'How many meters would one hair grow over 50 years if it never stopped?',
  (50 * (fig('hair-growth') * 365)) / 1000,
  'meters',
  [
    `Hair grows about ${f(fig('hair-growth'))} mm a day, or ${r(fig('hair-growth') * 36.5, 2)} cm a year.`,
    'Multiply by 50.',
  ],
);
one(
  'Body',
  'hair2',
  'Adding up every hair on one head, about how many kilometers of hair grow in a year?',
  (fig('hair-count') * (fig('hair-growth') * 365)) / 1000 / 1000,
  'kilometers',
  [
    `A head has around ${f(fig('hair-count'))} hairs.`,
    `Each grows about ${r(fig('hair-growth') * 36.5, 2)} cm a year.`,
  ],
);
one(
  'Body',
  'nails',
  'How many meters of fingernail would one finger grow in 80 years?',
  (80 * 12 * fig('nail-growth')) / 1000,
  'meters',
  [`Fingernails grow about ${r(fig('nail-growth'), 2)} mm a month.`, '80 years is 960 months.'],
);
one(
  'Body',
  'blood',
  'How many liters of blood does your heart pump in a day?',
  fig('heart-output') * 1440,
  'liters',
  [
    `At rest the heart pumps about ${f(fig('heart-output'))} liters a minute.`,
    'A day has 1,440 minutes.',
  ],
);
one(
  'Body',
  'air-lungs',
  'How many liters of air do you breathe in a day?',
  fig('breath-volume') * fig('breath-rate') * 1440,
  'liters',
  [
    `Each breath is about ${f(fig('breath-volume') * 1000)} ml, around ${f(fig('breath-rate'))} times a minute.`,
    `That is ${f(fig('breath-volume') * fig('breath-rate'))} liters a minute for 1,440 minutes.`,
  ],
);
one(
  'Body',
  'steps-life',
  'Walking 7,000 steps a day, how many kilometers do you cover in 10 years?',
  (7000 * 3652 * fig('step-length')) / 1000,
  'kilometers',
  [
    'That is about 25.6 million steps.',
    `At ${f(fig('step-length'))} m a step, 7,000 steps is about ${f(7 * fig('step-length'))} km a day.`,
  ],
);
one(
  'Body',
  'rbc',
  'About how many red blood cells are in one adult body?',
  fig('rbc-count') * fig('blood-volume'),
  'cells',
  [
    `An adult has about ${f(fig('blood-volume'))} liters of blood.`,
    `Each liter holds about ${f(fig('rbc-count'))} red cells.`,
  ],
);

one(
  'Body',
  'saliva',
  'How many liters of saliva does a person make in a decade?',
  fig('saliva-rate') * 3652,
  'liters',
  [
    `People produce around ${f(fig('saliva-rate'))} liters of saliva a day.`,
    'A decade is about 3,650 days.',
  ],
);
one(
  'Body',
  'words',
  'About how many words does an average person speak in a year?',
  fig('words-spoken') * 365,
  'words',
  [`Adults speak roughly ${f(fig('words-spoken'))} words a day.`, 'Multiply by 365.'],
);
one(
  'Body',
  'chew',
  'Chewing 20 times per bite and taking 100 bites a day, how many chews is that in 50 years?',
  2000 * 365 * 50,
  'chews',
  ['That is 2,000 chews a day.', '50 years is about 18,250 days.'],
  MATH,
);
one(
  'Body',
  'brush',
  'Brushing your teeth for two minutes twice a day, how many full days do you spend brushing in 60 years?',
  (4 * 365.25 * 60) / 1440,
  'days',
  [
    'Four minutes a day is about 1,460 minutes a year.',
    'Over 60 years that is about 87,700 minutes.',
  ],
  MATH,
);

// ---------- Animals ----------

one(
  'Nature',
  'humming',
  'About how many times does a hummingbird flap its wings in 10 minutes of hovering?',
  fig('humming-flaps') * 600,
  'flaps',
  [
    `A ruby-throated hummingbird flaps about ${f(fig('humming-flaps'))} times a second.`,
    'Ten minutes is 600 seconds.',
  ],
);
one(
  'Nature',
  'tern',
  `An Arctic tern migrates about ${f(Math.round(fig('tern-flight') / 1e4) * 1e4)} km a year. How many trips to the Moon and back is that over 30 years?`,
  (fig('tern-flight') * 30) / (2 * K.moon),
  'round trips',
  [
    `Thirty years of migration is ${r(fig('tern-flight') * 30)} km.`,
    `A round trip to the Moon is about ${f(2 * K.moon)} km.`,
  ],
);
one(
  'Nature',
  'elephant',
  'How many tonnes of food does an African elephant eat in a year?',
  (fig('elephant-food') * 365) / 1000,
  'tonnes',
  [`An adult eats around ${f(fig('elephant-food'))} kg of plants a day.`, 'Multiply by 365.'],
);
one(
  'Nature',
  'cheetah',
  "At a cheetah's top speed, how many seconds would a 100-meter dash take?",
  100 / (fig('cheetah-speed') / 3.6),
  'seconds',
  [
    `A cheetah can reach about ${f(fig('cheetah-speed'))} km/h.`,
    `That is about ${r(fig('cheetah-speed') / 3.6, 2)} meters per second.`,
  ],
);
one(
  'Nature',
  'cow',
  'How many liters of milk does a typical US dairy cow produce in a year?',
  fig('cow-milk') / fig('milk-density'),
  'liters',
  [
    `The US average is about ${f(fig('cow-milk'))} kg of milk a year.`,
    `That is roughly ${r(fig('cow-milk') / fig('milk-density'))} liters, or ${r(fig('cow-milk') / fig('milk-density') / 365, 2)} a day.`,
  ],
);
one(
  'Nature',
  'hen',
  'How many eggs does a commercial laying hen produce in a year?',
  fig('hen-eggs'),
  'eggs',
  [`Modern hens lay about ${r(fig('hen-eggs') / 52, 2)} eggs a week.`, 'Multiply by 52 weeks.'],
);
one(
  'Nature',
  'whale',
  'How many adult humans weigh as much as one large blue whale?',
  fig('whale-mass') / fig('adult-mass'),
  'people',
  [
    `A large blue whale weighs about ${f(fig('whale-mass') / 1000)} tonnes.`,
    `An average adult human weighs about ${f(fig('adult-mass'))} kg.`,
  ],
);
one(
  'Nature',
  'whale2',
  'How many kilograms does a blue whale calf gain in its first six months?',
  fig('calf-gain') * 182,
  'kilograms',
  [`A nursing calf gains about ${f(fig('calf-gain'))} kg a day.`, 'Six months is about 182 days.'],
);
one(
  'Nature',
  'ants',
  'About how many ants are there on Earth for every person?',
  fig('ants') / fig('world-pop-2022'),
  'ants',
  [
    `A 2022 study estimated about ${f(fig('ants') / 1e15)} quadrillion ants.`,
    `Divide by about ${r(fig('world-pop-2022'), 2)} people.`,
  ],
);
one(
  'Nature',
  'trees',
  'About how many trees are there on Earth for every person?',
  fig('trees') / K.people,
  'trees',
  [
    `A 2015 study counted about ${r(fig('trees'), 2)} trees.`,
    `Divide by about ${r(K.people, 2)} people.`,
  ],
);
one(
  'Nature',
  'dog',
  'About how many liters of water does a 25 kg dog drink in a year?',
  (25 * fig('dog-water') * 365) / 1000,
  'liters',
  [
    `Dogs drink around ${f(fig('dog-water'))} ml per kilogram of body weight a day.`,
    `That is ${f((25 * fig('dog-water')) / 1000)} liters a day.`,
  ],
);
one(
  'Nature',
  'chickens',
  'About how many chickens are alive in the world at any one time?',
  fig('chickens'),
  'chickens',
  [
    `There are about ${f(Math.round((fig('chickens') / K.people) * 100) / 100)} chickens per person.`,
    `Multiply by ${r(K.people, 2)} people.`,
  ],
);
one(
  'Nature',
  'mouse',
  `A house mouse's heart beats about ${f(fig('mouse-heart'))} times a minute. How many beats is that in a two-year life?`,
  fig('mouse-heart') * YR_MIN * 2,
  'beats',
  ['Two years is about 1.05 million minutes.', `Multiply by ${f(fig('mouse-heart'))}.`],
);

// ---------- Money ----------

one(
  'Money',
  'bills1',
  'How many kilograms does one million dollars in $1 bills weigh?',
  (1e6 * fig('bill-mass')) / 1000,
  'kilograms',
  [
    `A US bill weighs about ${f(fig('bill-mass'))} gram.`,
    `A million of them weigh ${f(1000 * fig('bill-mass'))} kg.`,
  ],
);
one(
  'Money',
  'bills2',
  'How many meters tall is a stack of one million one-dollar bills?',
  (1e6 * fig('bill-thick')) / 1000,
  'meters',
  [`A US bill is about ${f(fig('bill-thick'))} mm thick.`, 'Multiply by a million.'],
);
one(
  'Money',
  'bills3',
  'Laid end to end, how many kilometers would a million dollar bills stretch?',
  (1e6 * fig('bill-length')) / 1e6,
  'kilometers',
  [`A US bill is ${f(fig('bill-length') / 10)} cm long.`, 'Multiply by a million.'],
);
one(
  'Money',
  'spend2',
  'How many dollars a day would you have to spend to use up a billion dollars in 50 years?',
  1e9 / (50 * 365.25),
  'dollars',
  ['50 years is about 18,260 days.', 'Divide a billion dollars by that.'],
  MATH,
);
one(
  'Money',
  'pennies',
  'How many kilograms does $1,000 in US pennies weigh?',
  (100000 * fig('penny-mass')) / 1000,
  'kilograms',
  ['That is 100,000 pennies.', `A modern penny weighs ${f(fig('penny-mass'))} grams.`],
);
one(
  'Money',
  'quarters',
  'How many meters tall is a stack of $10,000 in US quarters?',
  (40000 * fig('quarter-thick')) / 1000,
  'meters',
  ['That is 40,000 quarters.', `Each is ${f(fig('quarter-thick'))} mm thick.`],
);
one(
  'Money',
  'coffee',
  'Skipping a $5 coffee every day, how many dollars would you save in 30 years?',
  5 * 365.25 * 30,
  'dollars',
  ['$5 a day is about $1,826 a year.', 'Multiply by 30, ignoring interest.'],
  MATH,
);
one(
  'Money',
  'wage',
  'Earning $20 an hour for 40 hours every week, how many years would it take to earn a million dollars?',
  1e6 / (20 * 40 * 52),
  'years',
  ['That is $800 a week, or $41,600 a year.', 'Divide a million by that.'],
  MATH,
);
one(
  'Money',
  'double',
  'If a penny doubled in value every day for 30 days, starting at 1 cent on day 1, how many dollars would it be worth on day 30?',
  2 ** 29 / 100,
  'dollars',
  ['It doubles 29 times.', '2 to the 29th power is about 537 million cents.'],
  MATH,
);
one(
  'Money',
  'gold',
  'How many kilograms does one cubic meter of gold weigh?',
  fig('gold-density'),
  'kilograms',
  [
    `A cubic meter of water weighs ${f(K.water)} kg.`,
    `Gold is about ${f(fig('gold-density') / K.water)} times as dense.`,
  ],
);
one(
  'Money',
  'gold2',
  'Melted into one cube, how many meters wide would all the gold ever mined be?',
  Math.cbrt((fig('gold-mined') * 1000) / fig('gold-density')),
  'meters',
  [
    `About ${f(fig('gold-mined'))} tonnes of gold have been mined.`,
    `At ${f(fig('gold-density') / 1000)} tonnes per cubic meter that is about ${r((fig('gold-mined') * 1000) / fig('gold-density'))} cubic meters.`,
  ],
);
one(
  'Money',
  'cash',
  'How many US paper bills are in circulation worldwide for each person living in the US?',
  fig('notes') / fig('us-pop'),
  'bills',
  [
    `About ${f(fig('notes'))} Federal Reserve notes were in circulation in 2024.`,
    `The US had about ${f(fig('us-pop'))} people.`,
  ],
);
one(
  'Money',
  'cash2',
  'Stacked flat, how many kilometers high would all US paper currency in circulation reach?',
  (fig('notes') * fig('bill-thick')) / 1e6,
  'kilometers',
  [
    `About ${f(fig('notes'))} notes were in circulation in 2024.`,
    `Each is about ${f(fig('bill-thick'))} mm thick.`,
  ],
);
one(
  'Money',
  'count-cash',
  'Counting one bill per second for 8 hours a day, how many years would it take to count a billion bills?',
  1e9 / 28800 / 365,
  'years',
  ['You count 28,800 bills a day.', 'That is about 10.5 million a year.'],
  MATH,
);

// ---------- Time ----------

one(
  'Time',
  'sec1',
  'How many days does it take for a million seconds to pass?',
  1e6 / 86400,
  'days',
  ['A day has 86,400 seconds.', 'Divide a million by that.'],
  MATH,
);
one(
  'Time',
  'sec2',
  'How old are you, in years, when you have lived one billion seconds?',
  1e9 / 31557600,
  'years',
  ['A year has about 31.6 million seconds.', 'Divide a billion by that.'],
  MATH,
);
one(
  'Time',
  'hours80',
  'How many hours are in an 80-year lifetime?',
  80 * 8766,
  'hours',
  ['A year has about 8,766 hours.', 'Multiply by 80.'],
  MATH,
);
one(
  'Time',
  'moons',
  'About how many full moons does a person live through in 80 years?',
  (80 * 365.25) / fig('moon-month'),
  'full moons',
  [
    `Full moons come about every ${r(fig('moon-month'))} days.`,
    `That is about ${r(365.25 / fig('moon-month'))} a year.`,
  ],
);
one(
  'Time',
  'weekend',
  'How many full years of an 80-year life fall on Saturdays and Sundays?',
  (80 * 2) / 7,
  'years',
  ['Weekends are two days in every seven.', 'Two sevenths of 80.'],
  MATH,
);
one(
  'Time',
  'clock',
  'How many kilometers does the tip of a 10 cm second hand travel in a year?',
  (Math.PI * 0.2 * YR_MIN) / 1000,
  'kilometers',
  ['Each minute it traces a circle of about 63 cm.', 'A year has about 526,000 minutes.'],
  MATH,
);
one(
  'Time',
  'egypt2',
  'How many 80-year lifetimes, end to end, reach back to the building of the Great Pyramid?',
  (fig('giza-built') + NOW) / 80,
  'lifetimes',
  [
    `The Great Pyramid was built around ${fig('giza-built')} BC.`,
    `That is about ${r(fig('giza-built') + NOW)} years ago.`,
  ],
);
one(
  'Time',
  'gens',
  'Counting 25 years per generation, about how many generations separate you from Julius Caesar?',
  (fig('caesar-died') + NOW) / 25,
  'generations',
  [
    `Caesar died in ${f(fig('caesar-died'))} BC, about ${f(fig('caesar-died') + NOW)} years ago.`,
    'Divide by 25.',
  ],
);
one(
  'Time',
  'leap',
  'How many leap days does the Gregorian calendar have in 400 years?',
  97,
  'leap days',
  ['Every fourth year gives 100.', 'Three century years out of four are skipped.'],
  MATH,
);

// ---------- Everyday ----------

one(
  'Everyday',
  'type',
  'Typing 40 words a minute for an hour a day, how many days would it take to type out an 80,000-word novel?',
  80000 / 2400,
  'days',
  ['An hour of typing gives 2,400 words.', 'Divide 80,000 by 2,400.'],
  MATH,
);
one(
  'Everyday',
  'read',
  'Reading 250 words a minute for 30 minutes a day, how many 90,000-word novels can you finish in a year?',
  (250 * 30 * 365) / 90000,
  'novels',
  ['You read 7,500 words a day.', 'That is about 2.7 million words a year.'],
  MATH,
);
one(
  'Everyday',
  'songs',
  'How many three-minute songs could you play back to back in a year?',
  YR_MIN / 3,
  'songs',
  ['A year has about 526,000 minutes.', 'Divide by 3.'],
  MATH,
);
one(
  'Everyday',
  'phone',
  'At 3 hours of phone use a day, how many full days a year is that?',
  (3 * 365) / 24,
  'days',
  ['That is 1,095 hours a year.', 'Divide by 24.'],
  MATH,
);
one(
  'Everyday',
  'commute',
  'Commuting 30 minutes each way, 230 days a year, how many full days do you spend commuting over 40 years?',
  (40 * 230) / 24,
  'days',
  ['An hour a day for 230 days is 230 hours a year.', 'Over 40 years that is 9,200 hours.'],
  MATH,
);
one(
  'Everyday',
  'tp',
  'Using 50 sheets a day, how many kilometers of toilet paper does one person use in 50 years?',
  (50 * 365 * 50 * fig('tp-length')) / 1000,
  'kilometers',
  ['That is about 912,000 sheets.', `Each sheet is about ${f(fig('tp-length') * 100)} cm long.`],
);
one(
  'Everyday',
  'kettle',
  'How many phone charges take as much energy as running a 2,000-watt kettle for one hour?',
  2000 / fig('phone-battery'),
  'charges',
  [
    'The kettle uses 2,000 watt-hours.',
    `A typical phone battery holds about ${f(fig('phone-battery'))} watt-hours.`,
  ],
);
one(
  'Everyday',
  'bulb',
  'Left on all year, how many kilowatt-hours does one 60-watt bulb use?',
  (60 * 8760) / 1000,
  'kilowatt-hours',
  ['A year has 8,760 hours.', '60 watts × 8,760 hours = 525,600 watt-hours.'],
  MATH,
);
one(
  'Everyday',
  'trash',
  'How many tonnes of trash does an average American throw out over 80 years?',
  (fig('trash-rate') * 365.25 * 80) / 1000,
  'tonnes',
  [
    `The US average is about ${r(fig('trash-rate'), 2)} kg per person a day.`,
    `That is about ${r((fig('trash-rate') * 365.25) / 1000, 2)} tonnes a year.`,
  ],
);
one(
  'Everyday',
  'uswater',
  'How many liters of water does an average American family of four use at home in a year?',
  4 * fig('home-water') * 365,
  'liters',
  [
    `Each American uses about ${f(fig('home-water'))} liters a day at home.`,
    'Multiply by 4 people and 365 days.',
  ],
);
one(
  'Everyday',
  'drive',
  'How many kilometers does an average American driver cover in 50 years of driving?',
  fig('drive-miles') * MILE * 50,
  'kilometers',
  [
    `The US average is about ${r(fig('drive-miles'))} miles, or ${r(fig('drive-miles') * MILE)} km, a year.`,
    'Multiply by 50.',
  ],
);
one(
  'Everyday',
  'gas',
  'How many liters of gasoline does an average US driver burn in a decade?',
  ((fig('drive-miles') * 10) / fig('fuel-economy')) * GALLON,
  'liters',
  [
    `About ${r(fig('drive-miles') * 10)} miles in ten years.`,
    `At ${f(fig('fuel-economy'))} miles per gallon that is ${r((fig('drive-miles') * 10) / fig('fuel-economy'))} gallons of 3.8 liters each.`,
  ],
);
one(
  'Everyday',
  'tires',
  'How many times does a car tire turn during its 80,000 km life?',
  80e6 / roll('tire-width'),
  'turns',
  [
    `A typical tire rolls about ${r(roll('tire-width'))} meters per turn.`,
    `Divide 80 million meters by ${r(roll('tire-width'))}.`,
  ],
);

one(
  'Everyday',
  'keys',
  'A novelist types 500 words a day. About how many keystrokes is that in a year?',
  500 * fig('keystrokes') * 365,
  'keystrokes',
  [
    `Typing speed counts ${f(fig('keystrokes'))} keystrokes per word, space included.`,
    `That is ${f(500 * fig('keystrokes'))} a day.`,
  ],
);
one(
  'Everyday',
  'eggs',
  'How many table eggs are produced in the United States each day?',
  fig('us-eggs') / 365,
  'eggs',
  [`US farms produce about ${f(fig('us-eggs'))} table eggs a year.`, 'Divide by 365.'],
);
one(
  'Everyday',
  'mail',
  'How many pieces of mail does the US Postal Service handle on an average day?',
  fig('mail-rate'),
  'pieces',
  [
    `In 2025 USPS handled about ${r(fig('mail-rate') / 1440)} pieces every minute.`,
    'A day has 1,440 minutes.',
  ],
);
one(
  'Everyday',
  'flights',
  'How many passengers pass through US airport security on an average day?',
  fig('tsa-screened') / 365,
  'passengers',
  [`The TSA screened about ${f(fig('tsa-screened'))} people in 2024.`, 'Divide by 365.'],
);
one(
  'Everyday',
  'worldflights',
  'About how many airline passengers fly worldwide on an average day?',
  fig('world-air') / 365,
  'passengers',
  [`Airlines carried about ${f(fig('world-air'))} passengers in 2019.`, 'Divide by 365.'],
);
one(
  'Everyday',
  'births-world',
  'About how many babies are born worldwide every hour?',
  fig('world-births') / 8760,
  'babies',
  [`About ${f(fig('world-births'))} babies are born each year.`, 'Divide by 8,760 hours.'],
);
one(
  'Everyday',
  'oil',
  'How many liters of oil does the world use every second?',
  (fig('oil-use') * 159) / 86400,
  'liters',
  [
    `The world uses about ${f(fig('oil-use'))} barrels a day.`,
    'A barrel is 159 liters, and a day is 86,400 seconds.',
  ],
);
one(
  'Everyday',
  'cars',
  "Allowing 4.5 meters each, how many kilometers long would a line of all the world's motor vehicles be?",
  (fig('vehicles') * 4.5) / 1000,
  'kilometers',
  [
    `There are roughly ${f(fig('vehicles'))} motor vehicles in the world.`,
    'Give each one 4.5 meters.',
  ],
);
one(
  'Everyday',
  'banana',
  "How many bananas would supply an adult's food energy for one day?",
  fig('calories') / fig('banana-energy'),
  'bananas',
  [
    `An adult needs about ${f(fig('calories'))} calories a day.`,
    `A medium banana has about ${f(fig('banana-energy'))} calories.`,
  ],
);

one(
  'Everyday',
  'wheat',
  'How many kilograms of wheat does one hectare of farmland yield in a typical year worldwide?',
  fig('wheat-yield'),
  'kilograms',
  [
    `The world average yield is about ${r(fig('wheat-yield') / 1000, 2)} tonnes per hectare.`,
    'A hectare is 100 m by 100 m.',
  ],
);
one(
  'Everyday',
  'crowd-earth',
  'Giving each person one square meter, how many square kilometers would all humans stand in?',
  K.people / 1e6,
  'square kilometers',
  [
    `There are about ${r(K.people, 2)} people.`,
    'A square kilometer holds a million square meters.',
  ],
);
one(
  'Everyday',
  'hand-earth',
  'If everyone on Earth held hands in one line, 1.5 m each, how many times would it wrap around the equator?',
  (K.people * 1.5) / 1000 / K.equator,
  'times',
  [
    'Give each person 1.5 m with arms out.',
    `${r(K.people, 2)} people stretch about ${r((K.people * 1.5) / 1000, 2)} km.`,
    `The equator is about ${r(K.equator, 2)} km.`,
  ],
);
one(
  'Everyday',
  'books',
  'At 3 cm per book, how many kilometers of shelving would the books of the Library of Congress fill?',
  (fig('loc-books') * 0.03) / 1000,
  'kilometers',
  [
    `The library holds about ${f(fig('loc-books'))} cataloged books.`,
    'Give each book 3 cm of shelf.',
  ],
);
one(
  'Everyday',
  'wiki',
  'Reading one article every 10 minutes around the clock, how many years would all of English Wikipedia take?',
  (fig('wiki-articles') * 10) / YR_MIN,
  'years',
  [
    `English Wikipedia has about ${f(fig('wiki-articles'))} articles.`,
    'You would read 144 a day, about 52,600 a year.',
  ],
);
one(
  'Everyday',
  'bricks',
  'About how many standard bricks are in a solid wall 10 m long, 2 m high, and one brick thick?',
  (10 / fig('brick-length')) * (2 / fig('brick-height')),
  'bricks',
  [
    `With mortar, each brick face is about ${f(fig('brick-length') * 100)} × ${f(fig('brick-height') * 100)} cm.`,
    `That is about ${r(1 / (fig('brick-length') * fig('brick-height')), 2)} bricks per square meter over 20 square meters.`,
  ],
);

one(
  'Everyday',
  'airweight',
  'How many kilograms does the air in a 5 × 4 × 2.5 meter room weigh?',
  50 * fig('air-density'),
  'kilograms',
  [
    'The room holds 50 cubic meters.',
    `Air weighs about ${f(fig('air-density'))} kg per cubic meter.`,
  ],
);
one(
  'Everyday',
  'snow',
  'How many tonnes does 30 cm of fresh snow weigh on a 100 square meter roof?',
  (30 * K.water) / fig('snow-ratio') / 1000,
  'tonnes',
  [
    'That is 30 cubic meters of snow.',
    `On average ${f(fig('snow-ratio'))} cm of snow holds 1 cm of water, so about ${r(K.water / fig('snow-ratio'), 2)} kg per cubic meter.`,
  ],
);

// ---------- Sport ----------

one(
  'Sport',
  'bolt',
  'If Usain Bolt could hold his 100 m record pace for a whole marathon, how many minutes would it take?',
  (((K.marathon * 1000) / 100) * fig('bolt-record')) / 60,
  'minutes',
  [
    `His record is ${f(fig('bolt-record'))} seconds per 100 m.`,
    `A marathon is about ${r(K.marathon * 10)} of those.`,
  ],
);
one(
  'Sport',
  'swim',
  'How many lengths of an Olympic pool add up to a marathon?',
  (K.marathon * 1000) / fig('pool-length'),
  'lengths',
  [
    `A marathon is ${f(K.marathon * 1000)} m.`,
    `An Olympic pool is ${f(fig('pool-length'))} m long.`,
  ],
);
one(
  'Sport',
  'channel',
  'How many lengths of an Olympic pool equal a swim across the English Channel?',
  (fig('dover-width') * 1000) / fig('pool-length'),
  'lengths',
  [
    `The shortest crossing is about ${f(fig('dover-width'))} km.`,
    `Each length is ${f(fig('pool-length'))} m.`,
  ],
);
one(
  'Sport',
  'golf',
  'How many golf balls lined up would stretch the length of a 400-meter hole?',
  400 / fig('golf-width'),
  'golf balls',
  [
    `A golf ball is ${f(fig('golf-width') * 100)} cm across.`,
    `About ${r(1 / fig('golf-width'), 2)} balls fit in a meter.`,
  ],
);
one(
  'Sport',
  'tour',
  'About how many pedal revolutions does a rider make over a whole Tour de France?',
  fig('tour-hours') * 60 * fig('cadence'),
  'revolutions',
  [
    `The 2024 Tour de France winner rode for about ${r(fig('tour-hours'))} hours.`,
    `Riders turn the pedals about ${f(fig('cadence'))} times a minute.`,
  ],
);
one(
  'Sport',
  'soccer',
  'How many kilometers does a professional midfielder run over a 38-game season?',
  fig('soccer-run') * 38,
  'kilometers',
  [`Top players cover about ${f(fig('soccer-run'))} km a match.`, 'Multiply by 38.'],
);
one(
  'Sport',
  'baseball',
  `How many baseballs laid side by side would span the ${r(fig('base-gap'))} meters between bases?`,
  fig('base-gap') / fig('baseball-width'),
  'baseballs',
  [
    `A baseball is about ${f(fig('baseball-width') * 100)} cm across.`,
    `The bases are ${r(fig('base-gap'))} m apart.`,
  ],
);
one(
  'Sport',
  'everest-stairs',
  'Climbing 10 floors a day, how many days would it take to climb the height of Everest?',
  fig('everest-height') / (10 * fig('storey-height')),
  'days',
  [
    `Everest is ${f(fig('everest-height'))} m tall.`,
    `Ten floors is about ${f(10 * fig('storey-height'))} meters.`,
  ],
);
one(
  'Sport',
  'track',
  "Running one 400 m lap a day, how many years would it take to cover the length of Earth's equator?",
  K.equator / 0.4 / 365.25,
  'years',
  [
    `The equator is about ${f(K.equator)} km, or ${f(K.equator / 0.4)} laps.`,
    'Divide by 365 laps a year.',
  ],
);
one(
  'Sport',
  'pingpong',
  'About how many table tennis balls would fill a one-cubic-meter box?',
  fig('packing') / ((Math.PI / 6) * fig('pingpong-width') ** 3),
  'balls',
  [
    `Each ball is ${f(fig('pingpong-width') * 100)} cm across, about ${r((Math.PI / 6) * fig('pingpong-width') ** 3 * 1e6)} cubic cm.`,
    `Loosely packed balls fill about ${f(fig('packing') * 100)}% of the space.`,
  ],
);
one(
  'Sport',
  'court-people',
  'How many people could stand on a basketball court at four per square meter?',
  fig('court-area') * 4,
  'people',
  [`An international court covers ${f(fig('court-area'))} square meters.`, 'Multiply by 4.'],
);

// ---------- More Earth ----------

one(
  'Earth',
  'sahara',
  'How many soccer pitches would fit in the Sahara?',
  (fig('sahara-area') * 1e6) / K.pitch,
  'pitches',
  [
    `The Sahara covers about ${f(fig('sahara-area'))} square km.`,
    `About ${r(1e6 / K.pitch, 2)} pitches fit in a square km.`,
  ],
);
one(
  'Earth',
  'plates',
  `Tectonic plates drift about ${f(fig('plate-drift'))} cm a year. How many kilometers is that in 10 million years?`,
  (fig('plate-drift') * 1e7) / 1e5,
  'kilometers',
  [
    `${f(fig('plate-drift'))} cm a year is ${f(fig('plate-drift') * 10)} km per million years.`,
    'Multiply by 10.',
  ],
);
one(
  'Earth',
  'core',
  'Dropping at 10 km/h, how many days would it take to reach the center of Earth?',
  fig('earth-radius') / 240,
  'days',
  [
    `Earth's center is about ${f(fig('earth-radius'))} km down.`,
    'At 10 km/h you cover 240 km a day.',
  ],
);
one(
  'Earth',
  'lightning',
  'About how many lightning flashes happen on Earth in a day?',
  fig('lightning-rate') * 86400,
  'flashes',
  [
    `Satellites count about ${f(fig('lightning-rate'))} flashes a second worldwide.`,
    'A day has 86,400 seconds.',
  ],
);
one(
  'Earth',
  'greenland',
  'How many Olympic pools could the Greenland ice sheet fill?',
  (fig('greenland-ice') * 1e9) / K.pool,
  'pools',
  [
    `Greenland holds about ${f(fig('greenland-ice'))} cubic km of ice.`,
    `A cubic km equals ${f(1e9 / K.pool)} Olympic pools.`,
  ],
);
one(
  'Earth',
  'wall',
  'Walking 30 km a day, how many days would it take to walk every section of the Great Wall of China?',
  fig('wall-length') / 30,
  'days',
  [`A 2012 survey measured about ${r(fig('wall-length'))} km of walls in all.`, 'Divide by 30.'],
);
one(
  'Earth',
  'sound-earth',
  'How many hours would sound take to travel once around the equator?',
  (K.equator * 1000) / fig('sound-speed') / 3600,
  'hours',
  [
    `The equator is about ${f(K.equator)} km.`,
    `Sound travels about ${f(Math.round(fig('sound-speed') * 3.6))} km/h.`,
  ],
);
one(
  'Earth',
  'light-earth',
  'How many times could light circle Earth in one second?',
  LIGHT_SPEED / K.equator,
  'times',
  ['Light travels 299,792 km in a second.', `The equator is ${f(K.equator)} km.`],
);
one(
  'Earth',
  'jet',
  'Flying nonstop at 900 km/h, how many hours would a lap of the equator take?',
  K.equator / 900,
  'hours',
  [`The equator is about ${f(K.equator)} km.`, 'Divide by 900.'],
);

// ---------- More one-offs ----------

one(
  'Space',
  'moon-earths',
  'About how many Moons would fit inside Earth by volume?',
  (K.earth / K.moonWide) ** 3,
  'Moons',
  [
    `Earth is about ${r(K.earth / K.moonWide)} times as wide as the Moon.`,
    'Cube that ratio to compare volumes.',
  ],
);
one(
  'Space',
  'mars-signal',
  'When Mars is 225 million km from Earth, how many minutes does a radio message take to get there?',
  225e6 / 299792 / 60,
  'minutes',
  ['Radio travels at about 300,000 km per second.', 'That works out to 18 million km a minute.'],
  MATH,
);
one(
  'Space',
  'apollo',
  'Apollo 11 took about three days to reach the Moon. What was its average speed in km/h?',
  K.moon / fig('apollo-transit'),
  'km/h',
  [
    `The Moon is about ${f(K.moon)} km away.`,
    `The trip to lunar orbit took about ${r(fig('apollo-transit'), 2)} hours.`,
  ],
);
one(
  'Space',
  'galaxy',
  'How many years would light need to cross the Milky Way?',
  fig('galaxy-width'),
  'years',
  [
    `The disk of the Milky Way is about ${f(fig('galaxy-width'))} light-years across.`,
    'Light covers one light-year each year.',
  ],
);
one(
  'Space',
  'galyear',
  'How many trips around the center of the Milky Way has the Sun made in its lifetime?',
  fig('sun-age') / fig('galaxy-lap'),
  'trips',
  [
    `The Sun is about ${f(fig('sun-age'))} years old.`,
    `One lap of the galaxy takes about ${f(fig('galaxy-lap'))} years.`,
  ],
);
one(
  'Space',
  'jupiter-day',
  'How many times does Jupiter spin during one Earth week?',
  168 / fig('jupiter-day'),
  'turns',
  [`A day on Jupiter lasts about ${f(fig('jupiter-day'))} hours.`, 'A week has 168 hours.'],
);
one(
  'Space',
  'saturn-rings',
  "How many Earths side by side would span Saturn's main rings?",
  (2 * fig('saturn-rings')) / K.earth,
  'Earths',
  [
    `Saturn's main rings stretch about ${f(2 * fig('saturn-rings'))} km across.`,
    `Earth is about ${f(Math.round(K.earth / 10) * 10)} km across.`,
  ],
);
one(
  'Space',
  'hubble',
  'How many orbits did the Hubble Space Telescope complete in its first 30 years?',
  (30 * 365.25 * 1440) / fig('hubble-orbit'),
  'orbits',
  [
    `Hubble circles Earth about every ${f(fig('hubble-orbit'))} minutes.`,
    `That is about ${r(1440 / fig('hubble-orbit'), 2)} orbits a day, or ${r((365.25 * 1440) / fig('hubble-orbit'), 2)} a year.`,
  ],
);
one(
  'Space',
  'stars-count',
  `Counting one star per second, how many years would it take to count ${f(fig('galaxy-stars'))} stars in the Milky Way?`,
  fig('galaxy-stars') / 31557600,
  'years',
  [
    'A year has about 31.6 million seconds.',
    `A billion seconds is about 32 years, so multiply by ${f(fig('galaxy-stars') / 1e9)}.`,
  ],
);

one(
  'Earth',
  'kola',
  'How many Empire State Buildings stacked up would fill the depth of the deepest hole ever drilled?',
  fig('kola-depth') / fig('empire-height'),
  'buildings',
  [
    `The Kola Superdeep Borehole in Russia reached about ${f(fig('kola-depth'))} m.`,
    `The Empire State Building is ${f(fig('empire-height'))} m to its tip.`,
  ],
);
one(
  'Earth',
  'hawaii-move',
  `The Pacific Plate carries Hawaii about ${f(fig('hawaii-drift'))} cm a year. How many kilometers is that in 5 million years?`,
  (fig('hawaii-drift') * 5e6) / 1e5,
  'kilometers',
  [
    `${f(fig('hawaii-drift'))} cm a year is ${f(fig('hawaii-drift') * 10)} km every million years.`,
    'Multiply by 5.',
  ],
);
one(
  'Earth',
  'amazon-day',
  'How many cubic kilometers of water does the Amazon River pour into the sea in a day?',
  (fig('amazon-flow') * 86400) / 1e9,
  'cubic kilometers',
  [
    `The Amazon carries about ${f(fig('amazon-flow'))} cubic meters a second.`,
    'A cubic kilometer is a billion cubic meters.',
  ],
);
one(
  'Earth',
  'baikal',
  'How many years of flow from the Niagara River would it take to fill Lake Baikal?',
  (fig('baikal-volume') * 1e9) / fig('niagara-river-flow') / 31557600,
  'years',
  [
    `Lake Baikal holds about ${f(fig('baikal-volume'))} cubic km.`,
    `The Niagara River carries about ${r(fig('niagara-river-flow'), 2)} cubic meters a second.`,
    `That is about ${r((fig('niagara-river-flow') * 31557600) / 1e9)} cubic km a year.`,
  ],
);
one(
  'Earth',
  'canyon',
  'How many Statues of Liberty stacked up would reach from the bottom of the Grand Canyon to the rim?',
  fig('canyon-depth') / fig('liberty-height'),
  'statues',
  [
    `The canyon averages about ${f(fig('canyon-depth'))} m deep.`,
    `The Statue of Liberty is ${f(fig('liberty-height'))} m from ground to torch.`,
  ],
);
one(
  'Earth',
  'dead-sea',
  'About how many kilograms of salt are dissolved in one cubic meter of seawater?',
  (K.water * fig('sea-salt')) / 100,
  'kilograms',
  [
    `A cubic meter of water is about ${f(K.water)} kg.`,
    `Seawater is about ${f(fig('sea-salt'))}% salt.`,
  ],
);
one(
  'Earth',
  'fresh',
  'Of every 10,000 liters of water on Earth, about how many liters are fresh water?',
  100 * fig('fresh-share'),
  'liters',
  [
    `Only about ${f(fig('fresh-share'))}% of Earth's water is fresh.`,
    'Most of that is locked in ice and underground.',
  ],
);
one(
  'Earth',
  'land-share',
  'If all the land on Earth were divided equally, how many soccer pitches would each person get?',
  (fig('land-area') * 1e6) / K.people / K.pitch,
  'pitches',
  [
    `Earth has about ${f(fig('land-area'))} square km of land.`,
    `Shared by ${r(K.people, 2)} people, that is about ${r((fig('land-area') * 1e6) / K.people)} square meters each.`,
    `A pitch is about ${f(K.pitch)} square meters.`,
  ],
);

one(
  'Nature',
  'redwood',
  'How many double-decker buses stacked up would match the tallest known tree?',
  fig('hyperion-height') / fig('decker-height'),
  'buses',
  [
    `Hyperion, a coast redwood, is about ${f(fig('hyperion-height'))} m tall.`,
    `A London double-decker is about ${f(fig('decker-height'))} m tall.`,
  ],
);
one(
  'Nature',
  'sequoia',
  "About how many baths' worth of water would match the volume of wood in the trunk of General Sherman, the largest tree?",
  (fig('sherman-volume') * 1000) / K.bath,
  'baths',
  [
    `Its trunk holds about ${f(fig('sherman-volume'))} cubic meters.`,
    `A bath takes about ${f(K.bath / 1000)} cubic meters.`,
  ],
);
one(
  'Nature',
  'cattle',
  'About how many cattle are there in the world for every 100 people?',
  (fig('cattle') / K.people) * 100,
  'cattle',
  [
    `There are roughly ${f(fig('cattle'))} cattle worldwide.`,
    `That compares with about ${r(K.people, 2)} people.`,
  ],
);
one(
  'Nature',
  'godwit',
  'A bar-tailed godwit flew about 13,500 km nonstop in 11 days. What was its average speed in km/h?',
  fig('godwit-flight') / (11 * 24),
  'km/h',
  ['Eleven days is 264 hours.', `Divide ${f(fig('godwit-flight'))} km by 264.`],
);
one(
  'Nature',
  'bamboo',
  `The fastest bamboo grows about ${f(Math.round(fig('bamboo-growth') / 10) * 10)} cm a day. How many days would it need to grow as tall as a 10-story building?`,
  (10 * fig('storey-height') * 100) / fig('bamboo-growth'),
  'days',
  [
    `Ten stories is about ${f(10 * fig('storey-height'))} m, or ${f(1000 * fig('storey-height'))} cm.`,
    `Divide by ${f(Math.round(fig('bamboo-growth') / 10) * 10)} cm a day.`,
  ],
);
one(
  'Nature',
  'cicada',
  'How many days does a 17-year periodical cicada spend underground?',
  17 * 365.25,
  'days',
  ['Each year has about 365 days.', 'Multiply by 17.'],
  MATH,
);

one(
  'Body',
  'bones',
  'How many bones are there altogether in a classroom of 30 adults?',
  30 * fig('bones'),
  'bones',
  [`An adult skeleton has ${f(fig('bones'))} bones.`, 'Multiply by 30.'],
);
one(
  'Body',
  'teeth',
  'How many teeth are there altogether among 1,000 adults with a full set, wisdom teeth included?',
  1000 * fig('teeth'),
  'teeth',
  [`A full adult set has ${f(fig('teeth'))} teeth.`, 'Multiply by 1,000.'],
);
one(
  'Body',
  'blood-town',
  'How many liters of blood are flowing in a town of 10,000 adults?',
  10000 * fig('blood-volume'),
  'liters',
  [`An adult has about ${f(fig('blood-volume'))} liters of blood.`, 'Multiply by 10,000.'],
);
one(
  'Body',
  'meals',
  'Eating three meals a day, how many meals do you eat between ages 20 and 70?',
  3 * 365.25 * 50,
  'meals',
  ['That is about 1,096 meals a year.', 'Multiply by 50 years.'],
  MATH,
);
one(
  'Body',
  'walk-work',
  'A nurse walks 8 km per shift. How many kilometers is that over 200 shifts a year for 25 years?',
  8 * 200 * 25,
  'kilometers',
  ['That is 1,600 km a year.', 'Multiply by 25 years.'],
  MATH,
);
one(
  'Body',
  'heart-day',
  'About how many times does your heart beat during a two-hour film?',
  fig('heart-rate') * 120,
  'beats',
  [
    `A resting heart beats about ${f(fig('heart-rate'))} times a minute.`,
    'Two hours is 120 minutes.',
  ],
);
one(
  'Body',
  'speak-books',
  'If everything an average person said in a year were printed, about how many 80,000-word books would it fill?',
  (fig('words-spoken') * 365) / 80000,
  'books',
  [
    `Adults speak roughly ${f(fig('words-spoken'))} words a day.`,
    `That is about ${r(fig('words-spoken') * 365, 2)} words a year.`,
  ],
);

one(
  'Money',
  'nickels',
  'How many kilograms does $500 in US nickels weigh?',
  (10000 * fig('nickel-mass')) / 1000,
  'kilograms',
  ['That is 10,000 nickels.', `Each nickel weighs exactly ${f(fig('nickel-mass'))} grams.`],
);
one(
  'Money',
  'dimes',
  'How many US dimes laid edge to edge would stretch one kilometer?',
  1e6 / fig('dime-width'),
  'dimes',
  [
    `A dime is ${f(fig('dime-width'))} mm across.`,
    `About ${r(1000 / fig('dime-width'), 2)} dimes fit in a meter.`,
  ],
);
one(
  'Money',
  'interest',
  'Growing 7% a year, about how many dollars does $1,000 become after 50 years?',
  1000 * 1.07 ** 50,
  'dollars',
  ['At 7%, money doubles about every 10 years.', 'Five doublings multiplies it by about 30.'],
  MATH,
);
one(
  'Money',
  'billion-sec',
  'If you had saved $10,000 every day since the year 1 AD, about how many dollars would you have now?',
  10000 * 365.25 * 2026,
  'dollars',
  ['That is about 740,000 days.', 'Multiply by $10,000.'],
  MATH,
);
one(
  'Money',
  'hundred',
  'How many kilograms would a billion dollars weigh in $100 bills?',
  (1e7 * fig('bill-mass')) / 1000,
  'kilograms',
  ['That is 10 million bills.', `Each weighs about ${f(fig('bill-mass'))} gram.`],
);
one(
  'Money',
  'rent',
  'Paying $1,500 a month in rent, how many dollars do you pay over 30 years?',
  1500 * 360,
  'dollars',
  ['That is $18,000 a year.', 'Multiply by 30.'],
  MATH,
);

one(
  'Time',
  'minutes-week',
  'How many minutes are in a four-week vacation?',
  28 * 1440,
  'minutes',
  ['A day has 1,440 minutes.', 'Multiply by 28.'],
  MATH,
);
one(
  'Time',
  'work-hours',
  'Working 40 hours a week for 48 weeks a year, how many hours do you work in 40 years?',
  40 * 48 * 40,
  'hours',
  ['That is 1,920 hours a year.', 'Multiply by 40.'],
  MATH,
);
one(
  'Time',
  'school',
  'Spending 6 hours in class for 180 days a year, how many hours of class is 12 years of school?',
  6 * 180 * 12,
  'hours',
  ['That is 1,080 hours a year.', 'Multiply by 12.'],
  MATH,
);
one(
  'Time',
  'rome',
  'About how many days are in 1,000 years?',
  365242,
  'days',
  ['A calendar year averages about 365.24 days.', 'Multiply by 1,000.'],
  MATH,
);
one(
  'Time',
  'tv',
  'Watching one 45-minute episode a day, how many full days of viewing is that in 10 years?',
  (45 * 3652) / 1440,
  'days',
  ['That is about 164,000 minutes.', 'Divide by 1,440 minutes in a day.'],
  MATH,
);

one(
  'Everyday',
  'container',
  `How many 12-meter shipping containers end to end would stretch from London to Edinburgh, about ${f(apart('London', 'Edinburgh'))} km?`,
  (apart('London', 'Edinburgh') * 1000) / fig('container-long'),
  'containers',
  [
    `A standard 40-foot container is ${f(fig('container-long'))} m long.`,
    `About ${r(1000 / fig('container-long'), 2)} fit in a kilometer.`,
  ],
);
one(
  'Everyday',
  'ship',
  'A container ship carrying 20,000 twenty-foot containers unloads them into one line. How many kilometers long is it?',
  (20000 * fig('container-length')) / 1000,
  'kilometers',
  [`A twenty-foot container is about ${f(fig('container-length'))} m long.`, 'Multiply by 20,000.'],
);

one(
  'Everyday',
  'wifi',
  'How many hours would a 100 megabit-per-second connection take to download 1 terabyte?',
  8e6 / 100 / 3600,
  'hours',
  ['A terabyte is 8 million megabits.', 'At 100 per second that takes 80,000 seconds.'],
  MATH,
);
one(
  'Everyday',
  'pixels',
  'How many pixels are on a 4K television screen?',
  fig('uhd-width') * fig('uhd-height'),
  'pixels',
  [
    `A 4K UHD screen is ${f(fig('uhd-width'))} pixels wide and ${f(fig('uhd-height'))} tall.`,
    'Multiply the two.',
  ],
);
one(
  'Everyday',
  'frames',
  'How many individual frames are in a two-hour film shot at 24 frames per second?',
  24 * 7200,
  'frames',
  ['Two hours is 7,200 seconds.', 'Multiply by 24.'],
  MATH,
);
one(
  'Everyday',
  'vinyl',
  'How many times does an LP record turn while playing a 20-minute side?',
  fig('lp-speed') * 20,
  'turns',
  [`An LP spins at ${r(fig('lp-speed'))} revolutions a minute.`, 'Multiply by 20.'],
);
one(
  'Everyday',
  'engine',
  'How many times does a car engine turn over during a 3-hour highway drive?',
  fig('engine-rpm') * 180,
  'turns',
  [
    `Cruising engines run around ${f(fig('engine-rpm'))} revolutions a minute.`,
    'Three hours is 180 minutes.',
  ],
);

one(
  'Everyday',
  'a4',
  'How many square meters would 10 reams of A4 paper cover, laid flat?',
  10 * fig('ream') * fig('a4-area'),
  'square meters',
  [
    `Ten reams is ${f(10 * fig('ream'))} sheets.`,
    `One square meter takes ${f(1 / fig('a4-area'))} A4 sheets.`,
  ],
);
one(
  'Everyday',
  'a4w',
  'How many kilograms do 100,000 sheets of standard A4 office paper weigh?',
  (100000 * fig('paper-mass')) / 1000,
  'kilograms',
  [
    'A4 is one sixteenth of a square meter.',
    `At ${r(fig('paper-mass') / fig('a4-area'))} grams per square meter, each sheet weighs ${f(fig('paper-mass'))} grams.`,
  ],
);
one(
  'Everyday',
  'handshakes',
  'If 100 people at a party each shake hands once with everyone else, how many handshakes happen?',
  4950,
  'handshakes',
  ['Each of 100 people shakes 99 hands.', 'Halve 9,900 so no handshake is counted twice.'],
  MATH,
);
one(
  'Everyday',
  'fold',
  'Folding a 0.1 mm sheet of paper in half 20 times would, in theory, make it how many meters thick?',
  0.0001 * 2 ** 20,
  'meters',
  ['Each fold doubles the thickness.', 'Twenty doublings multiply 0.0001 m by about 1.05 million.'],
  MATH,
);
one(
  'Everyday',
  'electric-home',
  'How many kilowatt-hours does an average US home use in a month?',
  fig('home-power') / 12,
  'kilowatt-hours',
  [`The average US household buys about ${r(fig('home-power'))} kWh a year.`, 'Divide by 12.'],
);
one(
  'Everyday',
  'co2car',
  'How many kilograms of CO2 come from burning a full 50-liter tank of gasoline?',
  50 * fig('fuel-co2'),
  'kilograms',
  [
    `Each liter of gasoline produces about ${f(fig('fuel-co2'))} kg of CO2.`,
    'It weighs more than the fuel because it takes oxygen from the air.',
  ],
);
one(
  'Everyday',
  'choc',
  'How many 250-calorie candy bars hold the food energy an adult uses in a year?',
  (fig('calories') * 365) / 250,
  'bars',
  [
    `About ${f(fig('calories'))} calories a day is roughly ${r(fig('calories') * 365, 2)} a year.`,
    'Divide by 250.',
  ],
);
one(
  'Everyday',
  'water-life',
  "Drinking 2 liters of water a day, how many baths' worth is that over 75 years?",
  (2 * 365.25 * 75) / K.bath,
  'baths',
  ['That adds up to about 55,000 liters.', `A bath takes about ${f(K.bath)} liters.`],
);

one(
  'Sport',
  'swim-year',
  'Swimming 40 lengths of a 25 m pool three times a week, how many kilometers do you swim in a year?',
  156,
  'kilometers',
  ['Each swim is 1 km.', 'Three a week for 52 weeks.'],
  MATH,
);
one(
  'Sport',
  'indy',
  'At an average 300 km/h, how many minutes does a 500-mile motor race take?',
  (804.7 / 300) * 60,
  'minutes',
  ['500 miles is about 805 km.', 'At 300 km/h that takes about 2.7 hours.'],
  MATH,
);
one(
  'Sport',
  'mlb',
  'How many regular-season games do all 30 Major League Baseball teams play in a year, counting each game once?',
  (30 * fig('mlb-games')) / 2,
  'games',
  [
    `Each team plays ${f(fig('mlb-games'))} games.`,
    'Multiply by 30 and halve, since two teams share each game.',
  ],
);
one(
  'Sport',
  'cricket',
  'How many legal deliveries are bowled in a full one-day international with 50 overs per side?',
  100 * fig('over-balls'),
  'deliveries',
  [`An over has ${f(fig('over-balls'))} deliveries.`, 'Two innings of 50 overs make 100 overs.'],
);
one(
  'Sport',
  'track-laps',
  'How many laps of a standard 400 m running track make up a marathon?',
  (K.marathon * 1000) / 400,
  'laps',
  [`A marathon is ${f(K.marathon * 1000)} m.`, 'Divide by 400.'],
);
one(
  'Sport',
  'bike-wheel',
  'How many times does a road bike wheel turn in a 100 km ride?',
  100000 / roll('bike-wheel'),
  'turns',
  [
    `A road wheel rolls about ${r(roll('bike-wheel'), 2)} m per turn.`,
    `Divide 100,000 m by ${r(roll('bike-wheel'), 2)}.`,
  ],
);
one(
  'Sport',
  'chess-sq',
  'How many squares of any size are on a chessboard?',
  204,
  'squares',
  [
    'Count 64 small ones, 49 of size 2×2, 36 of 3×3, and so on.',
    'Add the squares from 1 up to 64.',
  ],
  MATH,
);

// ---------- Scaled everyday templates ----------

// phrase, per-day amount, unit, working, topic
const RATES: [string, () => number, string, (rate: number) => string, string][] = [
  [
    'heartbeats does an adult have',
    () => fig('heart-rate') * 1440,
    'beats',
    (d) => `About ${f(fig('heart-rate'))} beats a minute is roughly ${r(d)} a day.`,
    'Body',
  ],
  [
    'breaths does an adult take',
    () => fig('breath-rate') * 1440,
    'breaths',
    (d) => `About ${f(fig('breath-rate'))} breaths a minute is roughly ${f(d)} a day.`,
    'Body',
  ],
  [
    'calories does an adult eat',
    () => fig('calories'),
    'calories',
    (d) => `An adult eats roughly ${f(d)} calories a day.`,
    'Body',
  ],
  [
    'hours does an adult spend asleep',
    () => fig('sleep-need'),
    'hours',
    (d) => `Adults sleep about ${f(d)} hours a night.`,
    'Body',
  ],
  [
    'kilometers does Earth travel around the Sun',
    () => fig('earth-speed') * 86400,
    'kilometers',
    (d) => `At about ${r(fig('earth-speed'), 2)} km/s, Earth covers ${r(d, 2)} km a day.`,
    'Space',
  ],
  [
    'barrels of oil does the world consume',
    () => fig('oil-use'),
    'barrels',
    (d) => `The world uses about ${f(d)} barrels a day.`,
    'Everyday',
  ],
  [
    'babies are born worldwide',
    () => fig('world-births') / 365,
    'babies',
    (d) => `About ${r(d, 2)} babies are born each day.`,
    'People',
  ],
  [
    'orbits around Earth does the Moon complete',
    () => 1 / fig('moon-orbit'),
    'orbits',
    () => `The Moon orbits Earth every ${r(fig('moon-orbit'))} days.`,
    'Space',
  ],
  [
    'high tides does a coast with twice-daily tides get',
    () => 24 / fig('tide-gap'),
    'high tides',
    () => `High tides come about every ${r(fig('tide-gap'))} hours, just under two a day.`,
    'Earth',
  ],
  [
    'millimeters do fingernails grow',
    () => (fig('nail-growth') * 12) / 365.25,
    'millimeters',
    (d) => `Fingernails grow about ${f(fig('nail-growth'))} mm a month, or ${r(d)} mm a day.`,
    'Body',
  ],
  [
    'centimeters farther from Earth does the Moon drift',
    () => fig('moon-drift') / 365.25,
    'centimeters',
    () => `The Moon recedes about ${f(fig('moon-drift'))} cm a year.`,
    'Space',
  ],
];
const SPANS: [string, number][] = [
  ['in a 30-day month', 30],
  ['in 100 days', 100],
  ['in a year', 365],
  ['in a decade', 3652],
  ['in 80 years', 29220],
];
for (const [what, perDay, unit, why, topic] of RATES) {
  const q = family(topic, `rate-${what}`);
  const rate = perDay();
  // Human habits and today's rates only stretch so far.
  const most = /oil|babies/.test(what) ? 400 : 30000;
  for (const [span, d] of some(
    SPANS.filter(([, d]) => d <= most && rate * d >= 5),
    2,
  ))
    q(`About how many ${what} ${span}?`, perDay() * d, unit, [
      why(rate),
      `Count that over ${f(d)} days.`,
    ]);
}

// Comparing weights of familiar things, in kilograms.
const HEAVY: Named[] = [
  ['a blue whale', 'whale-mass'],
  ['an African elephant', 'elephant-mass'],
  ['the Liberty Bell', 'bell-mass'],
  ['a fully loaded Boeing 747', 'jumbo-mass'],
  ['the Eiffel Tower', 'eiffel-mass'],
  ['a concert grand piano', 'piano-mass'],
  ['a hippopotamus', 'hippo-mass'],
  ['the International Space Station', 'iss-mass'],
];
const LIGHT: [string, string, () => number][] = [
  ['medium apples', 'one apple', () => fig('apple-mass')],
  ['tennis balls', 'one ball', () => fig('tennis-mass')],
  ['US quarters', 'one quarter', () => fig('quarter-mass') / 1000],
  ['large eggs', 'one egg', () => fig('egg-mass')],
  ['liters of milk', 'one liter', () => fig('milk-density')],
  ['basketballs', 'one ball', () => fig('basketball-mass')],
  ['sheets of printer paper', 'one sheet', () => fig('paper-mass') / 1000],
  ['soccer balls', 'one ball', () => fig('soccer-mass')],
  ['baseballs', 'one ball', () => fig('baseball-mass')],
  ['cricket balls', 'one ball', () => fig('cricket-mass')],
];
const mass = (kg: number) =>
  kg >= 10000 ? `${f(kg / 1000)} tonnes` : kg >= 1 ? `${f(kg)} kg` : `${f(sig(kg * 1000))} grams`;
{
  const q = family('Measure', 'weigh');
  const lights = random.shuffle(LIGHT);
  for (let i = 0; i < 16; i++) {
    const [h, id] = HEAVY[i % HEAVY.length];
    const [l, each, light] = lights[(i + Math.floor(i / 8) * 3) % lights.length];
    const hw = fig(id);
    const lw = light();
    const unit = l.replace(/^(US|medium|large) /, '').replace(' of printer paper', '');
    q(
      `About how many ${l} weigh as much as ${h}?`,
      hw / lw,
      unit,
      [`${h} weighs about ${mass(hw)}.`, `${each} weighs about ${mass(lw)}.`],
      [h, l],
    );
  }
}

// ---------- Later additions, after every random draw ----------

giraffes(['K2', 'k2']);
stackPeople(['the Shanghai Tower', 'shanghai-tower']);
marathons(['the Ganges', 'ganges']);
endToEnd(['the Seine', 'seine']);
one(
  'Measure',
  'ocean-depth',
  'How many Burj Khalifas stacked up would match the average depth of the ocean?',
  fig('ocean-depth') / fig('burj-height'),
  'towers',
  [
    `The ocean averages about ${f(fig('ocean-depth'))} m deep.`,
    `The Burj Khalifa is ${f(fig('burj-height'))} m tall.`,
  ],
);
one(
  'Everyday',
  'power-day',
  'How many hours could a 100-watt bulb run on the electricity an average US home uses in one day?',
  ((fig('home-power') / 365) * 1000) / 100,
  'hours',
  [
    `An average US home uses about ${r(fig('home-power') / 365)} kilowatt-hours a day.`,
    'A 100-watt bulb uses one kilowatt-hour every 10 hours.',
  ],
);
one(
  'Sport',
  'swim-tunnel',
  'How many lengths of an Olympic pool add up to the length of the Channel Tunnel?',
  (fig('tunnel-length') * 1000) / fig('pool-length'),
  'lengths',
  [
    `The Channel Tunnel is about ${f(fig('tunnel-length'))} km long.`,
    `An Olympic pool is ${f(fig('pool-length'))} m long.`,
  ],
);

one(
  'Body',
  'blood-laps',
  "About how many times in an hour does your heart pump your body's whole supply of blood?",
  (fig('heart-output') * 60) / fig('blood-volume'),
  'times',
  [
    `The heart pumps about ${f(fig('heart-output'))} liters a minute, or ${f(fig('heart-output') * 60)} an hour.`,
    `An adult has about ${f(fig('blood-volume'))} liters of blood.`,
  ],
);

// ---------- Deal into days ----------

const seen = new Set<string>();
for (const m of made) {
  if (seen.has(m.ask)) throw new Error(`Twice: ${m.ask}`);
  seen.add(m.ask);
  if (!agrees(m))
    throw new Error(`Working doesn't give ${m.answer}: ${m.ask} ${m.steps.join(' ')}`);
}
// Questions stay on the days they were dealt to.
const kept = keepPlaces<Made, Question>(
  readDealt<Question>('rough-guess'),
  made,
  (q) => q.ask,
  (o, q) => o.topic === q.topic,
);
const left = kept ? [] : random.shuffle(made);
const files: Record<string, Question[]> = {};
let day = 0;
for (const set of kept ?? []) files[dayKey(day++)] = readQuestions(set);
while (left.length >= ROUNDS) {
  const set: Made[] = [];
  // Prefer families with the most left, so none pile up at the end.
  const count = new Map<string, number>();
  for (const m of left) count.set(m.family, (count.get(m.family) ?? 0) + 1);
  const order = left.slice().sort((a, b) => count.get(b.family)! - count.get(a.family)!);
  const fits = (m: Made, strict: boolean) =>
    !set.some(
      (o) =>
        o.family === m.family ||
        (strict && o.topic === m.topic) ||
        o.about.some((a) => m.about.includes(a)),
    );
  // Mix: take the most crowded family first, then random others.
  for (const strict of [true, false]) {
    for (const m of [order[0], ...left]) {
      if (set.length === ROUNDS) break;
      if (!set.includes(m) && fits(m, strict)) set.push(m);
    }
  }
  if (set.length < ROUNDS) break;
  for (const m of set) left.splice(left.indexOf(m), 1);
  files[dayKey(day++)] = readQuestions(random.shuffle(set));
}
console.log(`${made.length} questions, ${day} days, ${left.length} unused`);
if (process.argv.includes('--list'))
  for (const m of made)
    console.log(`${m.ask} => ${show(m.answer)} ${m.unit} || ${m.steps.join(' ')}`);
writeData('rough-guess', files);
