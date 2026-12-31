// Builds the daily sets of Rough Guess. Questions combine a table of figures
// with templates, and each keeps its working and its source.
// Country figures come from the World Bank's World Development Indicators (CC BY 4.0).
import { type Question, ROUNDS, readQuestions, show } from '../../games/rough-guess/numbers';
import { keepPlaces, readDealt } from './facts/dealt';
import { agrees, credit } from './facts/working';
import { dayKey, get, seeded, snapshot, writeData } from './trivia/wiki';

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
/** Possessive form. */
const of = (s: string) => (s.endsWith('s') ? `${s}'` : `${s}'s`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function family(topic: string, name: string, source: string) {
  return (
    ask: string,
    answer: number,
    unit: string,
    steps: string[],
    about: string[] = [],
    src = source,
  ) => {
    if (!(answer >= 1 && answer < 1e15)) throw new Error(`Bad answer for ${ask}`);
    made.push({
      ask: cap(ask),
      unit,
      answer: sig(answer),
      topic,
      steps: steps.map(cap),
      source: credit(src),
      family: name,
      about,
    });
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
const YEAR = 2022;

const bank = await snapshot<Record<string, Record<Ind, number>>>('rough-guess', async () => {
  const out: Record<string, any> = {};
  for (const [k, id] of Object.entries(INDICATORS)) {
    const v = await get(
      `https://api.worldbank.org/v2/country/${Object.keys(COUNTRIES).join(';')}/indicator/${id}?date=${YEAR}&format=json&per_page=100`,
    );
    for (const r of v[1]) {
      out[r.countryiso3code] ??= {};
      if (r.value !== null) out[r.countryiso3code][k] = r.value;
    }
  }
  return out;
});
const WB = `World Bank, World Development Indicators ${YEAR}`;
type Country = Record<Ind, number> & { name: string };
const countries: Country[] = Object.entries(COUNTRIES).map(([id, name]) => ({ name, ...bank[id] }));
const deck = random.shuffle(countries);
let dealt = 0;
/** Deals countries in turn so each appears about equally. */
function deal(n: number, need: Ind[], ok: (c: Country) => boolean = () => true): Country[] {
  const out: Country[] = [];
  for (let tries = 0; out.length < n && tries < 500; tries++) {
    const c = deck[dealt++ % deck.length];
    if (need.every((k) => c[k] > 0) && ok(c) && !out.includes(c)) out.push(c);
  }
  return out;
}
const popLine = (c: Country) => `${c.name} has about ${f(sig(c.pop))} people.`;

{
  let q = family('People', 'births', WB);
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

  q = family('People', 'birthday', WB);
  for (const c of deal(8, ['pop']))
    q(
      `About how many people in ${c.name} share your birthday?`,
      c.pop / 365,
      'people',
      [popLine(c), 'Spread evenly over the year, about 1 in 365 has any given birthday.'],
      [c.name],
    );

  q = family('People', 'density', WB);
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

  q = family('People', 'queue', `${WB}; shoulder width of about 0.5 m assumed`);
  for (const c of deal(8, ['pop']))
    q(
      `If everyone in ${c.name} stood shoulder to shoulder in one line, how many kilometers long would it be?`,
      (c.pop * 0.5) / 1000,
      'kilometers',
      [
        popLine(c),
        'Allow about half a meter per person.',
        'That puts 2,000 people in each kilometer.',
      ],
      [c.name],
    );

  q = family('People', 'stadium', `${WB}; Wembley Stadium capacity`);
  for (const c of deal(8, ['pop'], (c) => c.pop > 2e6))
    q(
      `How many times would the people of ${c.name} fill Wembley Stadium?`,
      c.pop / 90000,
      'times',
      [popLine(c), 'Wembley Stadium in London holds 90,000 people.'],
      [c.name],
    );

  q = family('People', 'count', WB);
  for (const c of deal(8, ['pop'], (c) => c.pop > 5e6))
    q(
      `Counting one person per second without stopping, how many days would it take to count everyone in ${c.name}?`,
      c.pop / 86400,
      'days',
      [popLine(c), 'A day has 86,400 seconds.'],
      [c.name],
    );

  q = family('People', 'buses', `${WB}; 50-seat coach assumed`);
  for (const c of deal(6, ['pop']))
    q(
      `How many 50-seat buses would it take to carry everyone in ${c.name} at once?`,
      c.pop / 50,
      'buses',
      [popLine(c), 'Divide by 50 seats per bus.'],
      [c.name],
    );

  q = family('People', 'hearts', `${WB}; American Heart Association resting heart rate`);
  for (const c of deal(6, ['pop']))
    q(
      `About how many times do all the hearts in ${c.name} beat in one minute?`,
      c.pop * 75,
      'beats',
      [popLine(c), 'A typical resting heart beats about 75 times a minute.'],
      [c.name],
    );

  q = family('People', 'class', `${WB}; 25 pupils per class assumed`);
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

  q = family('People', 'planes', `${WB}; 180-seat jet assumed`);
  for (const c of deal(6, ['pop']))
    q(
      `How many 180-seat jets would it take to seat everyone in ${c.name} at once?`,
      c.pop / 180,
      'jets',
      [popLine(c), 'Divide by 180 seats per jet.'],
      [c.name],
    );

  q = family('People', 'meals-c', WB);
  for (const c of deal(6, ['pop']))
    q(
      `At three meals each, how many meals are eaten in ${c.name} in a week?`,
      c.pop * 21,
      'meals',
      [popLine(c), 'Three meals a day is 21 a week per person.'],
      [c.name],
    );

  q = family('Earth', 'forest', WB);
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

  q = family('Earth', 'farm', WB);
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

  q = family('Everyday', 'power', `${WB}; 10-watt LED assumed`);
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

  q = family('Travel', 'air', WB);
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

  q = family('Earth', 'square', WB);
  for (const c of deal(8, ['land'], (c) => c.land > 50000))
    q(
      `If ${c.name} were reshaped into a square, how many hours would it take to walk along one side?`,
      Math.sqrt(c.land) / 5,
      'hours',
      [
        `${c.name} covers about ${f(sig(c.land))} square kilometers.`,
        `A square that size is about ${f(sig(Math.sqrt(c.land)))} km on a side.`,
        'Walking pace is about 5 km per hour.',
      ],
      [c.name],
    );
}

// ---------- Space ----------

const NASA = 'NASA planetary fact sheets';
// name, diameter km, distance from Sun million km, year in Earth days, mass relative to Earth
const PLANETS: [string, number, number, number][] = [
  ['Mercury', 4879, 57.9, 88],
  ['Venus', 12104, 108.2, 224.7],
  ['Mars', 6792, 228, 687],
  ['Jupiter', 142984, 778.5, 4331],
  ['Saturn', 120536, 1432, 10747],
  ['Uranus', 51118, 2867, 30589],
  ['Neptune', 49528, 4515, 59800],
];
{
  let q = family('Space', 'light', NASA);
  for (const [p, , d] of PLANETS)
    q(`How many minutes does sunlight take to reach ${p}?`, (d * 1e6) / 299792 / 60, 'minutes', [
      `${p} is about ${f(d * 1e6)} km from the Sun.`,
      'Light travels about 300,000 km per second.',
    ]);

  q = family('Space', 'drive-planet', NASA);
  for (const [p, dia] of some(PLANETS, 5))
    q(
      `Driving nonstop at 100 km/h, how many days would one lap around the equator of ${p} take?`,
      (dia * Math.PI) / 2400,
      'days',
      [
        `${p} is about ${f(dia)} km across.`,
        `Its equator is about ${f(sig(dia * Math.PI))} km around.`,
        'At 100 km/h you cover 2,400 km a day.',
      ],
    );

  q = family('Space', 'birthdays', NASA);
  for (const [p, , , y] of PLANETS.filter((p) => p[3] < 5000))
    q(
      `How many times does ${p} orbit the Sun during an 80-year human life?`,
      (80 * 365.25) / y,
      'orbits',
      ['80 Earth years is about 29,200 days.', `One year on ${p} lasts about ${f(y)} Earth days.`],
    );

  q = family('Space', 'volume', NASA);
  // Giant planets bulge at the equator, so volume follows the mean width.
  const VOLUME: Record<string, [number, number]> = {
    Jupiter: [10.97, 1321.33],
    Saturn: [9.14, 763.59],
    Uranus: [3.981, 63.08],
    Neptune: [3.865, 57.74],
  };
  for (const [p, [wide, holds]] of Object.entries(VOLUME))
    q(`About how many Earths would fit inside ${p} by volume?`, holds, 'Earths', [
      `Averaged in every direction, ${p} is about ${f(wide)} times as wide as Earth.`,
      'Volume grows with the cube of width.',
    ]);

  q = family('Space', 'fly-sun', NASA);
  for (const [p, , d] of some(PLANETS, 4))
    q(
      `How many years would an airliner flying at 900 km/h need to travel from the Sun to ${p}?`,
      (d * 1e6) / 900 / 8766,
      'years',
      [
        `The distance is about ${f(d * 1e6)} km.`,
        'At 900 km/h a plane covers about 7.9 million km a year.',
      ],
    );
}

const MOON = 384400;
const one = (
  topic: string,
  name: string,
  ask: string,
  answer: number,
  unit: string,
  steps: string[],
  source: string,
) => family(topic, name, source)(ask, answer, unit, steps);

one(
  'Space',
  'moon1',
  'How many Earths could you line up side by side between Earth and the Moon?',
  MOON / 12742,
  'Earths',
  ['The Moon is about 384,400 km away on average.', 'Earth is about 12,740 km across.'],
  NASA,
);
one(
  'Space',
  'moon2',
  'How many days would it take to drive to the Moon at 100 km/h?',
  MOON / 2400,
  'days',
  ['The Moon is about 384,400 km away.', 'At 100 km/h you cover 2,400 km a day.'],
  NASA,
);
one(
  'Space',
  'moon3',
  'Walking 8 hours a day at 5 km/h, how many years would it take to walk the distance to the Moon?',
  MOON / 40 / 365,
  'years',
  ['The Moon is about 384,400 km away.', 'You cover 40 km a day, or 14,600 km a year.'],
  NASA,
);
one(
  'Space',
  'iss1',
  'How many times does the International Space Station circle Earth in a week?',
  (7 * 1440) / 92.7,
  'orbits',
  ['One orbit takes about 93 minutes.', 'That is about 15.5 orbits a day for 7 days.'],
  'NASA, International Space Station facts',
);
one(
  'Space',
  'iss2',
  'How many kilometers does the International Space Station travel in one day?',
  27600 * 24,
  'kilometers',
  ['The station moves at about 27,600 km/h.', 'Multiply by 24 hours.'],
  'NASA, International Space Station facts',
);
one(
  'Space',
  'iss3',
  'At the speed of the International Space Station, how many minutes would it take to go from London to New York?',
  (5570 / 27600) * 60,
  'minutes',
  [
    'London to New York is about 5,570 km.',
    'The station moves at about 27,600 km/h, or 460 km a minute.',
  ],
  'NASA, International Space Station facts',
);
one(
  'Space',
  'orbit1',
  'How many kilometers does Earth travel around the Sun while you sleep for 8 hours?',
  29.78 * 3600 * 8,
  'kilometers',
  ['Earth orbits the Sun at about 30 km per second.', 'Eight hours is 28,800 seconds.'],
  NASA,
);
one(
  'Space',
  'orbit2',
  'How many kilometers does a point on the equator travel in one hour as Earth spins?',
  40075 / 24,
  'kilometers',
  ["Earth's equator is about 40,075 km around.", 'It turns once in about 24 hours.'],
  NASA,
);
one(
  'Space',
  'voyager',
  'How many hours does a radio signal take to reach Voyager 1, about 25 billion km away?',
  25e9 / 299792 / 3600,
  'hours',
  [
    'Radio waves travel at the speed of light, about 300,000 km/s.',
    'That is about 1.08 billion km per hour.',
  ],
  'NASA Jet Propulsion Laboratory',
);
one(
  'Space',
  'proxima',
  'How many years would a car at 100 km/h take to reach Proxima Centauri, the nearest star after the Sun?',
  4.017e13 / 100 / 8766,
  'years',
  [
    'Proxima Centauri is about 4.24 light-years, or 40 trillion km, away.',
    'A car at 100 km/h covers about 877,000 km a year.',
  ],
  'NASA',
);
one(
  'Space',
  'sun1',
  'About how many Earths would fit inside the Sun by volume?',
  (1392700 / 12742) ** 3,
  'Earths',
  ['The Sun is about 109 times as wide as Earth.', 'Cube that: 109 × 109 × 109.'],
  NASA,
);
one(
  'Space',
  'sun2',
  'How many Moons lined up side by side would stretch across the Sun?',
  1392700 / 3475,
  'Moons',
  ['The Sun is about 1.39 million km across.', 'The Moon is about 3,475 km across.'],
  NASA,
);
one(
  'Space',
  'ly',
  'How many round trips from Earth to the Sun add up to one light-year?',
  9.4607e12 / (2 * 1.496e8),
  'round trips',
  ['A light-year is about 9.46 trillion km.', 'A round trip to the Sun is about 300 million km.'],
  NASA,
);
one(
  'Space',
  'marble',
  'If Earth were shrunk to a 1.3 cm marble, how many meters away would the Sun be?',
  (1.496e8 / 12742) * 0.013,
  'meters',
  ['The Sun is about 11,700 Earth-widths away.', 'Multiply by 1.3 cm.'],
  NASA,
);
one(
  'Space',
  'marble2',
  'If the Sun were a ball 1 meter wide, how many meters away would Neptune be?',
  4515 / 1.3927,
  'meters',
  ['Neptune is about 4.5 billion km from the Sun.', 'That is about 3,240 Sun-widths.'],
  NASA,
);
one(
  'Space',
  'gps',
  'How many times does a GPS satellite circle Earth in a 30-day month?',
  60,
  'orbits',
  ['GPS satellites orbit about 20,200 km up.', 'Each one circles Earth twice a day.'],
  'US Space Force, GPS.gov',
);
one(
  'Space',
  'moonwalk',
  'How many marathons would add up to one lap around the Moon?',
  10921 / 42.195,
  'marathons',
  ["The Moon's equator is about 10,900 km around.", 'A marathon is 42.2 km.'],
  NASA,
);

// ---------- Travel ----------

// Latitude and longitude of each city.
const CITIES: Record<string, [number, number]> = {
  London: [51.51, -0.13],
  'New York': [40.71, -74.01],
  Paris: [48.86, 2.35],
  Tokyo: [35.68, 139.69],
  'Los Angeles': [34.05, -118.24],
  Sydney: [-33.87, 151.21],
  Singapore: [1.35, 103.82],
  Cairo: [30.04, 31.24],
  'Cape Town': [-33.92, 18.42],
  Madrid: [40.42, -3.7],
  Moscow: [55.76, 37.62],
  'San Francisco': [37.77, -122.42],
  Honolulu: [21.31, -157.86],
  Mumbai: [19.08, 72.88],
  Rome: [41.9, 12.5],
  Athens: [37.98, 23.73],
  Chicago: [41.88, -87.63],
  'Mexico City': [19.43, -99.13],
  'Buenos Aires': [-34.6, -58.38],
  Lima: [-12.05, -77.04],
  Beijing: [39.9, 116.41],
  Delhi: [28.61, 77.21],
  Toronto: [43.65, -79.38],
  Vancouver: [49.28, -123.12],
  Perth: [-31.95, 115.86],
  Nairobi: [-1.29, 36.82],
  Lagos: [6.52, 3.38],
  Berlin: [52.52, 13.4],
  Istanbul: [41.01, 28.98],
  Anchorage: [61.22, -149.9],
  Miami: [25.76, -80.19],
  'Rio de Janeiro': [-22.91, -43.17],
  Lisbon: [38.72, -9.14],
  Seoul: [37.57, 126.98],
  Bangkok: [13.76, 100.5],
  Dublin: [53.35, -6.26],
  Boston: [42.36, -71.06],
  Oslo: [59.91, 10.75],
  Johannesburg: [-26.2, 28.05],
  Dubai: [25.2, 55.27],
  Auckland: [-36.85, 174.76],
  Santiago: [-33.45, -70.67],
  Denver: [39.74, -104.99],
  Seattle: [47.61, -122.33],
  Stockholm: [59.33, 18.07],
  Warsaw: [52.23, 21.01],
  Accra: [5.6, -0.19],
  Dakar: [14.72, -17.47],
  Bogotá: [4.71, -74.07],
  Caracas: [10.48, -66.9],
  Montreal: [45.5, -73.57],
  Houston: [29.76, -95.37],
  Melbourne: [-37.81, 144.96],
  Brisbane: [-27.47, 153.03],
  Jakarta: [-6.21, 106.85],
  Manila: [14.6, 120.98],
  Shanghai: [31.23, 121.47],
  'Hong Kong': [22.32, 114.17],
  Karachi: [24.86, 67.01],
  Tehran: [35.69, 51.39],
  Helsinki: [60.17, 24.94],
  Prague: [50.08, 14.44],
  Edinburgh: [55.95, -3.19],
  Barcelona: [41.39, 2.17],
  Casablanca: [33.57, -7.59],
  'Addis Ababa': [9.03, 38.74],
  Hanoi: [21.03, 105.85],
  Kolkata: [22.57, 88.36],
  Dallas: [32.78, -96.8],
  Calgary: [51.05, -114.07],
  'São Paulo': [-23.55, -46.63],
  Quito: [-0.18, -78.47],
};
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
  const [y1, x1] = CITIES[a].map((v) => v * rad);
  const [y2, x2] = CITIES[b].map((v) => v * rad);
  const h =
    Math.sin((y2 - y1) / 2) ** 2 + Math.cos(y1) * Math.cos(y2) * Math.sin((x2 - x1) / 2) ** 2;
  return Math.round((2 * 6371 * Math.asin(Math.sqrt(h))) / 10) * 10;
}
const R = 'Great-circle distance between the cities';
{
  const routes = random
    .shuffle(ROUTES)
    .map(([a, b]): [string, string, number] => [a, b, apart(a, b)]);
  const take = (n: number) => routes.splice(0, n);
  const far = (a: string, b: string, d: number) =>
    `${a} and ${b} are about ${f(d)} km apart in a straight line.`;
  let q = family('Travel', 'walk', `${R}; walking pace of 5 km/h`);
  for (const [a, b, d] of take(5))
    q(
      `Walking 6 hours a day, how many days would it take to cover the distance from ${a} to ${b}?`,
      d / 30,
      'days',
      [far(a, b, d), 'At 5 km/h for 6 hours you cover 30 km a day.'],
      [a, b],
    );
  q = family('Travel', 'steps', `${R}; step length of 0.75 m`);
  for (const [a, b, d] of take(5))
    q(
      `About how many steps would it take to walk the distance from ${a} to ${b}?`,
      (d * 1000) / 0.75,
      'steps',
      [far(a, b, d), 'A step is about 0.75 m, so roughly 1,330 steps per km.'],
      [a, b],
    );
  q = family('Travel', 'sound', `${R}; speed of sound 343 m/s`);
  for (const [a, b, d] of take(5))
    q(
      `How many minutes would a sound take to travel from ${a} to ${b}?`,
      (d * 1000) / 343 / 60,
      'minutes',
      [far(a, b, d), 'Sound covers about 20.6 km a minute in air.'],
      [a, b],
    );
  q = family('Travel', 'wheels', `${R}; tire about 2 m around`);
  for (const [a, b, d] of take(5))
    q(
      `How many times would a car wheel turn while covering the distance from ${a} to ${b}?`,
      (d * 1000) / 2,
      'turns',
      [far(a, b, d), 'A typical car tire rolls about 2 meters per turn.'],
      [a, b],
    );
  q = family('Travel', 'fuel', `${R}; US EPA average fuel economy`);
  for (const [a, b, d] of take(5))
    q(
      `How many liters of fuel would an average car use covering the distance from ${a} to ${b}?`,
      d * 0.09,
      'liters',
      [far(a, b, d), 'An average car uses about 9 liters per 100 km.'],
      [a, b],
    );
  q = family('Travel', 'bike', `${R}; cycling pace of 20 km/h`);
  for (const [a, b, d] of take(5))
    q(
      `Cycling 5 hours a day at a steady pace, how many days would the distance from ${a} to ${b} take?`,
      d / 100,
      'days',
      [far(a, b, d), 'At 20 km/h for 5 hours you cover 100 km a day.'],
      [a, b],
    );
  q = family('Travel', 'pigeon', R);
  for (const [a, b, d] of take(5))
    q(
      `Flying nonstop at 80 km/h like a racing pigeon, how many hours would the trip from ${a} to ${b} take?`,
      d / 80,
      'hours',
      [far(a, b, d), 'Divide by 80 km each hour.'],
      [a, b],
    );
  q = family('Travel', 'balloon', R);
  for (const [a, b, d] of routes)
    q(
      `Drifting nonstop at 10 km/h in a balloon, how many days would the trip from ${a} to ${b} take?`,
      d / 240,
      'days',
      [far(a, b, d), 'At 10 km/h you drift 240 km a day.'],
      [a, b],
    );
}

// ---------- Heights ----------

const TALL: [string, number, string][] = [
  ['Mount Everest', 8849, 'Nepal and China survey, 2020'],
  ['the Burj Khalifa', 828, 'Council on Tall Buildings and Urban Habitat'],
  ['the Eiffel Tower', 330, 'Eiffel Tower official site'],
  ['the tip of the Empire State Building', 443, 'Council on Tall Buildings and Urban Habitat'],
  ['Mount Kilimanjaro', 5895, 'Tanzania National Parks'],
  ['Mount Fuji', 3776, 'Geospatial Information Authority of Japan'],
  ['the CN Tower', 553, 'CN Tower'],
  ['Denali', 6190, 'US Geological Survey'],
  ['the Matterhorn', 4478, 'Swiss Federal Office of Topography'],
  ['One World Trade Center', 541, 'Council on Tall Buildings and Urban Habitat'],
  ['the Gateway Arch', 192, 'US National Park Service'],
  ['the Great Pyramid of Giza', 139, 'Encyclopaedia Britannica'],
  ['Tokyo Skytree', 634, 'Tokyo Skytree'],
  ['Ben Nevis', 1345, 'Ordnance Survey'],
  ['the Washington Monument', 169, 'US National Park Service'],
];
const tall = random.shuffle(TALL);
{
  const take = (n: number) => tall.splice(0, n);
  let q = family('Measure', 'stack-people', '');
  for (const [t, h, s] of take(4))
    q(
      `How many adults standing on each other's heads would reach the height of ${t}?`,
      h / 1.7,
      'people',
      [`${t} is about ${f(h)} m tall.`, 'An average adult is about 1.7 m tall.'],
      [t],
      s,
    );
  q = family('Measure', 'stack-paper', '');
  for (const [t, h, s] of take(3))
    q(
      `How many sheets of printer paper stacked up would reach the top of ${t}?`,
      h / 0.0001,
      'sheets',
      [
        `${t} is about ${f(h)} m tall.`,
        'A sheet is about 0.1 mm thick, so 10,000 sheets make a meter.',
      ],
      [t],
      s,
    );
  q = family('Measure', 'stairs', '');
  for (const [t, h, s] of take(4))
    q(
      `How many ordinary stair steps would it take to climb the height of ${t}?`,
      h / 0.18,
      'steps',
      [`${t} is about ${f(h)} m tall.`, 'A typical stair rises about 18 cm.'],
      [t],
      `${s}; International Building Code stair height`,
    );
  q = family('Measure', 'giraffe', '');
  for (const [t, h, s] of tall)
    q(
      `How many giraffes stacked up would match the height of ${t}?`,
      h / 5,
      'giraffes',
      [`${t} is about ${f(h)} m tall.`, 'An adult giraffe stands about 5 m tall.'],
      [t],
      `${s}; San Diego Zoo`,
    );
}

// ---------- Lengths ----------

const LONG: [string, number, string][] = [
  ['the Nile', 6650, 'Encyclopaedia Britannica'],
  ['the Amazon River', 6400, 'Encyclopaedia Britannica'],
  ['the Mississippi River', 3730, 'US Geological Survey'],
  ['the Danube', 2850, 'International Commission for the Protection of the Danube'],
  ['the Yangtze', 6300, 'Encyclopaedia Britannica'],
  ['the River Thames', 346, 'UK Environment Agency'],
  ['the Appalachian Trail', 3530, 'Appalachian Trail Conservancy'],
  ['the Panama Canal', 82, 'Panama Canal Authority'],
  ['the Suez Canal', 193, 'Suez Canal Authority'],
  ['the Channel Tunnel', 50.5, 'Getlink'],
  ['historic Route 66', 3940, 'US National Park Service'],
  ['the Trans-Siberian Railway', 9289, 'Russian Railways'],
  ['the Erie Canal', 584, 'New York State Canal Corporation'],
  ['the Mekong', 4909, 'Liu et al. 2009, International Journal of Digital Earth'],
  ['the Pacific Crest Trail', 4270, 'Pacific Crest Trail Association'],
  ['the Rhine', 1230, 'International Commission for the Hydrology of the Rhine'],
];
{
  const long = random.shuffle(LONG);
  let q = family('Earth', 'marathons', '');
  for (const [t, d, s] of long.splice(0, 6).filter((l) => l[1] > 150))
    q(
      `How many marathons would equal the length of ${t}?`,
      d / 42.195,
      'marathons',
      [`${t} is about ${f(d)} km long.`, 'A marathon is 42.195 km.'],
      [t],
      s,
    );
  q = family('Travel', 'endtoend', '');
  for (const [t, d, s] of long.splice(0, 5))
    q(
      `How many school buses parked end to end would span the length of ${t}?`,
      (d * 1000) / 12,
      'buses',
      [`${t} is about ${f(d)} km long.`, 'A full-size school bus is about 12 m long.'],
      [t],
      s,
    );
  q = family('Travel', 'drift', '');
  for (const [t, d, s] of long)
    q(
      `Moving nonstop at walking pace, how many hours would it take to cover the length of ${t}?`,
      d / 5,
      'hours',
      [`${t} is about ${f(d)} km long.`, 'Walking pace is about 5 km/h.'],
      [t],
      s,
    );
}

// ---------- Areas ----------

// US Census Bureau land areas in square km.
const STATES: [string, number][] = [
  ['Texas', 676587],
  ['California', 403466],
  ['Florida', 138887],
  ['Alaska', 1477953],
  ['Rhode Island', 2678],
  ['Kansas', 211754],
  ['Ohio', 105829],
  ['Montana', 376962],
  ['Vermont', 23871],
  ['Arizona', 294207],
  ['Iowa', 144669],
  ['Delaware', 5047],
  ['Colorado', 268431],
  ['Maine', 79883],
  ['Hawaii', 16635],
  ['Illinois', 143793],
];
{
  const st = random.shuffle(STATES);
  const C = 'US Census Bureau land area';
  let q = family('Measure', 'pitches', `${C}; FIFA pitch 105 × 68 m`);
  for (const [s, a] of st.splice(0, 4))
    q(
      `How many soccer pitches would cover ${s}?`,
      (a * 1e6) / 7140,
      'pitches',
      [
        `${s} has about ${f(a)} square km of land.`,
        'A standard pitch is 105 × 68 m, about 140 per square km.',
      ],
      [s],
    );
  q = family('Measure', 'mow', `${C}; riding mower at about 8,000 m² an hour`);
  for (const [s, a] of st.splice(0, 3))
    q(
      `How many years would one riding mower, running nonstop, need to mow all of ${s}?`,
      (a * 1e6) / 8000 / 8766,
      'years',
      [
        `${s} has about ${f(a)} square km of land.`,
        'A riding mower cuts roughly 8,000 square meters an hour, or 70 square km a year.',
      ],
      [s],
    );
  q = family('Measure', 'manhattan', `${C}; Manhattan land area`);
  for (const [s, a] of st.splice(0, 3))
    q(
      `How many Manhattans would fit in ${s}?`,
      a / 59.1,
      'Manhattans',
      [`${s} has about ${f(a)} square km of land.`, 'Manhattan has about 59 square km.'],
      [s],
    );
  q = family('Measure', 'parking', `${C}; parking space of about 15 m²`);
  for (const [s, a] of st.splice(0, 3))
    q(
      `How many parking spaces would cover ${s}?`,
      (a * 1e6) / 15,
      'spaces',
      [
        `${s} has about ${f(a)} square km of land.`,
        'A parking space is about 15 square meters, with no room left for lanes.',
      ],
      [s],
    );
  q = family('Measure', 'crowd', `${C}; 4 people per square meter`);
  for (const [s, a] of st)
    q(
      `Standing four to a square meter, how many people could fit on the land of ${s}?`,
      a * 4e6,
      'people',
      [`${s} has about ${f(a)} square km of land.`, 'That is 4 million people per square km.'],
      [s],
    );
}

// ---------- Water ----------

// name, flow in cubic meters per second
const RIVERS: [string, number][] = [
  ['the Amazon River', 209000],
  ['the Congo River', 41000],
  ['the Mississippi River', 16800],
  ['the Nile', 2830],
  ['Niagara Falls', 2400],
  ['the Danube', 6500],
  ['the Thames', 65],
  ['the Rhine', 2300],
];
{
  const W = 'US Geological Survey and Britannica average flows; Olympic pool 2,500 m³';
  let q = family('Earth', 'pools', W);
  for (const [r, v] of RIVERS.slice(0, 6))
    q(
      `How many Olympic swimming pools could the flow of ${r} fill in one hour?`,
      (v * 3600) / 2500,
      'pools',
      [
        `${r} carries about ${f(v)} cubic meters of water a second.`,
        'An Olympic pool holds about 2,500 cubic meters.',
      ],
      [r],
    );
  q = family(
    'Earth',
    'baths',
    'US Geological Survey and Britannica average flows; bathtub about 150 liters',
  );
  for (const [r, v] of RIVERS.slice(4))
    q(
      `How many bathtubs could the flow of ${r} fill in one minute?`,
      (v * 60000) / 150,
      'bathtubs',
      [
        `${r} carries about ${f(v)} cubic meters a second, each 1,000 liters.`,
        'A bath takes about 150 liters.',
      ],
      [r],
    );
}
const POOL = 'World Aquatics pool rules';
one(
  'Measure',
  'pool1',
  'How many bathtubs of water does an Olympic swimming pool hold?',
  2500000 / 150,
  'bathtubs',
  ['An Olympic pool is 50 × 25 × 2 m, or 2.5 million liters.', 'A bath takes about 150 liters.'],
  POOL,
);
one(
  'Measure',
  'pool2',
  'How many hours would a garden hose take to fill an Olympic swimming pool?',
  2500000 / 35 / 60,
  'hours',
  [
    'An Olympic pool holds about 2.5 million liters.',
    'A garden hose delivers roughly 35 liters a minute.',
  ],
  `${POOL}; typical hose flow`,
);
one(
  'Measure',
  'pool3',
  'How many African elephants weigh as much as the water in an Olympic pool?',
  2500 / 6,
  'elephants',
  [
    'The pool holds 2,500 cubic meters, which is 2,500 tonnes.',
    'A large African elephant weighs about 6 tonnes.',
  ],
  `${POOL}; San Diego Zoo`,
);
one(
  'Measure',
  'pool4',
  'How many 330 ml cans would it take to fill an Olympic swimming pool?',
  2500000 / 0.33,
  'cans',
  ['An Olympic pool holds about 2.5 million liters.', 'Three cans make about one liter.'],
  POOL,
);
one(
  'Earth',
  'rain1',
  'How many liters of rain fall on a soccer pitch when 10 mm of rain falls?',
  7140 * 10,
  'liters',
  [
    'A pitch is about 105 × 68 m, or 7,140 square meters.',
    '1 mm of rain is 1 liter per square meter.',
  ],
  'FIFA pitch size; UK Met Office',
);
one(
  'Earth',
  'rain2',
  'How many liters does a 100 square meter roof catch in a year with 800 mm of rain?',
  80000,
  'liters',
  ['1 mm of rain on 1 square meter is 1 liter.', 'Multiply 800 by 100.'],
  'UK Met Office',
);
one(
  'Earth',
  'rain3',
  'How many tonnes of water fall on one square kilometer in a 25 mm downpour?',
  25000,
  'tonnes',
  [
    '25 mm over a square kilometer is 25,000 cubic meters.',
    'Each cubic meter of water weighs a tonne.',
  ],
  'US Geological Survey',
);
one(
  'Earth',
  'superior',
  'If Lake Superior were shared among everyone on Earth, how many liters would each person get?',
  (12100 * 1e12) / 8.1e9,
  'liters',
  [
    'Lake Superior holds about 12,100 cubic km of water.',
    'Each cubic km is a trillion liters.',
    'About 8.1 billion people share it.',
  ],
  'US EPA Great Lakes facts; UN population',
);
one(
  'Earth',
  'trench',
  'How many Eiffel Towers stacked up would reach from the deepest point of the ocean to the surface?',
  10935 / 330,
  'towers',
  ['Challenger Deep is about 10,900 m down.', 'The Eiffel Tower is 330 m tall.'],
  'NOAA',
);
one(
  'Earth',
  'ice',
  "If Antarctica's ice sheet were spread evenly over the contiguous United States, how many meters thick would it be?",
  (26.5e6 / 8.08e6) * 1000,
  'meters',
  [
    'Antarctic ice totals about 26.5 million cubic km.',
    'The contiguous US covers about 8.1 million square km.',
  ],
  'British Antarctic Survey; US Census Bureau',
);
one(
  'Everyday',
  'drip',
  'How many liters does a faucet waste in a year if it drips once a second?',
  (86400 * 365 * 0.25) / 1000,
  'liters',
  ['That is about 31.5 million drips a year.', 'Four drips make roughly one milliliter.'],
  'US Geological Survey Water Science School',
);
one(
  'Everyday',
  'shower',
  'How many liters of water does one person use showering for 8 minutes a day for a year?',
  8 * 9.5 * 365,
  'liters',
  [
    'A standard US shower head flows at about 9.5 liters a minute.',
    'That is 76 liters a day for 365 days.',
  ],
  'US EPA WaterSense',
);

// ---------- Body ----------

const AHA = 'American Heart Association';
const YR_MIN = 525960;
one(
  'Body',
  'blink',
  'About how many times do you blink in a year?',
  17 * 16 * 60 * 365,
  'blinks',
  ['People blink around 17 times a minute.', 'Count 16 waking hours a day for 365 days.'],
  'Bentivoglio et al. 1997, blink rate study',
);
one(
  'Body',
  'sleep',
  'How many full years does a person spend asleep over an 80-year life?',
  (80 * 8) / 24,
  'years',
  ['Eight hours of sleep is a third of each day.', 'A third of 80 years.'],
  'US CDC sleep recommendations',
);
one(
  'Body',
  'hair',
  'How many meters would one hair grow over 50 years if it never stopped?',
  50 * 0.15,
  'meters',
  ['Hair grows about 1.25 cm a month, or 15 cm a year.', 'Multiply by 50.'],
  'American Academy of Dermatology',
);
one(
  'Body',
  'hair2',
  'Adding up every hair on one head, about how many kilometers of hair grow in a year?',
  (100000 * 0.15) / 1000,
  'kilometers',
  ['A head has around 100,000 hairs.', 'Each grows about 15 cm a year.'],
  'American Academy of Dermatology',
);
one(
  'Body',
  'nails',
  'How many meters of fingernail would one finger grow in 80 years?',
  (80 * 12 * 3.5) / 1000,
  'meters',
  ['Fingernails grow about 3.5 mm a month.', '80 years is 960 months.'],
  'Yaemsiri et al. 2010, nail growth study',
);
one(
  'Body',
  'blood',
  'How many liters of blood does your heart pump in a day?',
  5 * 1440,
  'liters',
  ['At rest the heart pumps about 5 liters a minute.', 'A day has 1,440 minutes.'],
  'OpenStax Anatomy and Physiology, cardiac output',
);
one(
  'Body',
  'air-lungs',
  'How many liters of air do you breathe in a day?',
  0.5 * 14 * 1440,
  'liters',
  [
    'Each breath is about half a liter, around 14 times a minute.',
    'That is 7 liters a minute for 1,440 minutes.',
  ],
  'US EPA Exposure Factors Handbook',
);
one(
  'Body',
  'steps-life',
  'Walking 7,000 steps a day, how many kilometers do you cover in 10 years?',
  (7000 * 3652 * 0.75) / 1000,
  'kilometers',
  ['That is about 25.6 million steps.', 'At 0.75 m a step, 7,000 steps is about 5.25 km a day.'],
  'Typical adult step length',
);
one(
  'Body',
  'rbc',
  'About how many red blood cells are in one adult body?',
  5e12 * 5,
  'cells',
  ['An adult has about 5 liters of blood.', 'Each liter holds about 5 trillion red cells.'],
  'MedlinePlus, red blood cell count',
);
one(
  'Body',
  'food',
  'About how many kilograms of food does one person eat in 10 years?',
  1.8 * 3652,
  'kilograms',
  ['An adult eats roughly 1.8 kg of food a day.', 'Ten years is about 3,650 days.'],
  'USDA Economic Research Service',
);
one(
  'Body',
  'saliva',
  'How many liters of saliva does a person make in a decade?',
  1 * 3652,
  'liters',
  ['People produce around 1 liter of saliva a day.', 'A decade is about 3,650 days.'],
  'Iorgulescu 2009, Journal of Medicine and Life',
);
one(
  'Body',
  'words',
  'About how many words does an average person speak in a year?',
  16000 * 365,
  'words',
  ['Adults speak roughly 16,000 words a day.', 'Multiply by 365.'],
  'Mehl et al. 2007, Science',
);
one(
  'Body',
  'chew',
  'Chewing 20 times per bite and taking 100 bites a day, how many chews is that in 50 years?',
  2000 * 365 * 50,
  'chews',
  ['That is 2,000 chews a day.', '50 years is about 18,250 days.'],
  'Arithmetic from the stated assumptions',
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
  'American Dental Association guidance',
);

// ---------- Animals ----------

one(
  'Nature',
  'humming',
  'About how many times does a hummingbird flap its wings in 10 minutes of hovering?',
  50 * 600,
  'flaps',
  ['A ruby-throated hummingbird flaps about 50 times a second.', 'Ten minutes is 600 seconds.'],
  'Cornell Lab of Ornithology',
);
one(
  'Nature',
  'tern',
  'An Arctic tern migrates about 70,000 km a year. How many trips to the Moon and back is that over 30 years?',
  (70000 * 30) / (2 * MOON),
  'round trips',
  ['Thirty years of migration is 2.1 million km.', 'A round trip to the Moon is about 769,000 km.'],
  'Egevang et al. 2010, PNAS',
);
one(
  'Nature',
  'elephant',
  'How many tonnes of food does an African elephant eat in a year?',
  (150 * 365) / 1000,
  'tonnes',
  ['An adult eats around 150 kg of plants a day.', 'Multiply by 365.'],
  'Smithsonian National Zoo',
);
one(
  'Nature',
  'cheetah',
  "At a cheetah's top speed, how many seconds would a 100-meter dash take?",
  100 / (100 / 3.6),
  'seconds',
  ['A cheetah can reach about 100 km/h.', 'That is about 28 meters per second.'],
  'Smithsonian National Zoo',
);
one(
  'Nature',
  'cow',
  'How many liters of milk does a typical US dairy cow produce in a year?',
  10900,
  'liters',
  ['The US average is about 24,000 pounds a year.', 'That is roughly 10,900 liters, or 30 a day.'],
  'USDA National Agricultural Statistics Service',
);
one(
  'Nature',
  'hen',
  'How many eggs does a commercial laying hen produce in a year?',
  300,
  'eggs',
  ['Modern hens lay about 5 or 6 eggs a week.', 'Multiply by 52 weeks.'],
  'USDA National Agricultural Statistics Service',
);
one(
  'Nature',
  'whale',
  'How many adult humans weigh as much as one large blue whale?',
  150000 / 70,
  'people',
  ['A large blue whale weighs about 150 tonnes.', 'An adult human weighs about 70 kg.'],
  'NOAA Fisheries',
);
one(
  'Nature',
  'whale2',
  'How many kilograms does a blue whale calf gain in its first six months?',
  90 * 182,
  'kilograms',
  ['A nursing calf gains about 90 kg a day.', 'Six months is about 182 days.'],
  'Encyclopaedia Britannica',
);
one(
  'Nature',
  'ants',
  'About how many ants are there on Earth for every person?',
  20e15 / 8e9,
  'ants',
  ['A 2022 study estimated about 20 quadrillion ants.', 'Divide by about 8 billion people.'],
  'Schultheiss et al. 2022, PNAS',
);
one(
  'Nature',
  'trees',
  'About how many trees are there on Earth for every person?',
  3.04e12 / 8e9,
  'trees',
  ['A 2015 study counted about 3 trillion trees.', 'Divide by about 8 billion people.'],
  'Crowther et al. 2015, Nature',
);
one(
  'Nature',
  'dog',
  'About how many liters of water does a 25 kg dog drink in a year?',
  25 * 0.06 * 365,
  'liters',
  ['Dogs drink around 60 ml per kilogram of body weight a day.', 'That is 1.5 liters a day.'],
  'Merck Veterinary Manual',
);
one(
  'Nature',
  'chickens',
  'About how many chickens are alive in the world at any one time?',
  26e9,
  'chickens',
  ['There are about 3.25 chickens per person.', 'Multiply by 8 billion people.'],
  'UN Food and Agriculture Organization, FAOSTAT',
);
one(
  'Nature',
  'mouse',
  "A house mouse's heart beats about 600 times a minute. How many beats is that in a two-year life?",
  600 * YR_MIN * 2,
  'beats',
  ['Two years is about 1.05 million minutes.', 'Multiply by 600.'],
  'Merck Veterinary Manual',
);

// ---------- Money ----------

const BEP = 'US Bureau of Engraving and Printing';
const MINT = 'US Mint coin specifications';
one(
  'Money',
  'bills1',
  'How many kilograms does one million dollars in $1 bills weigh?',
  1000,
  'kilograms',
  ['A US bill weighs about 1 gram.', 'A million grams is 1,000 kg.'],
  BEP,
);
one(
  'Money',
  'bills2',
  'How many meters tall is a stack of one million one-dollar bills?',
  1e6 * 0.00011,
  'meters',
  ['A US bill is about 0.11 mm thick.', 'Multiply by a million.'],
  BEP,
);
one(
  'Money',
  'bills3',
  'Laid end to end, how many kilometers would a million dollar bills stretch?',
  (1e6 * 0.156) / 1000,
  'kilometers',
  ['A US bill is 15.6 cm long.', 'Multiply by a million.'],
  BEP,
);
one(
  'Money',
  'spend2',
  'How many dollars a day would you have to spend to use up a billion dollars in 50 years?',
  1e9 / (50 * 365.25),
  'dollars',
  ['50 years is about 18,260 days.', 'Divide a billion dollars by that.'],
  'Arithmetic',
);
one(
  'Money',
  'pennies',
  'How many kilograms does $1,000 in US pennies weigh?',
  (100000 * 2.5) / 1000,
  'kilograms',
  ['That is 100,000 pennies.', 'A modern penny weighs 2.5 grams.'],
  MINT,
);
one(
  'Money',
  'quarters',
  'How many meters tall is a stack of $10,000 in US quarters?',
  40000 * 0.00175,
  'meters',
  ['That is 40,000 quarters.', 'Each is 1.75 mm thick.'],
  MINT,
);
one(
  'Money',
  'coffee',
  'Skipping a $5 coffee every day, how many dollars would you save in 30 years?',
  5 * 365.25 * 30,
  'dollars',
  ['$5 a day is about $1,826 a year.', 'Multiply by 30, ignoring interest.'],
  'Arithmetic',
);
one(
  'Money',
  'wage',
  'Earning $20 an hour for 40 hours every week, how many years would it take to earn a million dollars?',
  1e6 / (20 * 40 * 52),
  'years',
  ['That is $800 a week, or $41,600 a year.', 'Divide a million by that.'],
  'Arithmetic',
);
one(
  'Money',
  'double',
  'If a penny doubled in value every day for 30 days, starting at 1 cent on day 1, how many dollars would it be worth on day 30?',
  2 ** 29 / 100,
  'dollars',
  ['It doubles 29 times.', '2 to the 29th power is about 537 million cents.'],
  'Arithmetic',
);
one(
  'Money',
  'gold',
  'How many kilograms does one cubic meter of gold weigh?',
  19300,
  'kilograms',
  ['A cubic meter of water weighs 1,000 kg.', 'Gold is about 19.3 times as dense.'],
  'Royal Society of Chemistry',
);
one(
  'Money',
  'gold2',
  'Melted into one cube, how many meters wide would all the gold ever mined be?',
  Math.cbrt(216000 / 19.3),
  'meters',
  [
    'About 216,000 tonnes of gold have been mined.',
    'At 19.3 tonnes per cubic meter that is about 11,200 cubic meters.',
  ],
  'World Gold Council',
);
one(
  'Money',
  'cash',
  'How many US paper bills are in circulation worldwide for each person living in the US?',
  55e9 / 335e6,
  'bills',
  [
    'About 55 billion Federal Reserve notes were in circulation in 2024.',
    'The US has about 335 million people.',
  ],
  'US Federal Reserve; US Census Bureau',
);
one(
  'Money',
  'cash2',
  'Stacked flat, how many kilometers high would all US paper currency in circulation reach?',
  (55e9 * 0.00011) / 1000,
  'kilometers',
  ['About 55 billion notes were in circulation in 2024.', 'Each is about 0.11 mm thick.'],
  `US Federal Reserve; ${BEP}`,
);
one(
  'Money',
  'count-cash',
  'Counting one bill per second for 8 hours a day, how many years would it take to count a billion bills?',
  1e9 / 28800 / 365,
  'years',
  ['You count 28,800 bills a day.', 'That is about 10.5 million a year.'],
  'Arithmetic',
);

// ---------- Time ----------

one(
  'Time',
  'sec1',
  'How many days does it take for a million seconds to pass?',
  1e6 / 86400,
  'days',
  ['A day has 86,400 seconds.', 'Divide a million by that.'],
  'Arithmetic',
);
one(
  'Time',
  'sec2',
  'How old are you, in years, when you have lived one billion seconds?',
  1e9 / 31557600,
  'years',
  ['A year has about 31.6 million seconds.', 'Divide a billion by that.'],
  'Arithmetic',
);
one(
  'Time',
  'hours80',
  'How many hours are in an 80-year lifetime?',
  80 * 8766,
  'hours',
  ['A year has about 8,766 hours.', 'Multiply by 80.'],
  'Arithmetic',
);
one(
  'Time',
  'moons',
  'About how many full moons does a person live through in 80 years?',
  (80 * 365.25) / 29.53,
  'full moons',
  ['Full moons come about every 29.5 days.', 'That is about 12.4 a year.'],
  'NASA',
);
one(
  'Time',
  'weekend',
  'How many full years of an 80-year life fall on Saturdays and Sundays?',
  (80 * 2) / 7,
  'years',
  ['Weekends are two days in every seven.', 'Two sevenths of 80.'],
  'Arithmetic',
);
one(
  'Time',
  'clock',
  'How many kilometers does the tip of a 10 cm second hand travel in a year?',
  (Math.PI * 0.2 * YR_MIN) / 1000,
  'kilometers',
  ['Each minute it traces a circle of about 63 cm.', 'A year has about 526,000 minutes.'],
  'Geometry',
);
one(
  'Time',
  'egypt2',
  'How many 80-year lifetimes, end to end, reach back to the building of the Great Pyramid?',
  4580 / 80,
  'lifetimes',
  ['The Great Pyramid was built around 2560 BC.', 'That is about 4,580 years ago.'],
  'Encyclopaedia Britannica',
);
one(
  'Time',
  'gens',
  'Counting 25 years per generation, about how many generations separate you from Julius Caesar?',
  2070 / 25,
  'generations',
  ['Caesar died in 44 BC, about 2,070 years ago.', 'Divide by 25.'],
  'Standard 25-year generation',
);
one(
  'Time',
  'leap',
  'How many leap days does the Gregorian calendar have in 400 years?',
  97,
  'leap days',
  ['Every fourth year gives 100.', 'Three century years out of four are skipped.'],
  'US Naval Observatory',
);

// ---------- Everyday ----------

one(
  'Everyday',
  'type',
  'Typing 40 words a minute for an hour a day, how many days would it take to type out an 80,000-word novel?',
  80000 / 2400,
  'days',
  ['An hour of typing gives 2,400 words.', 'Divide 80,000 by 2,400.'],
  'Arithmetic',
);
one(
  'Everyday',
  'read',
  'Reading 250 words a minute for 30 minutes a day, how many 90,000-word novels can you finish in a year?',
  (250 * 30 * 365) / 90000,
  'novels',
  ['You read 7,500 words a day.', 'That is about 2.7 million words a year.'],
  'Brysbaert 2019, average reading speed',
);
one(
  'Everyday',
  'songs',
  'How many three-minute songs could you play back to back in a year?',
  YR_MIN / 3,
  'songs',
  ['A year has about 526,000 minutes.', 'Divide by 3.'],
  'Arithmetic',
);
one(
  'Everyday',
  'phone',
  'At 3 hours of phone use a day, how many full days a year is that?',
  (3 * 365) / 24,
  'days',
  ['That is 1,095 hours a year.', 'Divide by 24.'],
  'Arithmetic',
);
one(
  'Everyday',
  'commute',
  'Commuting 30 minutes each way, 230 days a year, how many full days do you spend commuting over 40 years?',
  (40 * 230) / 24,
  'days',
  ['An hour a day for 230 days is 230 hours a year.', 'Over 40 years that is 9,200 hours.'],
  'US Census Bureau average commute',
);
one(
  'Everyday',
  'tp',
  'Using 50 sheets a day, how many kilometers of toilet paper does one person use in 50 years?',
  (50 * 365 * 50 * 0.1) / 1000,
  'kilometers',
  ['That is about 912,000 sheets.', 'Each sheet is about 10 cm long.'],
  'Standard sheet size of about 10 cm',
);
one(
  'Everyday',
  'kettle',
  'How many phone charges take as much energy as running a 2,000-watt kettle for one hour?',
  2000 / 15,
  'charges',
  ['The kettle uses 2,000 watt-hours.', 'A phone battery holds about 15 watt-hours.'],
  'Typical smartphone battery capacity',
);
one(
  'Everyday',
  'bulb',
  'Left on all year, how many kilowatt-hours does one 60-watt bulb use?',
  (60 * 8760) / 1000,
  'kilowatt-hours',
  ['A year has 8,760 hours.', '60 watts × 8,760 hours = 525,600 watt-hours.'],
  'US Energy Information Administration',
);
one(
  'Everyday',
  'trash',
  'How many tonnes of trash does an average American throw out over 80 years?',
  (2.2 * 365.25 * 80) / 1000,
  'tonnes',
  [
    'The US average is about 2.2 kg (4.9 pounds) per person a day.',
    'That is about 0.8 tonnes a year.',
  ],
  'US EPA municipal solid waste facts',
);
one(
  'Everyday',
  'uswater',
  'How many liters of water does an average American family of four use at home in a year?',
  4 * 310 * 365,
  'liters',
  [
    'Each American uses about 310 liters (82 gallons) a day at home.',
    'Multiply by 4 people and 365 days.',
  ],
  'US EPA WaterSense',
);
one(
  'Everyday',
  'drive',
  'How many kilometers does an average American driver cover in 50 years of driving?',
  13500 * 1.609 * 50,
  'kilometers',
  ['The US average is about 13,500 miles, or 21,700 km, a year.', 'Multiply by 50.'],
  'US Federal Highway Administration',
);
one(
  'Everyday',
  'gas',
  'How many liters of gasoline does an average US driver burn in a decade?',
  ((13500 * 10) / 25) * 3.785,
  'liters',
  [
    'About 135,000 miles in ten years.',
    'At 25 miles per gallon that is 5,400 gallons of 3.8 liters each.',
  ],
  'US FHWA and EPA averages',
);
one(
  'Everyday',
  'tires',
  'How many times does a car tire turn during its 80,000 km life?',
  80e6 / 2,
  'turns',
  ['A typical tire rolls about 2 meters per turn.', 'Divide 80 million meters by 2.'],
  'Typical passenger tire size',
);
one(
  'Everyday',
  'photos',
  'If you took 10 phone photos a day for 50 years, how many gigabytes would they fill?',
  (10 * 365.25 * 50 * 3) / 1000,
  'gigabytes',
  ['That is about 183,000 photos.', 'Allow about 3 megabytes each.'],
  'Typical phone photo size',
);
one(
  'Everyday',
  'keys',
  'A novelist types 500 words a day. About how many keystrokes is that in a year?',
  500 * 6 * 365,
  'keystrokes',
  ['English averages about 6 keystrokes per word with the space.', 'That is 3,000 a day.'],
  'Standard typing measure',
);
one(
  'Everyday',
  'eggs',
  'How many eggs are produced in the United States each day?',
  110e9 / 365,
  'eggs',
  ['US farms produce about 110 billion eggs a year.', 'Divide by 365.'],
  'USDA National Agricultural Statistics Service',
);
one(
  'Everyday',
  'mail',
  'How many pieces of mail does the US Postal Service handle on an average day?',
  112e9 / 365,
  'pieces',
  ['USPS handled about 112 billion pieces in 2024.', 'Divide by 365.'],
  'US Postal Service, fiscal year 2024',
);
one(
  'Everyday',
  'flights',
  'How many passengers pass through US airport security on an average day?',
  900e6 / 365,
  'passengers',
  ['The TSA screened about 900 million people in 2024.', 'Divide by 365.'],
  'US Transportation Security Administration',
);
one(
  'Everyday',
  'worldflights',
  'About how many airline passengers fly worldwide on an average day?',
  4.4e9 / 365,
  'passengers',
  ['Airlines carried about 4.4 billion passengers in 2019.', 'Divide by 365.'],
  'International Civil Aviation Organization',
);
one(
  'Everyday',
  'births-world',
  'About how many babies are born worldwide every hour?',
  132e6 / 8760,
  'babies',
  ['About 132 million babies are born each year.', 'Divide by 8,760 hours.'],
  'UN World Population Prospects',
);
one(
  'Everyday',
  'oil',
  'How many liters of oil does the world use every second?',
  (100e6 * 159) / 86400,
  'liters',
  [
    'The world uses about 100 million barrels a day.',
    'A barrel is 159 liters, and a day is 86,400 seconds.',
  ],
  'US Energy Information Administration',
);
one(
  'Everyday',
  'cars',
  'How many kilometers long would a bumper-to-bumper line of all the motor vehicles in the world be?',
  (1.5e9 * 4.5) / 1000,
  'kilometers',
  ['There are roughly 1.5 billion motor vehicles in the world.', 'Allow about 4.5 meters each.'],
  'Hedges & Company and OICA fleet estimates',
);
one(
  'Everyday',
  'banana',
  "How many bananas would supply an adult's food energy for one day?",
  2000 / 105,
  'bananas',
  ['An adult needs about 2,000 calories a day.', 'A medium banana has about 105 calories.'],
  'USDA FoodData Central',
);
one(
  'Everyday',
  'rice',
  'About how many grains are in a one-kilogram bag of rice?',
  1000 / 0.02,
  'grains',
  ['A grain of rice weighs about 20 milligrams.', 'That is 50 grains per gram.'],
  'Typical milled rice grain weight',
);
one(
  'Everyday',
  'wheat',
  'How many kilograms of wheat does one hectare of farmland yield in a typical year worldwide?',
  3600,
  'kilograms',
  ['The world average yield is about 3.6 tonnes per hectare.', 'A hectare is 100 m by 100 m.'],
  'UN Food and Agriculture Organization',
);
one(
  'Everyday',
  'crowd-earth',
  'Giving each person one square meter, how many square kilometers would all humans stand in?',
  8.1e9 / 1e6,
  'square kilometers',
  ['There are about 8.1 billion people.', 'A square kilometer holds a million square meters.'],
  'UN World Population Prospects',
);
one(
  'Everyday',
  'hand-earth',
  'If everyone on Earth held hands in one line, how many times would it wrap around the equator?',
  (8.1e9 * 1.5) / 1000 / 40075,
  'times',
  [
    'Allow about 1.5 m per person with arms out.',
    '8.1 billion people stretch about 12 million km.',
    'The equator is about 40,000 km.',
  ],
  'UN World Population Prospects; NASA',
);
one(
  'Everyday',
  'books',
  'How many kilometers of shelving would the books of the Library of Congress fill?',
  (25e6 * 0.03) / 1000,
  'kilometers',
  ['The library holds about 25 million cataloged books.', 'Allow about 3 cm of shelf per book.'],
  'Library of Congress general information',
);
one(
  'Everyday',
  'wiki',
  'Reading one article every 10 minutes around the clock, how many years would all of English Wikipedia take?',
  (7e6 * 10) / YR_MIN,
  'years',
  [
    'English Wikipedia has about 7 million articles.',
    'You would read 144 a day, about 52,600 a year.',
  ],
  'Wikipedia size statistics',
);
one(
  'Everyday',
  'bricks',
  'About how many standard bricks are in a solid wall 10 m long, 2 m high, and one brick thick?',
  (10 / 0.225) * (2 / 0.075),
  'bricks',
  [
    'With mortar, each brick face is about 22.5 × 7.5 cm.',
    'That is about 60 bricks per square meter over 20 square meters.',
  ],
  'UK standard brick dimensions',
);
one(
  'Everyday',
  'paint',
  'How many liters of paint does it take to give two coats to 150 square meters of wall?',
  300 / 10,
  'liters',
  [
    'Two coats means covering 300 square meters.',
    'A liter of paint covers about 10 square meters.',
  ],
  'Typical paint coverage',
);
one(
  'Everyday',
  'airweight',
  'How many kilograms does the air in a 5 × 4 × 2.5 meter room weigh?',
  50 * 1.2,
  'kilograms',
  ['The room holds 50 cubic meters.', 'Air weighs about 1.2 kg per cubic meter.'],
  'International Standard Atmosphere',
);
one(
  'Everyday',
  'snow',
  'How many tonnes does 30 cm of fresh snow weigh on a 100 square meter roof?',
  3,
  'tonnes',
  [
    'That is 30 cubic meters of snow.',
    'Fresh snow is about a tenth as dense as water, 100 kg per cubic meter.',
  ],
  'NOAA National Severe Storms Laboratory',
);

// ---------- Sport ----------

one(
  'Sport',
  'marathon-steps',
  'About how many steps does a runner take in a marathon?',
  42195 / 1.1,
  'steps',
  ['A marathon is 42,195 meters.', 'A recreational runner covers about 1.1 m per step.'],
  'World Athletics',
);
one(
  'Sport',
  'bolt',
  'If Usain Bolt could hold his 100 m record pace for a whole marathon, how many minutes would it take?',
  ((42195 / 100) * 9.58) / 60,
  'minutes',
  ['His record is 9.58 seconds per 100 m.', 'A marathon is about 422 of those.'],
  'World Athletics',
);
one(
  'Sport',
  'swim',
  'How many lengths of an Olympic pool add up to a marathon?',
  42195 / 50,
  'lengths',
  ['A marathon is 42,195 m.', 'An Olympic pool is 50 m long.'],
  'World Aquatics',
);
one(
  'Sport',
  'channel',
  'How many lengths of an Olympic pool equal a swim across the English Channel?',
  34000 / 50,
  'lengths',
  ['The shortest crossing is about 34 km.', 'Each length is 50 m.'],
  'Channel Swimming Association',
);
one(
  'Sport',
  'golf',
  'How many golf balls lined up would stretch the length of a 400-meter hole?',
  400 / 0.0427,
  'golf balls',
  ['A golf ball is 4.27 cm across.', 'About 23 balls fit in a meter.'],
  'R&A Rules of Golf',
);
one(
  'Sport',
  'tour',
  'About how many pedal revolutions does a rider make over a whole Tour de France?',
  (3400 / 40) * 60 * 85,
  'revolutions',
  [
    'The race is about 3,400 km at around 40 km/h, or 85 hours.',
    'Riders turn the pedals about 85 times a minute.',
  ],
  'Tour de France averages',
);
one(
  'Sport',
  'soccer',
  'How many kilometers does a professional midfielder run over a 38-game season?',
  11 * 38,
  'kilometers',
  ['Midfielders cover about 11 km a match.', 'Multiply by 38.'],
  'Typical top-league tracking data',
);
one(
  'Sport',
  'baseball',
  'How many baseballs laid side by side would span the 27.4 meters between bases?',
  27.43 / 0.074,
  'baseballs',
  ['A baseball is about 7.4 cm across.', 'The bases are 90 feet, or 27.4 m, apart.'],
  'Official Baseball Rules',
);
one(
  'Sport',
  'everest-stairs',
  'Climbing 10 floors a day, how many days would it take to climb the height of Everest?',
  8849 / 30,
  'days',
  ['Everest is 8,849 m tall.', 'Ten floors is about 30 meters.'],
  'Nepal and China survey, 2020',
);
one(
  'Sport',
  'track',
  "Running one 400 m lap a day, how many years would it take to cover the length of Earth's equator?",
  40075 / 0.4 / 365.25,
  'years',
  ['The equator is about 40,075 km, or 100,000 laps.', 'Divide by 365 laps a year.'],
  'NASA',
);
one(
  'Sport',
  'pingpong',
  'About how many table tennis balls would fill a one-cubic-meter box?',
  0.6 / ((Math.PI / 6) * 0.04 ** 3),
  'balls',
  [
    'Each ball is 4 cm across, about 33.5 cubic cm.',
    'Loosely packed balls fill about 60% of the space.',
  ],
  'ITTF ball size; random packing of spheres',
);
one(
  'Sport',
  'court-people',
  'How many people could stand on a basketball court at four per square meter?',
  28 * 15 * 4,
  'people',
  ['An international court is 28 × 15 m, or 420 square meters.', 'Multiply by 4.'],
  'FIBA court dimensions',
);

// ---------- More Earth ----------

one(
  'Earth',
  'sahara',
  'How many soccer pitches would fit in the Sahara?',
  (9.2e6 * 1e6) / 7140,
  'pitches',
  ['The Sahara covers about 9.2 million square km.', 'About 140 pitches fit in a square km.'],
  'Encyclopaedia Britannica',
);
one(
  'Earth',
  'plates',
  'Tectonic plates drift about 5 cm a year. How many kilometers is that in 10 million years?',
  (0.05 * 1e7) / 1000,
  'kilometers',
  ['5 cm a year is 50 km per million years.', 'Multiply by 10.'],
  'US Geological Survey',
);
one(
  'Earth',
  'core',
  'Dropping at 10 km/h, how many days would it take to reach the center of Earth?',
  6371 / 240,
  'days',
  ["Earth's center is about 6,371 km down.", 'At 10 km/h you cover 240 km a day.'],
  'NASA',
);
one(
  'Earth',
  'lightning',
  'About how many lightning flashes happen on Earth in a day?',
  44 * 86400,
  'flashes',
  ['Satellites count about 44 flashes a second worldwide.', 'A day has 86,400 seconds.'],
  'NASA lightning observations, Christian et al. 2003',
);
one(
  'Earth',
  'greenland',
  'How many Olympic pools could the Greenland ice sheet fill?',
  (2.9e6 * 1e9) / 2500,
  'pools',
  [
    'Greenland holds about 2.9 million cubic km of ice.',
    'A cubic km equals 400,000 Olympic pools.',
  ],
  'US National Snow and Ice Data Center',
);
one(
  'Earth',
  'wall',
  'Walking 30 km a day, how many days would it take to walk every section of the Great Wall of China?',
  21196 / 30,
  'days',
  ['A 2012 survey measured about 21,200 km of walls in all.', 'Divide by 30.'],
  "China's State Administration of Cultural Heritage",
);
one(
  'Earth',
  'sound-earth',
  'How many hours would sound take to travel once around the equator?',
  40075000 / 343 / 3600,
  'hours',
  ['The equator is about 40,075 km.', 'Sound travels about 1,235 km/h.'],
  'NASA',
);
one(
  'Earth',
  'light-earth',
  'How many times could light circle Earth in one second?',
  299792 / 40075,
  'times',
  ['Light travels 299,792 km in a second.', 'The equator is 40,075 km.'],
  'NASA',
);
one(
  'Earth',
  'jet',
  'Flying nonstop at 900 km/h, how many hours would a lap of the equator take?',
  40075 / 900,
  'hours',
  ['The equator is about 40,075 km.', 'Divide by 900.'],
  'NASA',
);

// ---------- More one-offs ----------

one(
  'Space',
  'moon-earths',
  'About how many Moons would fit inside Earth by volume?',
  (12742 / 3475) ** 3,
  'Moons',
  ['Earth is about 3.67 times as wide as the Moon.', 'Cube that ratio to compare volumes.'],
  NASA,
);
one(
  'Space',
  'mars-signal',
  'When Mars is 225 million km from Earth, how many minutes does a radio message take to get there?',
  225e6 / 299792 / 60,
  'minutes',
  ['Radio travels at about 300,000 km per second.', 'That works out to 18 million km a minute.'],
  NASA,
);
one(
  'Space',
  'apollo',
  'Apollo 11 took about three days to reach the Moon. What was its average speed in km/h?',
  MOON / 76,
  'km/h',
  ['The Moon is about 384,400 km away.', 'The trip to lunar orbit took about 76 hours.'],
  'NASA Apollo 11 mission log',
);
one(
  'Space',
  'galaxy',
  'How many years would light need to cross the Milky Way?',
  100000,
  'years',
  [
    'The disk of the Milky Way is about 100,000 light-years across.',
    'Light covers one light-year each year.',
  ],
  'NASA',
);
one(
  'Space',
  'galyear',
  'How many trips around the center of the Milky Way has the Sun made in its lifetime?',
  4.6e9 / 230e6,
  'trips',
  [
    'The Sun is about 4.6 billion years old.',
    'One lap of the galaxy takes about 230 million years.',
  ],
  'NASA',
);
one(
  'Space',
  'jupiter-day',
  'How many times does Jupiter spin during one Earth week?',
  168 / 9.9,
  'turns',
  ['A day on Jupiter lasts just under 10 hours.', 'A week has 168 hours.'],
  NASA,
);
one(
  'Space',
  'saturn-rings',
  "How many Earths side by side would span Saturn's main rings?",
  280000 / 12742,
  'Earths',
  ["Saturn's main rings stretch about 280,000 km across.", 'Earth is about 12,740 km across.'],
  'NASA',
);
one(
  'Space',
  'hubble',
  'How many orbits did the Hubble Space Telescope complete in its first 30 years?',
  (30 * 365.25 * 1440) / 95,
  'orbits',
  [
    'Hubble circles Earth about every 95 minutes.',
    'That is about 15 orbits a day, or 5,500 a year.',
  ],
  'NASA Hubble facts',
);
one(
  'Space',
  'stars-count',
  'Counting one star per second, how many years would it take to count 100 billion stars in the Milky Way?',
  1e11 / 31557600,
  'years',
  [
    'A year has about 31.6 million seconds.',
    'A billion seconds is about 32 years, so multiply by 100.',
  ],
  'NASA',
);

one(
  'Earth',
  'kola',
  'How many Empire State Buildings stacked up would fill the depth of the deepest hole ever drilled?',
  12262 / 443,
  'buildings',
  [
    'The Kola Superdeep Borehole in Russia reached about 12,260 m.',
    'The Empire State Building is 443 m to its tip.',
  ],
  'Encyclopaedia Britannica; CTBUH',
);
one(
  'Earth',
  'hawaii-move',
  'The Pacific Plate carries Hawaii about 7 cm a year. How many kilometers is that in 5 million years?',
  (0.07 * 5e6) / 1000,
  'kilometers',
  ['7 cm a year is 70 km every million years.', 'Multiply by 5.'],
  'US Geological Survey',
);
one(
  'Earth',
  'amazon-day',
  'How many cubic kilometers of water does the Amazon River pour into the sea in a day?',
  (209000 * 86400) / 1e9,
  'cubic kilometers',
  [
    'The Amazon carries about 209,000 cubic meters a second.',
    'A cubic kilometer is a billion cubic meters.',
  ],
  'Encyclopaedia Britannica',
);
one(
  'Earth',
  'baikal',
  'How many years of flow from the Niagara River would it take to fill Lake Baikal?',
  23600e9 / 5800 / 31557600,
  'years',
  [
    'Lake Baikal holds about 23,600 cubic km.',
    'The Niagara River carries about 5,800 cubic meters a second.',
    'That is about 183 cubic km a year.',
  ],
  'Encyclopaedia Britannica; International Joint Commission',
);
one(
  'Earth',
  'canyon',
  'How many Statues of Liberty stacked up would reach from the bottom of the Grand Canyon to the rim?',
  1600 / 93,
  'statues',
  [
    'The canyon averages about 1,600 m deep.',
    'The Statue of Liberty is 93 m from ground to torch.',
  ],
  'US National Park Service',
);
one(
  'Earth',
  'dead-sea',
  'About how many kilograms of salt are dissolved in one cubic meter of seawater?',
  35,
  'kilograms',
  ['A cubic meter of water is about 1,000 kg.', 'Seawater is about 3.5% salt.'],
  'US Geological Survey',
);
one(
  'Earth',
  'fresh',
  'Of every 10,000 liters of water on Earth, about how many liters are fresh water?',
  250,
  'liters',
  ["Only about 2.5% of Earth's water is fresh.", 'Most of that is locked in ice and underground.'],
  'US Geological Survey',
);
one(
  'Earth',
  'land-share',
  'If all the land on Earth were divided equally, how many soccer pitches would each person get?',
  149e12 / 8.1e9 / 7140,
  'pitches',
  [
    'Earth has about 149 million square km of land.',
    'Shared by 8.1 billion people, that is about 18,400 square meters each.',
    'A pitch is about 7,140 square meters.',
  ],
  'NASA; UN; FIFA',
);

one(
  'Nature',
  'redwood',
  'How many double-decker buses stacked up would match the tallest known tree?',
  116 / 4.4,
  'buses',
  [
    'Hyperion, a coast redwood, is about 116 m tall.',
    'A London double-decker is about 4.4 m tall.',
  ],
  'US National Park Service; Transport for London',
);
one(
  'Nature',
  'sequoia',
  'About how many bathtubs of water would match the volume of wood in the trunk of General Sherman, the largest tree?',
  1487 / 0.15,
  'bathtubs',
  ['Its trunk holds about 1,487 cubic meters.', 'A bathtub holds about 0.15 cubic meters.'],
  'US National Park Service',
);
one(
  'Nature',
  'cattle',
  'About how many cattle are there in the world for every 100 people?',
  (1.55e9 / 8e9) * 100,
  'cattle',
  [
    'There are roughly 1.55 billion cattle worldwide.',
    'That compares with about 8 billion people.',
  ],
  'UN Food and Agriculture Organization, FAOSTAT',
);
one(
  'Nature',
  'godwit',
  'A bar-tailed godwit flew about 13,500 km nonstop in 11 days. What was its average speed in km/h?',
  13560 / (11 * 24),
  'km/h',
  ['Eleven days is 264 hours.', 'Divide 13,560 km by 264.'],
  'US Geological Survey, 2022 tracking record',
);
one(
  'Nature',
  'bamboo',
  'The fastest bamboo grows about 90 cm a day. How many days would it need to grow as tall as a 10-story building?',
  3000 / 90,
  'days',
  ['Ten stories is about 30 m, or 3,000 cm.', 'Divide by 90 cm a day.'],
  'Guinness World Records, fastest-growing plant',
);
one(
  'Nature',
  'cicada',
  'How many days does a 17-year periodical cicada spend underground?',
  17 * 365.25,
  'days',
  ['Each year has about 365 days.', 'Multiply by 17.'],
  'Smithsonian Institution',
);

one(
  'Body',
  'bones',
  'How many bones are there altogether in a classroom of 30 adults?',
  30 * 206,
  'bones',
  ['An adult skeleton has 206 bones.', 'Multiply by 30.'],
  'Cleveland Clinic',
);
one(
  'Body',
  'teeth',
  'How many teeth are there altogether among 1,000 adults with a full set, wisdom teeth included?',
  32000,
  'teeth',
  ['A full adult set has 32 teeth.', 'Multiply by 1,000.'],
  'American Dental Association',
);
one(
  'Body',
  'blood-town',
  'How many liters of blood are flowing in a town of 10,000 adults?',
  50000,
  'liters',
  ['An adult has about 5 liters of blood.', 'Multiply by 10,000.'],
  'American Red Cross',
);
one(
  'Body',
  'meals',
  'Eating three meals a day, how many meals do you eat between ages 20 and 70?',
  3 * 365.25 * 50,
  'meals',
  ['That is about 1,096 meals a year.', 'Multiply by 50 years.'],
  'Arithmetic',
);
one(
  'Body',
  'walk-work',
  'A nurse walks 8 km per shift. How many kilometers is that over 200 shifts a year for 25 years?',
  8 * 200 * 25,
  'kilometers',
  ['That is 1,600 km a year.', 'Multiply by 25 years.'],
  'Arithmetic from the stated assumptions',
);
one(
  'Body',
  'heart-day',
  'About how many times does your heart beat during a two-hour film?',
  70 * 120,
  'beats',
  ['A resting heart beats about 70 times a minute.', 'Two hours is 120 minutes.'],
  AHA,
);
one(
  'Body',
  'speak-books',
  'If everything an average person said in a year were printed, about how many 80,000-word books would it fill?',
  (16000 * 365) / 80000,
  'books',
  ['Adults speak roughly 16,000 words a day.', 'That is about 5.8 million words a year.'],
  'Mehl et al. 2007, Science',
);

one(
  'Money',
  'nickels',
  'How many kilograms does $500 in US nickels weigh?',
  50,
  'kilograms',
  ['That is 10,000 nickels.', 'Each nickel weighs exactly 5 grams.'],
  MINT,
);
one(
  'Money',
  'dimes',
  'How many US dimes laid edge to edge would stretch one kilometer?',
  1000 / 0.01791,
  'dimes',
  ['A dime is 17.91 mm across.', 'About 56 dimes fit in a meter.'],
  MINT,
);
one(
  'Money',
  'interest',
  'Growing 7% a year, about how many dollars does $1,000 become after 50 years?',
  1000 * 1.07 ** 50,
  'dollars',
  ['At 7%, money doubles about every 10 years.', 'Five doublings multiplies it by about 30.'],
  'Compound interest arithmetic',
);
one(
  'Money',
  'billion-sec',
  'If you had saved $10,000 every day since the year 1 AD, about how many dollars would you have now?',
  10000 * 365.25 * 2026,
  'dollars',
  ['That is about 740,000 days.', 'Multiply by $10,000.'],
  'Arithmetic',
);
one(
  'Money',
  'hundred',
  'How many kilograms would a billion dollars weigh in $100 bills?',
  10000,
  'kilograms',
  ['That is 10 million bills.', 'Each weighs about 1 gram.'],
  BEP,
);
one(
  'Money',
  'rent',
  'Paying $1,500 a month in rent, how many dollars do you pay over 30 years?',
  1500 * 360,
  'dollars',
  ['That is $18,000 a year.', 'Multiply by 30.'],
  'Arithmetic',
);

one(
  'Time',
  'minutes-week',
  'How many minutes are in a four-week vacation?',
  28 * 1440,
  'minutes',
  ['A day has 1,440 minutes.', 'Multiply by 28.'],
  'Arithmetic',
);
one(
  'Time',
  'work-hours',
  'Working 40 hours a week for 48 weeks a year, how many hours do you work in 40 years?',
  40 * 48 * 40,
  'hours',
  ['That is 1,920 hours a year.', 'Multiply by 40.'],
  'Arithmetic',
);
one(
  'Time',
  'school',
  'Spending 6 hours in class for 180 days a year, how many hours of class is 12 years of school?',
  6 * 180 * 12,
  'hours',
  ['That is 1,080 hours a year.', 'Multiply by 12.'],
  'Typical US school calendar',
);
one(
  'Time',
  'rome',
  'About how many days are in 1,000 years?',
  365242,
  'days',
  ['A calendar year averages about 365.24 days.', 'Multiply by 1,000.'],
  'Gregorian calendar average',
);
one(
  'Time',
  'tv',
  'Watching one 45-minute episode a day, how many full days of viewing is that in 10 years?',
  (45 * 3652) / 1440,
  'days',
  ['That is about 164,000 minutes.', 'Divide by 1,440 minutes in a day.'],
  'Arithmetic',
);

one(
  'Everyday',
  'container',
  'How many 12-meter shipping containers end to end would stretch from London to Edinburgh, about 530 km?',
  530000 / 12.2,
  'containers',
  ['A standard 40-foot container is 12.2 m long.', 'About 82 fit in a kilometer.'],
  'ISO shipping container dimensions',
);
one(
  'Everyday',
  'ship',
  'A container ship carrying 20,000 twenty-foot containers unloads them into one line. How many kilometers long is it?',
  (20000 * 6.06) / 1000,
  'kilometers',
  ['A twenty-foot container is about 6.06 m long.', 'Multiply by 20,000.'],
  'ISO shipping container dimensions',
);
one(
  'Everyday',
  'novel-letters',
  'About how many letters are in a 300-page novel?',
  300 * 300 * 4.7,
  'letters',
  [
    'A page holds around 300 words, so 90,000 words.',
    'English words average just under 5 letters.',
  ],
  'Typical page count and English word length',
);
one(
  'Everyday',
  'wifi',
  'How many hours would a 100 megabit-per-second connection take to download 1 terabyte?',
  8e6 / 100 / 3600,
  'hours',
  ['A terabyte is 8 million megabits.', 'At 100 per second that takes 80,000 seconds.'],
  'Unit conversion',
);
one(
  'Everyday',
  'pixels',
  'How many pixels are on a 4K television screen?',
  3840 * 2160,
  'pixels',
  ['A 4K UHD screen is 3,840 pixels wide and 2,160 tall.', 'Multiply the two.'],
  'ITU UHD standard',
);
one(
  'Everyday',
  'frames',
  'How many individual frames are in a two-hour film shot at 24 frames per second?',
  24 * 7200,
  'frames',
  ['Two hours is 7,200 seconds.', 'Multiply by 24.'],
  'Standard cinema frame rate',
);
one(
  'Everyday',
  'vinyl',
  'How many times does an LP record turn while playing a 20-minute side?',
  (100 / 3) * 20,
  'turns',
  ['An LP spins at 33.3 revolutions a minute.', 'Multiply by 20.'],
  'Standard LP speed',
);
one(
  'Everyday',
  'engine',
  'How many times does a car engine turn over during a 3-hour highway drive?',
  2400 * 180,
  'turns',
  ['Cruising engines run around 2,400 revolutions a minute.', 'Three hours is 180 minutes.'],
  'Typical highway engine speed',
);
one(
  'Everyday',
  'lego',
  'How many standard Lego bricks stacked up would reach 3 meters?',
  3000 / 9.6,
  'bricks',
  ['A standard Lego brick is 9.6 mm tall.', 'About 104 bricks make a meter.'],
  'Lego brick dimensions',
);
one(
  'Everyday',
  'a4',
  'How many square meters would 10 reams of A4 paper cover, laid flat?',
  5000 * 0.0625,
  'square meters',
  ['Ten reams is 5,000 sheets.', 'Sixteen A4 sheets cover one square meter.'],
  'ISO 216 paper sizes',
);
one(
  'Everyday',
  'a4w',
  'How many kilograms do 100,000 sheets of standard A4 office paper weigh?',
  500,
  'kilograms',
  [
    'A4 is one sixteenth of a square meter.',
    'At 80 grams per square meter, each sheet weighs 5 grams.',
  ],
  'ISO 216 paper sizes',
);
one(
  'Everyday',
  'handshakes',
  'If 100 people at a party each shake hands once with everyone else, how many handshakes happen?',
  4950,
  'handshakes',
  ['Each of 100 people shakes 99 hands.', 'Halve 9,900 so no handshake is counted twice.'],
  'Arithmetic',
);
one(
  'Everyday',
  'fold',
  'Folding a 0.1 mm sheet of paper in half 20 times would, in theory, make it how many meters thick?',
  0.0001 * 2 ** 20,
  'meters',
  ['Each fold doubles the thickness.', 'Twenty doublings multiply 0.0001 m by about 1.05 million.'],
  'Arithmetic',
);
one(
  'Everyday',
  'electric-home',
  'How many kilowatt-hours does an average US home use in a month?',
  10791 / 12,
  'kilowatt-hours',
  ['The average US household buys about 10,800 kWh a year.', 'Divide by 12.'],
  'US Energy Information Administration',
);
one(
  'Everyday',
  'co2car',
  'How many kilograms of CO2 come from burning a full 50-liter tank of gasoline?',
  50 * 2.35,
  'kilograms',
  [
    'Each liter of gasoline produces about 2.35 kg of CO2.',
    'It weighs more than the fuel because it takes oxygen from the air.',
  ],
  'US EPA greenhouse gas equivalencies',
);
one(
  'Everyday',
  'choc',
  'How many 250-calorie candy bars hold the food energy an adult uses in a year?',
  (2200 * 365) / 250,
  'bars',
  ['About 2,200 calories a day is roughly 800,000 a year.', 'Divide by 250.'],
  'US Dietary Guidelines',
);
one(
  'Everyday',
  'water-life',
  'Drinking 2 liters of water a day, how many bathtubs is that over 75 years?',
  (2 * 365.25 * 75) / 150,
  'bathtubs',
  ['That adds up to about 55,000 liters.', 'A bath holds about 150 liters.'],
  'Arithmetic from the stated assumptions',
);

one(
  'Sport',
  'swim-year',
  'Swimming 40 lengths of a 25 m pool three times a week, how many kilometers do you swim in a year?',
  156,
  'kilometers',
  ['Each swim is 1 km.', 'Three a week for 52 weeks.'],
  'Arithmetic',
);
one(
  'Sport',
  'indy',
  'At an average 300 km/h, how many minutes does a 500-mile motor race take?',
  (804.7 / 300) * 60,
  'minutes',
  ['500 miles is about 805 km.', 'At 300 km/h that takes about 2.7 hours.'],
  'Unit conversion',
);
one(
  'Sport',
  'mlb',
  'How many regular-season games do all 30 Major League Baseball teams play in a year, counting each game once?',
  (30 * 162) / 2,
  'games',
  ['Each team plays 162 games.', 'Multiply by 30 and halve, since two teams share each game.'],
  'Major League Baseball schedule',
);
one(
  'Sport',
  'cricket',
  'How many legal deliveries are bowled in a full one-day international with 50 overs per side?',
  600,
  'deliveries',
  ['An over has 6 deliveries.', 'Two innings of 50 overs make 100 overs.'],
  'ICC playing conditions',
);
one(
  'Sport',
  'track-laps',
  'How many laps of a standard 400 m running track make up a marathon?',
  42195 / 400,
  'laps',
  ['A marathon is 42,195 m.', 'Divide by 400.'],
  'World Athletics',
);
one(
  'Sport',
  'bike-wheel',
  'How many times does a road bike wheel turn in a 100 km ride?',
  100000 / 2.1,
  'turns',
  ['A road wheel rolls about 2.1 m per turn.', 'Divide 100,000 m by 2.1.'],
  'Standard 700c wheel size',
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
  'Arithmetic',
);

// ---------- Scaled everyday templates ----------

const RATES: [string, number, string, string, string, string][] = [
  // phrase, per-day amount, unit, working, source, topic
  [
    'heartbeats does an adult have',
    70 * 1440,
    'beats',
    'About 70 beats a minute is roughly 100,000 a day.',
    AHA,
    'Body',
  ],
  [
    'breaths does an adult take',
    15 * 1440,
    'breaths',
    'About 15 breaths a minute is roughly 21,600 a day.',
    'Cleveland Clinic',
    'Body',
  ],
  [
    'calories does an adult eat',
    2200,
    'calories',
    'An adult eats roughly 2,200 calories a day.',
    'US Dietary Guidelines',
    'Body',
  ],
  [
    'hours does an adult spend asleep',
    7.5,
    'hours',
    'Adults sleep about 7.5 hours a night.',
    'US CDC',
    'Body',
  ],
  [
    'kilometers does Earth travel around the Sun',
    29.78 * 86400,
    'kilometers',
    'At about 30 km/s, Earth covers 2.6 million km a day.',
    NASA,
    'Space',
  ],
  [
    'barrels of oil does the world consume',
    100e6,
    'barrels',
    'The world uses about 100 million barrels a day.',
    'US Energy Information Administration',
    'Everyday',
  ],
  [
    'babies are born worldwide',
    132e6 / 365,
    'babies',
    'About 360,000 babies are born each day.',
    'UN World Population Prospects',
    'People',
  ],
  [
    'orbits around Earth does the Moon complete',
    1 / 27.32,
    'orbits',
    'The Moon orbits Earth every 27.3 days.',
    NASA,
    'Space',
  ],
  [
    'high tides does Boston Harbor get',
    1.93,
    'high tides',
    'High tides there come about every 12.4 hours, just under two a day.',
    'NOAA',
    'Earth',
  ],
  [
    'millimeters do fingernails grow',
    0.114,
    'millimeters',
    'Fingernails grow about 3.47 mm a month, or 0.114 mm a day.',
    'Yaemsiri et al. 2010',
    'Body',
  ],
  [
    'centimeters farther from Earth does the Moon drift',
    3.8 / 365.25,
    'centimeters',
    'The Moon recedes about 3.8 cm a year.',
    'NASA lunar laser ranging',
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
for (const [what, rate, unit, why, src, topic] of RATES) {
  const q = family(topic, `rate-${what}`, src);
  // Human habits and today's rates only stretch so far.
  const most = /oil|babies/.test(what) ? 400 : 30000;
  for (const [span, d] of some(
    SPANS.filter(([, d]) => d <= most && rate * d >= 5),
    2,
  ))
    q(`About how many ${what} ${span}?`, rate * d, unit, [why, `Count that over ${f(d)} days.`]);
}

// Comparing weights of familiar things, in kilograms.
const HEAVY: [string, number, string][] = [
  ['a blue whale', 150000, 'NOAA'],
  ['an African elephant', 6000, 'San Diego Zoo'],
  ['a new passenger vehicle', 1900, 'US EPA Automotive Trends Report'],
  ['a fully loaded Boeing 747', 400000, 'Boeing'],
  ['the Eiffel Tower', 10.1e6, 'Eiffel Tower official site'],
  ['a concert grand piano', 480, 'Steinway Model D specifications'],
  ['a hippopotamus', 1500, 'San Diego Zoo'],
  ['the International Space Station', 420000, 'NASA'],
];
const LIGHT: [string, string, number, string][] = [
  ['medium apples', 'one apple', 0.18, 'USDA'],
  ['tennis balls', 'one ball', 0.058, 'ITF'],
  ['US quarters', 'one quarter', 0.00567, 'US Mint'],
  ['large eggs', 'one egg', 0.057, 'USDA'],
  ['liters of milk', 'one liter', 1.03, 'USDA'],
  ['basketballs', 'one ball', 0.62, 'FIBA'],
  ['sheets of printer paper', 'one sheet', 0.005, '80 gsm A4 paper'],
  ['soccer balls', 'one ball', 0.43, 'IFAB Laws of the Game'],
  ['cans of soda', 'one can', 0.37, '355 ml can'],
  ['bricks', 'one brick', 2.3, 'typical clay brick'],
];
const mass = (kg: number) =>
  kg >= 10000 ? `${f(kg / 1000)} tonnes` : kg >= 1 ? `${f(kg)} kg` : `${f(sig(kg * 1000))} grams`;
{
  const q = family('Measure', 'weigh', '');
  const lights = random.shuffle(LIGHT);
  for (let i = 0; i < 16; i++) {
    const [h, hw, hs] = HEAVY[i % HEAVY.length];
    const [l, each, lw, ls] = lights[(i + Math.floor(i / 8) * 3) % lights.length];
    const unit = l.replace(/^(US|medium|large) /, '').replace(' of printer paper', '');
    q(
      `About how many ${l} weigh as much as ${h}?`,
      hw / lw,
      unit,
      [`${h} weighs about ${mass(hw)}.`, `${each} weighs about ${mass(lw)}.`],
      [h, l],
      `${hs}; ${ls}`,
    );
  }
}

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
