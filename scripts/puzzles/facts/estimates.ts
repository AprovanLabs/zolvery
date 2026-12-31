// Turns measured facts into Rough Guess questions. Each fact gets one template.
import { type Question, ROUNDS, readQuestions, show } from '../../../games/rough-guess/numbers';
import type { Random } from '../../../packages/kit/src/api';
import { draftProblem } from '../../../packages/kit/src/platform/supply';
import { creditOf, type Fact, usable } from './bank';
import { type Draft, sourcesOf } from './draft';
import { agrees } from './working';

// ---------- World Bank indicators ----------

export interface Indicator {
  code: string;
  set: string;
  unit: string;
  topic: string;
  /** Multiplies the published figure. */
  scale?: number;
  /** Smallest value worth asking about. */
  least?: number;
  /** Skips the pandemic years. */
  travel?: boolean;
}

const ind = (
  code: string,
  set: string,
  unit: string,
  topic: string,
  o: Partial<Indicator> = {},
): Indicator => ({
  code,
  set,
  unit,
  topic,
  ...o,
});

export const INDICATORS: Indicator[] = [
  ind('SP.POP.TOTL', 'population', 'people', 'People'),
  ind('SP.DYN.CBRT.IN', 'birth-rate', 'births per 1,000 people', 'People'),
  ind('SP.DYN.LE00.IN', 'life-expectancy', 'years', 'Body'),
  ind('SP.POP.65UP.TO.ZS', 'seniors', '% of people', 'People'),
  ind('SP.POP.0014.TO.ZS', 'children', '% of people', 'People'),
  ind('SP.RUR.TOTL', 'rural', 'people', 'People', { least: 50000 }),
  ind('SL.TLF.TOTL.IN', 'workforce', 'people', 'Everyday'),
  ind('SE.PRM.ENRL', 'pupils', 'pupils', 'Everyday'),
  ind('AG.LND.TOTL.K2', 'land', 'km²', 'Earth'),
  ind('AG.LND.FRST.K2', 'forest', 'km²', 'Nature', { least: 100 }),
  ind('AG.LND.AGRI.K2', 'farmland', 'km²', 'Earth', { least: 100 }),
  ind('AG.PRD.CREL.MT', 'grain', 'tonnes', 'Everyday', { least: 10000 }),
  ind('ER.FSH.PROD.MT', 'fish', 'tonnes', 'Nature', { least: 1000 }),
  ind('EN.MAM.THRD.NO', 'threatened-mammals', 'species', 'Nature'),
  ind('EN.BIR.THRD.NO', 'threatened-birds', 'species', 'Nature'),
  ind('ER.LND.PTLD.ZS', 'protected-land', '% of land', 'Nature'),
  ind('AG.LND.PRCP.MM', 'rainfall', 'mm per year', 'Earth'),
  ind('ER.H2O.FWTL.K3', 'water-use', 'm³ per year', 'Everyday', { scale: 1e9 }),
  ind('EG.USE.ELEC.KH.PC', 'electricity', 'kWh per person per year', 'Everyday'),
  ind('EG.ELC.RNEW.ZS', 'renewables', '% of electricity', 'Everyday'),
  ind('EN.GHG.CO2.MT.CE.AR5', 'co2', 'tonnes per year', 'Earth', { scale: 1e6 }),
  ind('IS.AIR.PSGR', 'air-passengers', 'passengers', 'Travel', { least: 100000, travel: true }),
  ind('IS.AIR.DPRT', 'flights', 'flights', 'Travel', { least: 5000, travel: true }),
  ind('ST.INT.ARVL', 'tourists', 'arrivals', 'Travel', { least: 100000, travel: true }),
  ind('IS.RRS.TOTL.KM', 'railways', 'km', 'Travel', { least: 500 }),
  ind('IS.SHP.GOOD.TU', 'containers', '20-foot containers', 'Travel', { least: 50000 }),
  ind('IT.NET.USER.ZS', 'internet', '% of people', 'Everyday'),
  ind('IT.CEL.SETS', 'mobile', 'subscriptions', 'Everyday'),
  ind('SH.MED.BEDS.ZS', 'hospital-beds', 'beds per 1,000 people', 'Body'),
  ind('SH.MED.PHYS.ZS', 'doctors', 'doctors per 1,000 people', 'Body'),
  ind('SH.XPD.CHEX.PC.CD', 'health-spending', 'US$ per person per year', 'Money'),
  ind('NY.GDP.MKTP.CD', 'gdp', 'US$', 'Money'),
  ind('NE.EXP.GNFS.CD', 'exports', 'US$', 'Money'),
  ind('IP.JRN.ARTC.SC', 'papers', 'articles', 'Everyday', { least: 600 }),
];

// ---------- Wording ----------

const sig = (n: number) => Number(n.toPrecision(3));
/** A figure for working: exact when short, else three significant figures. */
const fig = (n: number) => (Number.isInteger(n) && n < 1000 ? n.toLocaleString('en-US') : show(n));
/** The value `fig` shows, so working adds up. */
const r3 = (n: number) => (Number.isInteger(n) && n < 1000 ? n : sig(n));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const poss = (s: string) =>
  /^(the .*(States|Netherlands|Philippines|Emirates|Bahamas))$/.test(s) ? `${s}'` : `${s}'s`;
const an = (s: string) => (/^(hour|[aeio]|u(?!ni|ra))/i.test(s) ? `an ${s}` : `a ${s}`);

const YEAR_S = 365 * 86400;
const LIGHT_YEAR = 9.46e12;
const MARATHON = 42.195;

interface In {
  v: number;
  /** `v` as shown. */
  s: string;
  /** The subject inside a sentence. */
  n: string;
  y: number;
  pop: number;
  land: number;
  m: Record<string, any>;
}
type Made = [ask: string, answer: number, unit: string, steps: string[]] | null | false;
interface Template {
  family: string;
  make: (x: In) => Made;
  topic?: string;
}
const t = (family: string, make: Template['make'], topic?: string): Template => ({
  family,
  make,
  topic,
});

/** Periods of a year, shortest first. */
const SPANS: [string, string, number][] = [
  ['second', 'every second', YEAR_S],
  ['minute', 'every minute', 525600],
  ['hour', 'every hour', 8760],
  ['day', 'every day', 365],
  ['week', 'every week', 52],
];
/** The shortest period in which a yearly amount reaches `least`. */
const span = (v: number, least = 20, from = 'second') =>
  SPANS.slice(SPANS.findIndex((s) => s[0] === from)).find((s) => v / s[2] >= least);

/** A yearly total, asked per shorter period. */
const rate = (
  family: string,
  ask: (x: In, per: string) => string,
  unit: string,
  line: (x: In) => string,
  from = 'second',
  topic?: string,
) =>
  t(
    family,
    (x) => {
      const p = span(x.v, 20, from);
      return (
        !!p && [
          ask(x, p[0]),
          x.v / p[2],
          unit,
          [
            line(x),
            p[2] === YEAR_S
              ? 'A year has about 31.5 million seconds.'
              : `A year has ${p[2].toLocaleString('en-US')} ${p[0]}s.`,
          ],
        ]
      );
    },
    topic,
  );

/** Time to cover a distance at a stated speed, in a fitting unit. */
function takes(km: number, kmh: number): [number, string, string] {
  const h = km / kmh;
  if (h < 3)
    return [h * 60, 'minutes', `At ${fig(kmh)} km/h you cover ${fig(kmh / 60)} km a minute.`];
  if (h < 240) return [h, 'hours', `Divide by ${fig(kmh)} km an hour.`];
  if (h < 24 * 1000)
    return [h / 24, 'days', `At ${fig(kmh)} km/h you cover ${fig(kmh * 24)} km a day.`];
  return [h / 8760, 'years', `At ${fig(kmh)} km/h you cover ${fig(kmh * 8760)} km a year.`];
}

const people = (x: In) => `${x.n} had about ${fig(x.pop)} people in ${x.y}.`;
const landOf = (x: In) => `${x.n} has about ${fig(x.land)} square km of land.`;

/** A share of the population. */
const share = (
  family: string,
  ask: (x: In) => string,
  unit: string,
  what: string,
  per = 1,
  then = '',
  topic?: string,
) =>
  t(
    family,
    (x) =>
      x.pop > 0 && [
        ask(x),
        ((x.pop * x.v) / 100) * per,
        unit,
        [people(x), `About ${x.s}% of them ${what}.`, ...(then ? [then] : [])],
      ],
    topic,
  );

/** A rate per thousand people, as a yearly total. */
const perThousand = (x: In, what: string) => {
  const total = r3((x.pop * x.v) / 1000);
  return {
    total,
    steps: [people(x), `At ${x.s} ${what} per 1,000 people, that is about ${fig(total)} in all.`],
  };
};

const POOL = 'A pool 50 × 25 × 2 m holds 2,500 cubic meters.';
const PITCH = 'About 140 pitches of 105 × 68 m fit in a square km.';

const COUNTRY: Record<string, Template[]> = {
  population: [
    t(
      'pop-teams',
      (x) => [
        `How many 11-player soccer teams could the people of ${x.n} make up?`,
        x.v / 11,
        'teams',
        [`${x.n} had about ${x.s} people in ${x.y}.`, 'Divide by 11.'],
      ],
      'Sport',
    ),
    t(
      'pop-sleep',
      (x) => [
        `If everyone in ${x.n} sleeps 8 hours a night, how many hours of sleep is that in one night?`,
        x.v * 8,
        'hours',
        [`${x.n} had about ${x.s} people in ${x.y}.`, 'Multiply by 8.'],
      ],
      'Body',
    ),
    t('pop-towns', (x) => [
      `How many towns of 10,000 people could the population of ${x.n} fill?`,
      x.v / 10000,
      'towns',
      [`${x.n} had about ${x.s} people in ${x.y}.`, 'Divide by 10,000.'],
    ]),
    t(
      'pop-water',
      (x) => [
        `At 2 liters each, how many liters of water would the people of ${x.n} drink in a day?`,
        x.v * 2,
        'liters',
        [`${x.n} had about ${x.s} people in ${x.y}.`, 'Multiply by 2.'],
      ],
      'Body',
    ),
    t(
      'pop-hello',
      (x) => [
        `Meeting 100 new people a day, how many years would it take to meet everyone in ${x.n}?`,
        x.v / 36500,
        'years',
        [
          `${x.n} had about ${x.s} people in ${x.y}.`,
          'At 100 a day you meet 36,500 people a year.',
        ],
      ],
      'Time',
    ),
  ],
  'birth-rate': [
    t('births-week', (x) => {
      const { total, steps } = perThousand(x, 'births');
      return [
        `About how many babies were born in ${x.n} in an average week of ${x.y}?`,
        total / 52,
        'babies',
        [...steps, 'Divide by 52 weeks.'],
      ];
    }),
    t('births-gap', (x) => {
      const { total, steps } = perThousand(x, 'births');
      const gap = YEAR_S / total;
      return gap >= 10
        ? [
            `In ${x.y}, about how many seconds passed between one birth and the next in ${x.n}?`,
            gap,
            'seconds',
            [...steps, 'A year has about 31.5 million seconds.'],
          ]
        : [
            `In ${x.y}, about how many babies were born in ${x.n} every 10 minutes?`,
            total / 52560,
            'babies',
            [...steps, 'A year has 52,560 ten-minute spells.'],
          ];
    }),
    t(
      'births-diapers',
      (x) => {
        const { total, steps } = perThousand(x, 'births');
        return [
          `At 6 diapers each, how many diapers a day would the babies born in ${x.n} in ${x.y} need?`,
          total * 6,
          'diapers',
          [...steps, 'Multiply by 6.'],
        ];
      },
      'Everyday',
    ),
  ],
  'life-expectancy': [
    t(
      'life-days',
      (x) => [
        `Going by life expectancy at birth in ${x.n}, about how many days long is a life there?`,
        x.v * 365,
        'days',
        [`Life expectancy in ${x.n} was about ${x.s} years in ${x.y}.`, 'Multiply by 365.'],
      ],
      'Time',
    ),
    t(
      'life-weekends',
      (x) => [
        `Going by life expectancy in ${x.n}, about how many weekends does a lifetime there hold?`,
        x.v * 52,
        'weekends',
        [
          `Life expectancy in ${x.n} was about ${x.s} years in ${x.y}.`,
          'A year has about 52 weekends.',
        ],
      ],
      'Time',
    ),
    t('life-sleep', (x) => [
      `If you lived as long as life expectancy in ${x.n} and slept 8 hours a day, how many years would you spend asleep?`,
      x.v / 3,
      'years',
      [
        `Life expectancy in ${x.n} was about ${x.s} years in ${x.y}.`,
        '8 hours is a third of each day.',
      ],
    ]),
    t('life-breaths', (x) => [
      `At 15 breaths a minute, how many breaths would you take over a life as long as life expectancy in ${x.n}?`,
      x.v * 525600 * 15,
      'breaths',
      [
        `Life expectancy in ${x.n} was about ${x.s} years in ${x.y}.`,
        'A year has 525,600 minutes.',
        'Multiply by 15 breaths a minute.',
      ],
    ]),
    t(
      'life-hours',
      (x) => [
        `Going by life expectancy in ${x.n}, about how many hours long is a life there?`,
        x.v * 8760,
        'hours',
        [`Life expectancy in ${x.n} was about ${x.s} years in ${x.y}.`, 'A year has 8,760 hours.'],
      ],
      'Time',
    ),
  ],
  seniors: [
    share(
      'seniors',
      (x) => `About how many people aged 65 or older lived in ${x.n} in ${x.y}?`,
      'people',
      'were 65 or older',
    ),
    share(
      'seniors-chess',
      (x) =>
        `If everyone aged 65 or older in ${x.n} paired up for chess, how many games could be played at once?`,
      'games',
      'were 65 or older',
      0.5,
      'Divide by 2.',
    ),
  ],
  children: [
    share(
      'children',
      (x) => `About how many children under 15 lived in ${x.n} in ${x.y}?`,
      'children',
      'were under 15',
    ),
    share(
      'children-schools',
      (x) => `How many schools of 500 pupils would it take to hold every child under 15 in ${x.n}?`,
      'schools',
      'were under 15',
      1 / 500,
      'Divide by 500.',
    ),
  ],
  rural: [
    t('rural', (x) => [
      `About how many people lived in rural areas of ${x.n} in ${x.y}?`,
      x.v,
      'people',
      [
        `About ${x.s} people in ${x.n} lived in rural areas.`,
        ...(x.pop ? [`That is out of about ${fig(x.pop)} people in all.`] : []),
      ],
    ]),
    t('rural-villages', (x) => [
      `How many villages of 1,000 people could the rural population of ${x.n} fill?`,
      x.v / 1000,
      'villages',
      [`About ${x.s} people in ${x.n} lived in rural areas in ${x.y}.`, 'Divide by 1,000.'],
    ]),
  ],
  workforce: [
    t(
      'work-hours',
      (x) => [
        `If everyone in ${poss(x.n)} labor force worked 40 hours in a week, how many hours of work would that be in total?`,
        x.v * 40,
        'hours',
        [`${x.n} had a labor force of about ${x.s} people in ${x.y}.`, 'Multiply by 40.'],
      ],
      'Time',
    ),
    t('work-firms', (x) => [
      `How many companies of 1,000 workers each could ${poss(x.n)} labor force staff?`,
      x.v / 1000,
      'companies',
      [`${x.n} had a labor force of about ${x.s} people in ${x.y}.`, 'Divide by 1,000.'],
    ]),
  ],
  pupils: [
    t('pupils-classes', (x) => [
      `With 30 pupils to a class, how many classes would ${poss(x.n)} primary school pupils fill?`,
      x.v / 30,
      'classes',
      [`${x.n} had about ${x.s} primary school pupils in ${x.y}.`, 'Divide by 30.'],
    ]),
    t('pupils-books', (x) => [
      `If every primary school pupil in ${x.n} got 5 books, how many books would that take?`,
      x.v * 5,
      'books',
      [`${x.n} had about ${x.s} primary school pupils in ${x.y}.`, 'Multiply by 5.'],
    ]),
  ],
  land: [
    t(
      'land-density',
      (x) =>
        x.pop > 0 && [
          `On average, how many people live on each square kilometer of land in ${x.n}?`,
          x.pop / x.v,
          'people',
          [`${x.n} has about ${fig(x.pop)} people.`, `They share about ${x.s} square km of land.`],
        ],
      'People',
    ),
    t(
      'land-grid',
      (x) => [
        `If you photographed one square kilometer of ${x.n} every minute without stopping, how many days would the whole country take?`,
        x.v / 1440,
        'days',
        [`${x.n} has about ${x.s} square km of land.`, 'A day has 1,440 minutes.'],
      ],
      'Time',
    ),
    t(
      'land-side',
      (x) => [
        `If the land of ${x.n} were reshaped into a square, how many kilometers long would each side be?`,
        Math.sqrt(x.v),
        'kilometers',
        [
          `${x.n} has about ${x.s} square km of land.`,
          `The square root of that is about ${fig(Math.sqrt(x.v))}.`,
        ],
      ],
      'Measure',
    ),
    t('land-rain', (x) => [
      `If 1 millimeter of rain fell across all the land of ${x.n}, how many cubic meters of water would that be?`,
      x.v * 1000,
      'cubic meters',
      [
        `${x.n} has about ${x.s} square km of land.`,
        '1 mm of rain on 1 square km is 1,000 cubic meters.',
      ],
    ]),
  ],
  forest: [
    t(
      'forest-share',
      (x) =>
        x.land > 0 && [
          `About what percentage of the land in ${x.n} is forest?`,
          (x.v / x.land) * 100,
          'percent',
          [
            `${x.n} has about ${x.s} square km of forest.`,
            `Its land covers about ${fig(x.land)} square km in all.`,
          ],
        ],
    ),
    t('forest-trees', (x) => [
      `At 50,000 trees per square kilometer, how many trees would the forests of ${x.n} hold?`,
      x.v * 50000,
      'trees',
      [`${x.n} has about ${x.s} square km of forest.`, 'Multiply by 50,000.'],
    ]),
    t('forest-parks', (x) => [
      `How many parks of 10 square kilometers each could be made from the forests of ${x.n}?`,
      x.v / 10,
      'parks',
      [`${x.n} has about ${x.s} square km of forest.`, 'Divide by 10.'],
    ]),
  ],
  farmland: [
    t(
      'farm-share',
      (x) =>
        x.land > 0 && [
          `About what percentage of the land in ${x.n} is used for farming and grazing?`,
          (x.v / x.land) * 100,
          'percent',
          [
            `About ${x.s} square km of ${x.n} is farmland.`,
            `Its land covers about ${fig(x.land)} square km in all.`,
          ],
        ],
    ),
    t('farm-count', (x) => [
      `How many 50-hectare farms would fit on the farmland of ${x.n}?`,
      x.v * 2,
      'farms',
      [
        `${x.n} has about ${x.s} square km of farmland.`,
        'A square km is 100 hectares, or two such farms.',
      ],
    ]),
    t(
      'farm-cows',
      (x) => [
        `With one cow per hectare, how many cows could graze on all the farmland of ${x.n}?`,
        x.v * 100,
        'cows',
        [`${x.n} has about ${x.s} square km of farmland.`, 'Each square km is 100 hectares.'],
      ],
      'Nature',
    ),
  ],
  grain: [
    t(
      'grain-each',
      (x) =>
        x.pop > 0 && [
          `How many kilograms of grain did ${x.n} harvest per person in ${x.y}?`,
          (x.v * 1000) / x.pop,
          'kilograms',
          [
            `${x.n} harvested about ${x.s} tonnes of cereals in ${x.y}.`,
            'Each tonne is 1,000 kg.',
            people(x),
          ],
        ],
    ),
    t(
      'grain-trucks',
      (x) => [
        `How many 20-tonne truckloads would it take to haul all the grain ${x.n} harvested in ${x.y}?`,
        x.v / 20,
        'truckloads',
        [`${x.n} harvested about ${x.s} tonnes of cereals in ${x.y}.`, 'Divide by 20.'],
      ],
      'Travel',
    ),
    rate(
      'grain-rate',
      (x, p) =>
        `Spread over the year, how many tonnes of grain did ${x.n} harvest per ${p} in ${x.y}?`,
      'tonnes',
      (x) => `${x.n} harvested about ${x.s} tonnes of cereals in ${x.y}.`,
      'hour',
    ),
  ],
  fish: [
    t(
      'fish-each',
      (x) =>
        x.pop > 0 && [
          `How many kilograms of fish and seafood did ${x.n} catch or farm per person in ${x.y}?`,
          (x.v * 1000) / x.pop,
          'kilograms',
          [
            `${x.n} caught or farmed about ${x.s} tonnes in ${x.y}.`,
            'Each tonne is 1,000 kg.',
            people(x),
          ],
        ],
    ),
    t('fish-count', (x) => [
      `If each fish weighed 2 kilograms, how many fish would match what ${x.n} caught or farmed in ${x.y}?`,
      x.v * 500,
      'fish',
      [
        `${x.n} caught or farmed about ${x.s} tonnes of fish and seafood.`,
        'A tonne makes 500 such fish.',
      ],
    ]),
    rate(
      'fish-rate',
      (x, p) =>
        `On average, how many tonnes of fish and seafood did ${x.n} catch or farm per ${p} in ${x.y}?`,
      'tonnes',
      (x) => `${x.n} caught or farmed about ${x.s} tonnes in ${x.y}.`,
      'hour',
    ),
  ],
  'threatened-mammals': [
    t('mammals', (x) => [
      `About how many mammal species found in ${x.n} are listed as threatened?`,
      x.v,
      'species',
      [
        `The ${x.y} count for ${x.n} was ${x.s} threatened mammal species.`,
        'The count leaves out whales and porpoises.',
      ],
    ]),
  ],
  'threatened-birds': [
    t('birds', (x) => [
      `About how many bird species found in ${x.n} are listed as threatened?`,
      x.v,
      'species',
      [`The ${x.y} count for ${x.n} was ${x.s} threatened bird species.`],
    ]),
  ],
  'protected-land': [
    t(
      'protected',
      (x) =>
        x.land > 0 && [
          `About how many square kilometers of land in ${x.n} are protected as parks or reserves?`,
          (x.land * x.v) / 100,
          'square kilometers',
          [landOf(x), `About ${x.s}% of it was protected in ${x.y}.`],
        ],
    ),
    t('protected-share', (x) => [
      `About what percentage of the land in ${x.n} is protected as parks or reserves?`,
      x.v,
      'percent',
      [`In ${x.y}, about ${x.s}% of the land in ${x.n} was protected.`],
    ]),
  ],
  rainfall: [
    t('rain-roof', (x) => [
      `In an average year, how many liters of rain and snowmelt fall on a 100-square-meter roof in ${x.n}?`,
      x.v * 100,
      'liters',
      [
        `${x.n} averages about ${x.s} mm of precipitation a year.`,
        '1 mm on 1 square meter is 1 liter, so multiply by 100.',
      ],
    ]),
    t(
      'rain-total',
      (x) =>
        x.land > 0 && [
          `In an average year, how many cubic kilometers of rain and snowmelt fall on the land of ${x.n}?`,
          (x.v * x.land) / 1e6,
          'cubic kilometers',
          [
            `${x.n} averages about ${x.s} mm of precipitation a year.`,
            landOf(x),
            `That is ${fig((x.v * x.land) / 1000)} million cubic meters, and a cubic km holds 1,000 million.`,
          ],
        ],
    ),
    t('rain-mm', (x) => [
      `About how many millimeters of rain and snowmelt fall on ${x.n} in an average year?`,
      x.v,
      'millimeters',
      [`The long-term average across ${x.n} is about ${x.s} mm a year.`],
    ]),
  ],
  'water-use': [
    t(
      'water-each',
      (x) =>
        x.pop > 0 && [
          `Counting farms and industry, how many liters of fresh water does ${x.n} draw per person per day?`,
          (x.v * 1000) / x.pop / 365,
          'liters',
          [
            `${x.n} drew about ${x.s} cubic meters of fresh water in ${x.y}.`,
            `That is ${fig((x.v * 1000) / x.pop)} liters a year for each of ${fig(x.pop)} people.`,
            'Divide by 365.',
          ],
        ],
    ),
    t(
      'water-pools',
      (x) => [
        `How many 2,500-cubic-meter pools would hold the fresh water ${x.n} draws in an average day?`,
        x.v / 365 / 2500,
        'pools',
        [
          `${x.n} drew about ${x.s} cubic meters of fresh water in ${x.y}.`,
          `That is about ${fig(x.v / 365)} cubic meters a day.`,
          POOL,
        ],
      ],
      'Measure',
    ),
  ],
  electricity: [
    t('power-kettle', (x) => [
      `How many hours could a 2-kilowatt kettle run on the electricity ${x.n} uses per person in a year?`,
      x.v / 2,
      'hours',
      [`${x.n} used about ${x.s} kilowatt-hours per person in ${x.y}.`, 'Divide by 2 kilowatts.'],
    ]),
    t('power-charge', (x) => [
      `If charging a phone takes 0.01 kilowatt-hours, how many charges match the electricity ${x.n} uses per person in a day?`,
      x.v / 365 / 0.01,
      'charges',
      [
        `${x.n} used about ${x.s} kilowatt-hours per person in ${x.y}.`,
        `That is about ${fig(x.v / 365)} a day, at 100 charges per kilowatt-hour.`,
      ],
    ]),
    t(
      'power-car',
      (x) => [
        `If an electric car goes 5 km per kilowatt-hour, how many kilometers could it go on the electricity ${x.n} uses per person in a year?`,
        x.v * 5,
        'kilometers',
        [`${x.n} used about ${x.s} kilowatt-hours per person in ${x.y}.`, 'Multiply by 5.'],
      ],
      'Travel',
    ),
  ],
  renewables: [
    t('renewables', (x) => [
      `About what percentage of the electricity generated in ${x.n} in ${x.y} came from renewable sources?`,
      x.v,
      'percent',
      [`Renewables supplied about ${x.s}% of ${poss(x.n)} electricity in ${x.y}.`],
    ]),
  ],
  co2: [
    rate(
      'co2-rate',
      (x, p) => `On average, how many tonnes of carbon dioxide did ${x.n} emit per ${p} in ${x.y}?`,
      'tonnes',
      (x) => `${x.n} emitted about ${x.s} tonnes of carbon dioxide in ${x.y}.`,
    ),
    t(
      'co2-each',
      (x) =>
        x.pop > 0 && [
          `About how many kilograms of carbon dioxide did ${x.n} emit per person per day in ${x.y}?`,
          (x.v * 1000) / x.pop / 365,
          'kilograms',
          [
            `${x.n} emitted about ${x.s} tonnes of carbon dioxide in ${x.y}.`,
            `That is ${fig((x.v * 1000) / x.pop)} kg a year for each of ${fig(x.pop)} people.`,
            'Divide by 365.',
          ],
        ],
    ),
    t(
      'co2-trees',
      (x) => [
        `If one tree absorbs 20 kg of carbon dioxide a year, how many trees would offset a year of emissions from ${x.n}?`,
        x.v * 50,
        'trees',
        [
          `${x.n} emitted about ${x.s} tonnes of carbon dioxide in ${x.y}.`,
          'Each tonne takes 50 such trees.',
        ],
      ],
      'Nature',
    ),
  ],
  'air-passengers': [
    rate(
      'air-rate',
      (x, p) =>
        `On average, how many passengers did airlines registered in ${x.n} carry per ${p} in ${x.y}?`,
      'passengers',
      (x) => `Airlines registered in ${x.n} carried about ${x.s} passengers in ${x.y}.`,
    ),
    t(
      'air-each',
      (x) =>
        x.pop > 0 && [
          `For every 100 people living in ${x.n}, how many passengers did its airlines carry in ${x.y}?`,
          (x.v / x.pop) * 100,
          'passengers',
          [`Airlines registered in ${x.n} carried about ${x.s} passengers.`, people(x)],
        ],
    ),
  ],
  flights: [
    rate(
      'flights-rate',
      (x, p) =>
        `On average, how many takeoffs did airlines registered in ${x.n} make per ${p} in ${x.y}?`,
      'takeoffs',
      (x) => `Airlines registered in ${x.n} made about ${x.s} takeoffs in ${x.y}.`,
    ),
    t('flights-year', (x) => [
      `About how many flights did airlines registered in ${x.n} operate in ${x.y}?`,
      x.v,
      'flights',
      [`Airlines registered in ${x.n} made about ${x.s} takeoffs in ${x.y}.`],
    ]),
  ],
  tourists: [
    rate(
      'tourists-rate',
      (x, p) =>
        `On average, how many international visitor arrivals did ${x.n} record per ${p} in ${x.y}?`,
      'arrivals',
      (x) => `${x.n} recorded about ${x.s} international arrivals in ${x.y}.`,
      'hour',
    ),
    t(
      'tourists-each',
      (x) =>
        x.pop > 0 && [
          `For every 100 residents, how many international visitor arrivals did ${x.n} record in ${x.y}?`,
          (x.v / x.pop) * 100,
          'arrivals',
          [`${x.n} recorded about ${x.s} international arrivals in ${x.y}.`, people(x)],
        ],
    ),
  ],
  railways: [
    t('rail-ride', (x) => {
      const [a, u, s] = takes(x.v, 100);
      return [
        `Riding nonstop at 100 km/h, how many ${u} would it take to cover every railway line in ${x.n}?`,
        a,
        u,
        [`${x.n} had about ${x.s} km of railway lines in ${x.y}.`, s],
      ];
    }),
    t(
      'rail-marathons',
      (x) => [
        `How many marathons would you have to run to cover the length of ${poss(x.n)} railway lines?`,
        x.v / MARATHON,
        'marathons',
        [`${x.n} had about ${x.s} km of railway lines in ${x.y}.`, 'A marathon is 42.195 km.'],
      ],
      'Sport',
    ),
    t(
      'rail-sleepers',
      (x) => [
        `With 1,500 ties per kilometer, how many railroad ties would one track along all of ${poss(x.n)} rail lines need?`,
        x.v * 1500,
        'ties',
        [`${x.n} had about ${x.s} km of railway lines in ${x.y}.`, 'Multiply by 1,500.'],
      ],
      'Measure',
    ),
  ],
  containers: [
    rate(
      'box-rate',
      (x, p) =>
        `On average, how many 20-foot containers' worth of cargo passed through the ports of ${x.n} per ${p} in ${x.y}?`,
      'containers',
      (x) => `Ports in ${x.n} handled about ${x.s} twenty-foot units in ${x.y}.`,
    ),
    t(
      'box-line',
      (x) => [
        `Measured in 20-foot units placed end to end, how many kilometers would the container traffic of ${poss(x.n)} ports in ${x.y} stretch?`,
        x.v * 0.006096,
        'kilometers',
        [
          `Ports in ${x.n} handled about ${x.s} twenty-foot units in ${x.y}.`,
          'Each is about 6.1 m long, or 164 to a kilometer.',
        ],
      ],
      'Measure',
    ),
  ],
  internet: [
    share(
      'online',
      (x) => `About how many people in ${x.n} used the internet in ${x.y}?`,
      'people',
      'used the internet',
    ),
    share(
      'online-hours',
      (x) =>
        `If every internet user in ${x.n} spent 3 hours a day online, how many hours online would that add up to each day?`,
      'hours',
      'used the internet',
      3,
      'Multiply by 3.',
      'Time',
    ),
  ],
  mobile: [
    t(
      'mobile-each',
      (x) =>
        x.pop > 0 && [
          `How many mobile phone subscriptions did ${x.n} have for every 100 people in ${x.y}?`,
          (x.v / x.pop) * 100,
          'subscriptions',
          [`${x.n} had about ${x.s} mobile subscriptions in ${x.y}.`, people(x)],
        ],
    ),
    t('mobile-texts', (x) => [
      `If each mobile subscription in ${x.n} sent 10 texts a day, how many texts would be sent in a day?`,
      x.v * 10,
      'texts',
      [`${x.n} had about ${x.s} mobile subscriptions in ${x.y}.`, 'Multiply by 10.'],
    ]),
  ],
  'hospital-beds': [
    t('beds', (x) => {
      const { total, steps } = perThousand(x, 'hospital beds');
      return [`About how many hospital beds did ${x.n} have in ${x.y}?`, total, 'beds', steps];
    }),
    t('beds-wards', (x) => {
      const { total, steps } = perThousand(x, 'hospital beds');
      return [
        `With 20 beds to a ward, how many wards would ${poss(x.n)} hospital beds fill?`,
        total / 20,
        'wards',
        [...steps, 'Divide by 20.'],
      ];
    }),
  ],
  doctors: [
    t('doctors', (x) => {
      const { total, steps } = perThousand(x, 'doctors');
      return [`About how many doctors did ${x.n} have in ${x.y}?`, total, 'doctors', steps];
    }),
    t('doctors-each', (x) => [
      `About how many people were there for each doctor in ${x.n} in ${x.y}?`,
      1000 / x.v,
      'people',
      [`${x.n} had about ${x.s} doctors per 1,000 people.`, `Divide 1,000 by ${x.s}.`],
    ]),
  ],
  'health-spending': [
    t('health-day', (x) => [
      `About how many US dollars a day did ${x.n} spend on health care per person in ${x.y}?`,
      x.v / 365,
      'dollars',
      [`Health spending in ${x.n} was about $${x.s} per person in ${x.y}.`, 'Divide by 365.'],
    ]),
    t('health-month', (x) => [
      `About how many US dollars a month did ${x.n} spend on health care per person in ${x.y}?`,
      x.v / 12,
      'dollars',
      [`Health spending in ${x.n} was about $${x.s} per person in ${x.y}.`, 'Divide by 12.'],
    ]),
    t(
      'health-total',
      (x) =>
        x.pop > 0 && [
          `About how many US dollars did ${x.n} spend on health care in total in ${x.y}?`,
          x.v * x.pop,
          'dollars',
          [`Health spending was about $${x.s} per person in ${x.y}.`, people(x)],
        ],
    ),
  ],
  gdp: [
    rate(
      'gdp-rate',
      (x, p) =>
        `Judging by GDP, how many US dollars of output did ${poss(x.n)} economy produce per ${p} in ${x.y}?`,
      'dollars',
      (x) => `${poss(x.n)} GDP was about $${x.s} in ${x.y}.`,
    ),
    t(
      'gdp-each',
      (x) =>
        x.pop > 0 && [
          `Shared equally, how many US dollars a day would each resident get from ${poss(x.n)} GDP in ${x.y}?`,
          x.v / x.pop / 365,
          'dollars',
          [
            `${poss(x.n)} GDP was about $${x.s} in ${x.y}.`,
            `That is about $${fig(x.v / x.pop)} for each of ${fig(x.pop)} people.`,
            'Divide by 365.',
          ],
        ],
    ),
    t('gdp-spend', (x) => [
      `Spending $1 million a day, how many years would it take to spend ${poss(x.n)} GDP for ${x.y}?`,
      x.v / 365e6,
      'years',
      [
        `${poss(x.n)} GDP was about $${x.s} in ${x.y}.`,
        'At $1 million a day you spend $365 million a year.',
      ],
    ]),
  ],
  exports: [
    rate(
      'exports-rate',
      (x, p) =>
        `On average, how many US dollars' worth of goods and services did ${x.n} export per ${p} in ${x.y}?`,
      'dollars',
      (x) => `${poss(x.n)} exports were worth about $${x.s} in ${x.y}.`,
    ),
    t(
      'exports-each',
      (x) =>
        x.pop > 0 && [
          `About how many US dollars' worth of goods and services did ${x.n} export per resident in ${x.y}?`,
          x.v / x.pop,
          'dollars',
          [`${poss(x.n)} exports were worth about $${x.s} in ${x.y}.`, people(x)],
        ],
    ),
  ],
  papers: [
    rate(
      'papers-rate',
      (x, p) =>
        `On average, how many science and engineering papers came from ${x.n} per ${p} in ${x.y}?`,
      'papers',
      (x) => `Researchers in ${x.n} were credited with about ${x.s} papers in ${x.y}.`,
      'day',
    ),
    t(
      'papers-read',
      (x) => [
        `Reading 10 papers a day, how many years would it take to read every science paper from ${x.n} published in ${x.y}?`,
        x.v / 3650,
        'years',
        [
          `Researchers in ${x.n} were credited with about ${x.s} papers in ${x.y}.`,
          'At 10 a day you read 3,650 a year.',
        ],
      ],
      'Time',
    ),
  ],
};

// ---------- Measured things ----------

type Line = (x: In) => string;
/** " in Peru" when the country is known and adds something. */
const at = (x: In) => {
  const c: string = x.m.country ?? '';
  const bare = c.replace(/^the /, '');
  return c && !x.n.includes(bare.slice(0, 5)) && !x.n.includes(' in ') ? ` in ${c}` : '';
};

/** Asks for the figure itself. */
const plain = (family: string, ask: Line, unit: string, line: Line, topic?: string) =>
  t(family, (x) => [ask(x), x.v, unit, [line(x)]], topic);
/** Asks for the figure times `k`. */
const times = (
  family: string,
  k: number,
  ask: Line,
  unit: string,
  line: Line,
  then: string,
  topic?: string,
) => t(family, (x) => [ask(x), x.v * k, unit, [line(x), then]], topic);
/** Asks how long a distance takes at a stated speed. */
const trip = (
  family: string,
  kmh: number,
  ask: (x: In, unit: string) => string,
  line: Line,
  km = 1,
  topic?: string,
) =>
  t(
    family,
    (x) => {
      const [a, u, s] = takes(x.v * km, kmh);
      return [ask(x, u), a, u, [line(x), s]];
    },
    topic,
  );

const long: Line = (x) => `${x.n} is about ${x.s} km long.`;
const flow: Line = (x) => `${x.n} carries about ${x.s} cubic meters of water a second on average.`;
const peak: Line = (x) => `${x.n} rises about ${x.s} m above sea level.`;
const tall: Line = (x) => `${x.n} is about ${x.s} m tall.`;
const area: Line = (x) => `${x.n} covers about ${x.s} square km.`;
const deep: Line = (x) => `${x.n} is about ${x.s} m deep at most.`;
const volume: Line = (x) => `${x.n} holds about ${x.s} cubic km of water.`;
const bridge: Line = (x) => `${x.n} is about ${x.s} m long.`;
const seats: Line = (x) => `${x.n} holds about ${x.s} spectators.`;
const lap: Line = (x) => `One lap of ${x.n} is about ${x.s} km.`;
const film: Line = (x) => `${x.n} runs about ${x.s} minutes.`;
const episodes: Line = (x) => `${x.n} has ${x.v < 1000 ? '' : 'about '}${x.s} episodes.`;
const city: Line = (x) => `${x.n} had about ${x.s} people in ${x.y}.`;
const fall: Line = (x) => `${x.n} is about ${x.s} m tall in all.`;
const laps = 'A lap of a running track is 400 m, or 2.5 laps per km.';
const side = (family: string, what: string, line: Line = area) =>
  t(
    family,
    (x) => {
      const a = Math.sqrt(x.v);
      return [
        `If ${what.replace('$', x.n)} were a square, how many kilometers long would each side be?`,
        a,
        'kilometers',
        [line(x), `The square root of that area is about ${fig(a)}.`],
      ];
    },
    'Measure',
  );
const pitches = (family: string, what: string) =>
  times(
    family,
    140,
    (x) => `How many 105 × 68 m soccer pitches would it take to cover ${what.replace('$', x.n)}?`,
    'pitches',
    area,
    PITCH,
    'Sport',
  );
const floors = (family: string, line: Line = tall) =>
  times(
    family,
    1 / 4,
    (x) => `If each floor is 4 meters tall, how many floors would reach the top of ${x.n}?`,
    'floors',
    line,
    'Divide by 4.',
  );
const lift = (family: string, line: Line = tall) =>
  times(
    family,
    1 / 5,
    (x) =>
      `Rising 5 meters a second, how many seconds would an elevator need to climb the full height of ${x.n}?`,
    'seconds',
    line,
    'Divide by 5.',
    'Time',
  );
const marathons = (family: string, what: string, line: Line = long) =>
  times(
    family,
    1 / MARATHON,
    (x) => `How many marathons would add up to the length of ${what.replace('$', x.n)}?`,
    'marathons',
    line,
    'A marathon is 42.195 km.',
    'Sport',
  );
const trackLaps = (family: string, what: string, line: Line = long, km = 1) =>
  times(
    family,
    2.5 * km,
    (x) =>
      `How many 400-meter laps of a running track would add up to the length of ${what.replace('$', x.n)}?`,
    'laps',
    line,
    laps,
    'Sport',
  );
const orbit: Line = (x) => `${x.n} circles ${x.m.orbits} once every ${x.s} days.`;
const starName = (x: In) => (/Star$/.test(x.n) ? x.n : `the star ${x.n}`);
const star: Line = (x) => `${x.n} is about ${x.s} light-years away.`;
const carry: Line = (x) => `Pregnancy in ${an(x.n)} lasts about ${x.s} days.`;
const hatch: Line = (x) => `The eggs of ${an(x.n)} take about ${x.s} days to hatch.`;
const lives: Line = (x) => `The longest recorded life for ${an(x.n)} is about ${x.s} years.`;

const THINGS: Record<string, Template[]> = {
  'river-length': [
    times(
      'river-paddle',
      1 / 30,
      (x) =>
        `Paddling 30 km a day, how many days would it take to travel the full length of ${x.n}?`,
      'days',
      long,
      'Divide by 30.',
      'Travel',
    ),
    marathons('river-marathons', '$'),
    times(
      'river-drift',
      1 / 96,
      (x) =>
        `Drifting nonstop at 4 km/h, how many days would a raft take to float the length of ${x.n}?`,
      'days',
      long,
      'At 4 km/h a raft drifts 96 km a day.',
    ),
    times(
      'river-posts',
      2,
      (x) =>
        `If a marker post stood every 500 meters along ${x.n}, about how many posts would line it?`,
      'posts',
      long,
      'That is 2 posts per km.',
      'Measure',
    ),
    plain('river-km', (x) => `About how many kilometers long is ${x.n}?`, 'kilometers', long),
  ],
  'river-flow': [
    times(
      'flow-day',
      86400,
      (x) => `About how many cubic meters of water flow down ${x.n} in a day?`,
      'cubic meters',
      flow,
      'A day has 86,400 seconds.',
    ),
    times(
      'flow-pools',
      3600 / 2500,
      (x) => `How many 2,500-cubic-meter pools could ${x.n} fill in one hour?`,
      'pools',
      flow,
      'Multiply by 3,600 seconds, then divide by 2,500.',
      'Measure',
    ),
    times(
      'flow-homes',
      86400,
      (x) =>
        `If each home uses 1 cubic meter of water a day, how many homes could the flow of ${x.n} supply?`,
      'homes',
      flow,
      'A day has 86,400 seconds.',
      'Everyday',
    ),
    times(
      'flow-year',
      YEAR_S / 1e9,
      (x) => `About how many cubic kilometers of water flow down ${x.n} in a year?`,
      'cubic kilometers',
      flow,
      'A year has 31.5 million seconds, and a cubic km is a billion cubic meters.',
    ),
  ],
  'mountain-height': [
    times(
      'peak-climb',
      1 / 300,
      (x) =>
        `Gaining 300 meters of height an hour, how many hours would it take to climb from sea level to the top of ${x.n}?`,
      'hours',
      peak,
      'Divide by 300.',
      'Sport',
    ),
    times(
      'peak-cool',
      0.0065,
      (x) =>
        `If air cools 6.5 °C for every 1,000 meters of height, how many degrees cooler is the top of ${x.n} than sea level?`,
      'degrees Celsius',
      peak,
      'Multiply the height in km by 6.5.',
    ),
    times(
      'peak-steps',
      5,
      (x) =>
        `With steps 20 cm high, how many steps would climb from sea level to the top of ${x.n}?`,
      'steps',
      peak,
      'That is 5 steps per meter.',
      'Measure',
    ),
    plain(
      'peak-m',
      (x) => `About how many meters above sea level is the top of ${x.n}?`,
      'meters',
      peak,
    ),
  ],
  'building-height': [
    floors('tower-floors'),
    lift('tower-lift'),
    times(
      'tower-bricks',
      100 / 7.5,
      (x) =>
        `If each layer of bricks is 7.5 cm tall, how many layers would reach the top of ${x.n}?`,
      'layers',
      tall,
      'That is about 13.3 layers per meter.',
    ),
    times(
      'tower-people',
      1 / 1.7,
      (x) =>
        `How many people 1.7 meters tall, standing on each other's heads, would reach the top of ${x.n}?`,
      'people',
      tall,
      'Divide by 1.7.',
      'Body',
    ),
    plain('tower-m', (x) => `About how many meters tall is ${x.n}${at(x)}?`, 'meters', tall),
  ],
  'monument-height': [
    floors('monument-floors'),
    times(
      'monument-books',
      25,
      (x) => `How many books 4 cm thick, stacked flat, would reach the top of ${x.n}?`,
      'books',
      tall,
      'That is 25 books per meter.',
      'Everyday',
    ),
    plain('monument-m', (x) => `About how many meters tall is ${x.n}?`, 'meters', tall),
  ],
  'lake-area': [
    side('lake-side', '$'),
    times(
      'lake-rain',
      1000,
      (x) => `How many cubic meters of water fall on ${x.n} in 1 millimeter of rain?`,
      'cubic meters',
      area,
      '1 mm of rain on 1 square km is 1,000 cubic meters.',
    ),
    pitches('lake-pitches', '$'),
    plain(
      'lake-km2',
      (x) => `About how many square kilometers does ${x.n} cover?`,
      'square kilometers',
      area,
    ),
  ],
  'lake-depth': [
    times(
      'depth-sink',
      0.5,
      (x) =>
        `Sinking 2 meters a second, how many seconds would a stone take to reach the deepest point of ${x.n}?`,
      'seconds',
      deep,
      'Divide by 2.',
      'Time',
    ),
    times(
      'depth-floors',
      0.25,
      (x) =>
        `If each floor is 4 meters tall, how many floors would fit between the surface and the deepest point of ${x.n}?`,
      'floors',
      deep,
      'Divide by 4.',
      'Measure',
    ),
    plain(
      'depth-m',
      (x) => `About how many meters deep is ${x.n} at its deepest point?`,
      'meters',
      deep,
    ),
  ],
  'lake-volume': [
    times(
      'volume-pools',
      400000,
      (x) => `How many 2,500-cubic-meter pools could the water in ${x.n} fill?`,
      'pools',
      volume,
      'A cubic km fills 400,000 such pools.',
      'Measure',
    ),
    times(
      'volume-drain',
      1e9 / 1000 / 86400,
      (x) => `Draining 1,000 cubic meters a second, how many days would it take to empty ${x.n}?`,
      'days',
      volume,
      'A cubic km is a billion cubic meters, and 86.4 million cubic meters drain each day.',
    ),
    times(
      'volume-supply',
      10,
      (x) =>
        `If a city used 100 million cubic meters of water a year, how many years could the water in ${x.n} supply it?`,
      'years',
      volume,
      'Each cubic km is a billion cubic meters, enough for 10 years.',
      'Everyday',
    ),
  ],
  'island-area': [
    side('island-side', '$'),
    times(
      'island-map',
      1 / 24,
      (x) =>
        `Mapping one square kilometer an hour without stopping, how many days would it take to map all of ${x.n}?`,
      'days',
      area,
      'That is 24 square km a day.',
      'Time',
    ),
    times(
      'island-farms',
      10,
      (x) => `How many 10-hectare farms would fit on ${x.n}?`,
      'farms',
      area,
      'A square km is 100 hectares, or 10 such farms.',
      'Measure',
    ),
    plain(
      'island-km2',
      (x) => `About how many square kilometers does ${x.n} cover?`,
      'square kilometers',
      area,
    ),
  ],
  'sea-area': [
    side('sea-side', '$'),
    times(
      'sea-survey',
      1 / 500,
      (x) =>
        `Surveying 500 square kilometers a day, how many days would a ship need to cover all of ${x.n}?`,
      'days',
      area,
      'Divide by 500.',
      'Travel',
    ),
    plain(
      'sea-km2',
      (x) => `About how many square kilometers does ${x.n} cover?`,
      'square kilometers',
      area,
    ),
  ],
  'desert-area': [
    side('desert-side', '$'),
    plain(
      'desert-km2',
      (x) => `About how many square kilometers does ${x.n} cover?`,
      'square kilometers',
      area,
    ),
  ],
  'bridge-length': [
    times(
      'bridge-walk',
      12 / 1000,
      (x) => `Walking at 5 km/h, how many minutes would it take to cross ${x.n}?`,
      'minutes',
      bridge,
      'At 5 km/h you walk about 83 m a minute.',
    ),
    times(
      'bridge-cars',
      0.2,
      (x) => `How many 5-meter cars parked bumper to bumper would span ${x.n}?`,
      'cars',
      bridge,
      'Divide by 5.',
      'Measure',
    ),
    times(
      'bridge-pools',
      0.02,
      (x) => `How many lengths of a 50-meter pool add up to the length of ${x.n}?`,
      'lengths',
      bridge,
      'Divide by 50.',
      'Sport',
    ),
    plain('bridge-m', (x) => `About how many meters long is ${x.n}${at(x)}?`, 'meters', bridge),
  ],
  'tunnel-length': [
    times(
      'tunnel-ride',
      1,
      (x) => `Traveling at 60 km/h, how many minutes does it take to pass through ${x.n}?`,
      'minutes',
      long,
      'At 60 km/h each km takes 1 minute.',
    ),
    trackLaps('tunnel-laps', '$'),
    times(
      'tunnel-lights',
      50,
      (x) => `With a light every 20 meters, about how many lights would line ${x.n}?`,
      'lights',
      long,
      'That is 50 lights per km.',
      'Measure',
    ),
  ],
  'canal-length': [
    trip(
      'canal-boat',
      8,
      (x, u) =>
        `Cruising nonstop at 8 km/h, how many ${u} would a boat take to travel the length of ${x.n}?`,
      long,
    ),
    marathons('canal-marathons', '$'),
    plain('canal-km', (x) => `About how many kilometers long is ${x.n}?`, 'kilometers', long),
  ],
  'trail-length': [
    times(
      'trail-hike',
      1 / 25,
      (x) => `Hiking 25 km a day, how many days would it take to walk all of ${x.n}?`,
      'days',
      long,
      'Divide by 25.',
    ),
    times(
      'trail-steps',
      1250,
      (x) => `With steps 80 cm long, how many steps would it take to walk all of ${x.n}?`,
      'steps',
      long,
      'That is 1,250 steps per km.',
      'Body',
    ),
    marathons('trail-marathons', '$'),
  ],
  'rail-length': [
    trip(
      'railway-ride',
      80,
      (x, u) =>
        `Riding nonstop at 80 km/h, how many ${u} would it take to travel the length of ${x.n}?`,
      long,
    ),
    times(
      'railway-cars',
      40,
      (x) => `How many 25-meter train cars would it take to fill the whole length of ${x.n}?`,
      'train cars',
      long,
      'That is 40 cars per km.',
      'Measure',
    ),
    plain(
      'railway-km',
      (x) => `About how many kilometers long is ${x.n}${at(x)}?`,
      'kilometers',
      long,
    ),
  ],
  'road-length': [
    trip(
      'road-drive',
      90,
      (x, u) =>
        `Driving nonstop at 90 km/h, how many ${u} would it take to cover the length of ${x.n}?`,
      long,
    ),
    times(
      'road-fuel',
      0.08,
      (x) =>
        `Using 8 liters per 100 km, how many liters of fuel would a drive along all of ${x.n} take?`,
      'liters',
      long,
      'That is 0.08 liters per km.',
      'Everyday',
    ),
    times(
      'road-bike',
      0.01,
      (x) => `Cycling 100 km a day, how many days would it take to ride the length of ${x.n}?`,
      'days',
      long,
      'Divide by 100.',
      'Sport',
    ),
  ],
  'stadium-capacity': [
    times(
      'seats-gates',
      1 / 600,
      (x) => `If 600 people enter each minute, how many minutes would it take to fill ${x.n}?`,
      'minutes',
      seats,
      'Divide by 600.',
      'Time',
    ),
    times(
      'seats-tickets',
      50,
      (x) => `At $50 a ticket, how many dollars would a sellout at ${x.n} bring in?`,
      'dollars',
      seats,
      'Multiply by 50.',
      'Money',
    ),
    times(
      'seats-rows',
      0.04,
      (x) => `With 25 seats in a row, how many rows would ${x.n} need for its full crowd?`,
      'rows',
      seats,
      'Divide by 25.',
    ),
    times(
      'seats-season',
      20,
      (x) => `If ${x.n} sold out 20 games in a season, what would total attendance be?`,
      'spectators',
      seats,
      'Multiply by 20.',
    ),
    plain(
      'seats',
      (x) => `About how many spectators can ${x.n}${at(x)} hold?`,
      'spectators',
      seats,
    ),
  ],
  'track-length': [
    times(
      'lap-race',
      50,
      (x) => `How many kilometers long would a 50-lap race at ${x.n} be?`,
      'kilometers',
      lap,
      'Multiply by 50.',
    ),
    times(
      'lap-time',
      18,
      (x) => `Averaging 200 km/h, how many seconds would one lap of ${x.n} take?`,
      'seconds',
      lap,
      'At 200 km/h each km takes 18 seconds.',
    ),
    trackLaps('lap-run', 'one lap of $', lap),
  ],
  'film-runtime': [
    times(
      'film-frames',
      1440,
      (x) => `At 24 frames a second, how many frames are in the film ${x.n}?`,
      'frames',
      film,
      'That is 1,440 frames a minute.',
      'Measure',
    ),
    times(
      'film-beats',
      70,
      (x) =>
        `At 70 beats a minute, how many times does your heart beat while you watch the film ${x.n}?`,
      'beats',
      film,
      'Multiply by 70.',
      'Body',
    ),
    times(
      'film-loop',
      1 / 6,
      (x) => `How many hours would it take to watch the film ${x.n} ten times in a row?`,
      'hours',
      film,
      'Multiply by 10, then divide by 60.',
    ),
    times(
      'film-reel',
      27,
      (x) =>
        `If film runs through a projector at 27 meters a minute, how many meters of film does ${x.n} need?`,
      'meters',
      film,
      'Multiply by 27.',
      'Measure',
    ),
    plain('film-min', (x) => `About how many minutes long is the film ${x.n}?`, 'minutes', film),
  ],
  'series-episodes': [
    times(
      'series-binge',
      0.5,
      (x) =>
        `Watching two episodes a day, how many days would it take to see every episode of the TV series ${x.n}?`,
      'days',
      episodes,
      'Divide by 2.',
    ),
    times(
      'series-hours',
      0.5,
      (x) =>
        `If every episode ran 30 minutes, how many hours would it take to watch every episode of the TV series ${x.n}?`,
      'hours',
      episodes,
      'That is half an hour per episode.',
    ),
    plain(
      'series-count',
      (x) => `How many episodes does the TV series ${x.n} have?`,
      'episodes',
      episodes,
    ),
  ],
  'city-population': [
    times(
      'city-bread',
      0.5,
      (x) =>
        `If everyone in ${x.n} ate half a loaf of bread a day, how many loaves would the city need each day?`,
      'loaves',
      city,
      'Divide by 2.',
      'Everyday',
    ),
    times(
      'city-count',
      1 / 3600,
      (x) =>
        `Counting one person a second without stopping, how many hours would it take to count everyone in ${x.n}?`,
      'hours',
      city,
      'An hour has 3,600 seconds.',
      'Time',
    ),
    times(
      'city-teams',
      1 / 11,
      (x) => `How many 11-player soccer teams could the people of ${x.n} make up?`,
      'teams',
      city,
      'Divide by 11.',
      'Sport',
    ),
    times(
      'city-water',
      150 / 1000,
      (x) => `At 150 liters per person, how many cubic meters of water would ${x.n} use in a day?`,
      'cubic meters',
      city,
      'That is 0.15 cubic meters each.',
      'Everyday',
    ),
    plain(
      'city-people',
      (x) => `In ${x.y}, about how many people lived in ${x.n}${at(x)}?`,
      'people',
      city,
    ),
  ],
  'park-area': [
    side('park-side', '$'),
    times(
      'park-rangers',
      0.04,
      (x) => `With one ranger for every 25 square kilometers, how many rangers would ${x.n} need?`,
      'rangers',
      area,
      'Divide by 25.',
      'People',
    ),
    plain(
      'park-km2',
      (x) => `About how many square kilometers does ${x.n}${at(x)} cover?`,
      'square kilometers',
      area,
    ),
  ],
  'city-park-area': [
    pitches('citypark-pitches', '$'),
    times(
      'citypark-ha',
      100,
      (x) => `About how many hectares does ${x.n}${at(x)} cover?`,
      'hectares',
      area,
      'A square km is 100 hectares.',
    ),
  ],
  'dam-height': [
    floors('dam-floors'),
    times(
      'dam-blocks',
      0.5,
      (x) => `How many 2-meter concrete blocks stacked up would match the height of ${x.n}?`,
      'blocks',
      tall,
      'Divide by 2.',
    ),
    plain('dam-m', (x) => `About how many meters tall is ${x.n}${at(x)}?`, 'meters', tall),
  ],
  'waterfall-height': [
    times(
      'fall-floors',
      0.25,
      (x) => `If each floor is 4 meters tall, how many floors would match the height of ${x.n}?`,
      'floors',
      fall,
      'Divide by 4.',
      'Measure',
    ),
    plain(
      'fall-m',
      (x) => `About how many meters tall is ${x.n}${at(x)}, counting every drop?`,
      'meters',
      fall,
    ),
  ],
  'airport-passengers': [
    rate(
      'airport-rate',
      (x, p) => `On average, how many passengers passed through ${x.n} per ${p} in ${x.y}?`,
      'passengers',
      (x) => `${x.n} handled about ${x.s} passengers in ${x.y}.`,
    ),
    times(
      'airport-jets',
      1 / 365 / 200,
      (x) =>
        `With 200 passengers per plane, how many full planes a day would match the traffic at ${x.n} in ${x.y}?`,
      'planes',
      (x) => `${x.n} handled about ${x.s} passengers in ${x.y}.`,
      'Divide by 365 days, then by 200.',
    ),
  ],
  'metro-riders': [
    rate(
      'metro-rate',
      (x, p) => `On average, how many trips did riders take on ${x.n} per ${p} in ${x.y}?`,
      'trips',
      (x) => `Riders took about ${x.s} trips on ${x.n} in ${x.y}.`,
    ),
    times(
      'metro-fares',
      2 / 365,
      (x) => `If every ride cost $2, how many dollars a day would ${x.n} have collected in ${x.y}?`,
      'dollars',
      (x) => `Riders took about ${x.s} trips on ${x.n} in ${x.y}.`,
      'Multiply by 2, then divide by 365.',
      'Money',
    ),
  ],
  visitors: [
    rate(
      'visitors-rate',
      (x, p) => `On average, how many visitors did ${x.n} receive per ${p} in ${x.y}?`,
      'visitors',
      (x) => `${x.n} had about ${x.s} visitors in ${x.y}.`,
      'hour',
    ),
    times(
      'visitors-tours',
      1 / 365 / 20,
      (x) =>
        `In groups of 20, how many tours a day would have covered all visitors to ${x.n} in ${x.y}?`,
      'tours',
      (x) => `${x.n} had about ${x.s} visitors in ${x.y}.`,
      'Divide by 365 days, then by 20.',
    ),
  ],
  'ship-length': [
    times(
      'ship-pools',
      0.02,
      (x) =>
        `How many lengths of a 50-meter pool add up to the length of the ship ${x.n.replace(/^the /, '')}?`,
      'lengths',
      bridge,
      'Divide by 50.',
      'Sport',
    ),
    times(
      'ship-cars',
      0.2,
      (x) =>
        `How many 5-meter cars parked end to end would match the length of the ship ${x.n.replace(/^the /, '')}?`,
      'cars',
      bridge,
      'Divide by 5.',
      'Measure',
    ),
    plain(
      'ship-m',
      (x) => `About how many meters long is the ship ${x.n.replace(/^the /, '')}?`,
      'meters',
      bridge,
    ),
  ],
  'plane-wingspan': [
    times(
      'plane-row',
      20,
      (x) =>
        `Parked wingtip to wingtip, how many meters wide would a row of 20 ${x.n.replace(/^the /, '')} aircraft be?`,
      'meters',
      (x) => `${x.n} has a wingspan of about ${x.s} m.`,
      'Multiply by 20.',
      'Measure',
    ),
    plain(
      'plane-span',
      (x) => `About how many meters wide is ${x.n} from wingtip to wingtip?`,
      'meters',
      (x) => `${x.n} has a wingspan of about ${x.s} m.`,
    ),
  ],
  'moon-width': [
    times(
      'moon-lap',
      Math.PI * 2,
      (x) =>
        `About how many kilometers long is one trip around the equator of ${x.n}, a moon of ${x.m.orbits}?`,
      'kilometers',
      (x) => `${x.n} has a radius of about ${x.s} km.`,
      'Multiply by 2, then by pi, about 3.14.',
    ),
    times(
      'moon-drive',
      (Math.PI * 2) / 2400,
      (x) =>
        `Driving nonstop at 100 km/h, how many days would it take to circle ${x.n}, a moon of ${x.m.orbits}?`,
      'days',
      (x) => `${x.n} is about ${fig(x.v * 2 * Math.PI)} km around.`,
      'At 100 km/h you drive 2,400 km a day.',
    ),
    times(
      'moon-across',
      2,
      (x) => `About how many kilometers wide is ${x.n}, a moon of ${x.m.orbits}?`,
      'kilometers',
      (x) => `${x.n} has a radius of about ${x.s} km.`,
      'Multiply by 2.',
    ),
  ],
  'moon-orbit': [
    t('orbit-count', (x) => [
      `About how many times does ${x.n} orbit ${x.m.orbits} in one Earth year?`,
      365 / x.v,
      'orbits',
      [orbit(x), 'An Earth year has 365 days.'],
    ]),
    times(
      'orbit-hours',
      24,
      (x) => `About how many hours does ${x.n} take to orbit ${x.m.orbits} once?`,
      'hours',
      orbit,
      'Each day has 24 hours.',
    ),
  ],
  'star-distance': [
    times(
      'star-km',
      LIGHT_YEAR,
      (x) => `About how many kilometers away is ${starName(x)}?`,
      'kilometers',
      star,
      'A light-year is about 9.46 trillion km.',
    ),
    times(
      'star-probe',
      100,
      (x) =>
        `Traveling at 1% of the speed of light, how many years would a probe take to reach ${starName(x)}?`,
      'years',
      star,
      'Multiply by 100.',
    ),
    plain(
      'star-light',
      (x) => `About how many years does light from ${starName(x)} take to reach us?`,
      'years',
      star,
    ),
  ],
  gestation: [
    times(
      'carry-hours',
      24,
      (x) => `About how many hours does pregnancy last in ${an(x.n)}?`,
      'hours',
      carry,
      'Each day has 24 hours.',
      'Time',
    ),
    plain(
      'carry-days',
      (x) => `About how many days does pregnancy last in ${an(x.n)}?`,
      'days',
      carry,
    ),
  ],
  incubation: [
    times(
      'hatch-hours',
      24,
      (x) => `About how many hours do the eggs of ${an(x.n)} take to hatch?`,
      'hours',
      hatch,
      'Each day has 24 hours.',
      'Time',
    ),
    plain(
      'hatch-days',
      (x) => `About how many days do the eggs of ${an(x.n)} take to hatch?`,
      'days',
      hatch,
    ),
  ],
  lifespan: [
    times(
      'lives-days',
      365,
      (x) => `About how many days long was the longest recorded life of ${an(x.n)}?`,
      'days',
      lives,
      'Multiply by 365.',
      'Time',
    ),
    plain(
      'lives-years',
      (x) => `About how many years long was the longest recorded life of ${an(x.n)}?`,
      'years',
      lives,
    ),
  ],
};

// ---------- NASA and the Census ----------

const notMoon = (x: In) => x.n !== 'the Moon';
const state: Line = (x) => `${x.n} had about ${x.s} people in ${x.y}.`;
const born: Line = (x) => `About ${x.s} babies were born in ${x.n} in the year to mid-${x.y}.`;
const ground: Line = (x) => `${x.n} has about ${x.s} square km of land.`;

const FIXED: Record<string, Template[]> = {
  'planet-width': [
    times(
      'planet-lap',
      Math.PI / 24000,
      (x) =>
        `Flying nonstop at 1,000 km/h, how many days would one lap around the equator of ${x.n} take?`,
      'days',
      (x) => `${x.n} is about ${x.s} km wide.`,
      'Multiply by pi for the distance around, then divide by 24,000 km a day.',
    ),
    times(
      'planet-core',
      0.5 / 240,
      (x) =>
        `Descending nonstop at 10 km/h, how many days would it take to reach the center of ${x.n}?`,
      'days',
      (x) => `${x.n} is about ${x.s} km wide.`,
      'Halve that, then divide by 240 km a day.',
    ),
    plain(
      'planet-km',
      (x) => `About how many kilometers wide is ${x.n}?`,
      'kilometers',
      (x) => `${x.n} is about ${x.s} km across.`,
    ),
  ],
  'planet-day': [
    t(
      'planet-days',
      (x) =>
        x.v < 876 &&
        x.n !== 'Earth' && [
          `Counting from noon to noon, about how many days pass on ${x.n} in one Earth year?`,
          8760 / x.v,
          'days',
          [`A day on ${x.n} lasts about ${x.s} hours.`, 'An Earth year has 8,760 hours.'],
        ],
    ),
    t(
      'planet-day-h',
      (x) =>
        x.n !== 'Earth' && [
          `About how many hours pass from one noon to the next on ${x.n}?`,
          x.v,
          'hours',
          [`One solar day on ${x.n} lasts about ${x.s} hours.`],
        ],
    ),
  ],
  'planet-distance': [
    t(
      'planet-fly',
      (x) =>
        notMoon(x) && [
          `Flying nonstop at 50,000 km/h, how many days would it take to go from the Sun to ${x.n}?`,
          x.v / 1.2e6,
          'days',
          [
            `${x.n} is about ${x.s} km from the Sun.`,
            'At 50,000 km/h you cover 1.2 million km a day.',
          ],
        ],
    ),
    t(
      'planet-row',
      (x) =>
        notMoon(x) &&
        x.m.earthWidth > 0 && [
          `How many Earths lined up side by side would reach from the Sun to ${x.n}?`,
          x.v / x.m.earthWidth,
          'Earths',
          [
            `${x.n} is about ${x.s} km from the Sun.`,
            `Earth is about ${fig(x.m.earthWidth)} km wide.`,
          ],
        ],
    ),
  ],
  'planet-year': [
    t(
      'planet-age',
      (x) =>
        notMoon(x) &&
        x.n !== 'Earth' && [
          `If you had a birthday each time ${x.n} orbits the Sun, how many Earth days old would you be on your tenth?`,
          x.v * 10,
          'days',
          [`${x.n} takes about ${x.s} days to orbit the Sun.`, 'Multiply by 10.'],
        ],
    ),
    t(
      'planet-orbits',
      (x) =>
        notMoon(x) &&
        x.n !== 'Earth' && [
          `About how many times does ${x.n} orbit the Sun in 1,000 Earth years?`,
          365000 / x.v,
          'orbits',
          [
            `${x.n} takes about ${x.s} days to orbit the Sun.`,
            '1,000 Earth years have about 365,000 days.',
          ],
        ],
    ),
  ],
  'planet-speed': [
    times(
      'planet-hour',
      3600,
      (x) => `About how many kilometers does ${x.n} travel along its orbit in one hour?`,
      'kilometers',
      (x) => `${x.n} moves along its orbit at about ${x.s} km a second.`,
      'An hour has 3,600 seconds.',
    ),
    times(
      'planet-kmh',
      3600,
      (x) => `About how fast does ${x.n} move along its orbit, in kilometers per hour?`,
      'km/h',
      (x) => `${x.n} moves at about ${x.s} km a second.`,
      'An hour has 3,600 seconds.',
    ),
  ],
  'planet-escape': [
    times(
      'planet-escape',
      3600,
      (x) => `In kilometers per hour, how fast must something go to escape the gravity of ${x.n}?`,
      'km/h',
      (x) => `The escape velocity of ${x.n} is about ${x.s} km a second.`,
      'An hour has 3,600 seconds.',
    ),
  ],
  'planet-moons': [
    plain(
      'planet-moons',
      (x) => `About how many known moons does ${x.n} have?`,
      'moons',
      (x) => `NASA lists ${x.s} known moons of ${x.n}.`,
    ),
  ],
  'sun-radius': [
    times(
      'sun-lap',
      (2 * Math.PI) / 876000,
      () => 'Moving nonstop at 100 km/h, how many years would one lap around the Sun take?',
      'years',
      (x) => `The Sun has a radius of about ${x.s} km.`,
      'Multiply by 2 and by pi, then divide by 876,000 km a year.',
    ),
  ],
  'sun-volume': [
    plain(
      'sun-volume',
      () => 'About how many Earths would fit inside the Sun?',
      'Earths',
      (x) => `The Sun's volume is about ${x.s} times Earth's.`,
    ),
  ],
  'sun-mass': [
    plain(
      'sun-mass',
      () => 'About how many Earths would it take to match the mass of the Sun?',
      'Earths',
      (x) => `The Sun's mass is about ${x.s} times Earth's.`,
    ),
  ],
  'sun-escape': [
    times(
      'sun-escape',
      3600,
      () =>
        'In kilometers per hour, how fast must something go to escape the gravity at the surface of the Sun?',
      'km/h',
      (x) => `The Sun's escape velocity is about ${x.s} km a second.`,
      'An hour has 3,600 seconds.',
    ),
  ],
  'state-population': [
    times(
      'state-homes',
      0.4,
      (x) => `With 2.5 people per home, how many homes would the people of ${x.n} need?`,
      'homes',
      state,
      'Divide by 2.5.',
      'Everyday',
    ),
    times(
      'state-meet',
      1 / 36500,
      (x) =>
        `Meeting 100 new people a day, how many years would it take to meet everyone in ${x.n}?`,
      'years',
      state,
      'At 100 a day you meet 36,500 people a year.',
      'Time',
    ),
    times(
      'state-stadiums',
      1 / 50000,
      (x) => `How many 50,000-seat stadiums could the people of ${x.n} fill?`,
      'stadiums',
      state,
      'Divide by 50,000.',
      'Sport',
    ),
    plain(
      'state-people',
      (x) => `About how many people lived in ${x.n} in ${x.y}?`,
      'people',
      state,
    ),
  ],
  'state-births': [
    rate(
      'state-births-rate',
      (x, p) =>
        `On average, how many babies were born in ${x.n} per ${p} in the year to mid-${x.y}?`,
      'babies',
      born,
      'hour',
    ),
    t(
      'state-births-each',
      (x) =>
        x.pop > 0 && [
          `For every 10,000 residents, about how many babies were born in ${x.n} in the year to mid-${x.y}?`,
          (x.v / x.pop) * 10000,
          'babies',
          [born(x), `${x.n} had about ${fig(x.pop)} people.`],
        ],
    ),
    times(
      'state-classes',
      0.05,
      (x) =>
        `With 20 children to a class, how many classes would the babies born in ${x.n} in the year to mid-${x.y} need?`,
      'classes',
      born,
      'Divide by 20.',
      'Everyday',
    ),
  ],
  'state-area': [
    t(
      'state-density',
      (x) =>
        x.pop > 0 && [
          `On average, how many people live on each square kilometer of land in ${x.n}?`,
          x.pop / x.v,
          'people',
          [ground(x), `About ${fig(x.pop)} people live there.`],
        ],
      'People',
    ),
    side('state-side', 'the land of $', ground),
    times(
      'state-towns',
      0.01,
      (x) => `How many towns of 100 square kilometers each would fit on the land of ${x.n}?`,
      'towns',
      ground,
      'Divide by 100.',
    ),
  ],
};

// ---------- Drafting ----------

const TEMPLATES: Record<string, Template[]> = { ...COUNTRY, ...THINGS, ...FIXED };
const SETS = Object.keys(TEMPLATES);
const tidy = (s: string) => cap(s.replace(/\.\.$/, '.').replace(/([?!])\.$/, '$1'));

/** The question a template makes of a fact, or null when it doesn't suit. */
function make(f: Fact, tpl: Template): Question | null {
  if (typeof f.value !== 'number') return null;
  const m = f.more ?? {};
  const v = r3(f.value);
  const made = tpl.make({
    v,
    s: fig(v),
    n: String(m.say ?? f.subject),
    y: f.year ?? 0,
    pop: m.pop ? r3(Number(m.pop)) : NaN,
    land: m.land ? r3(Number(m.land)) : NaN,
    m,
  });
  if (!made) return null;
  const [ask, answer, unit, steps] = made;
  if (!(answer >= 10 && answer < 1e18)) return null;
  const q: Question = {
    ask: tidy(ask),
    unit,
    answer: sig(answer),
    topic: tpl.topic ?? f.topic,
    steps: steps.map(tidy),
    source: creditOf(f),
  };
  if (/undefined|NaN|Infinity|[?!,]\?/.test([q.ask, ...q.steps].join(' '))) return null;
  try {
    readQuestions(Array(ROUNDS).fill(q));
  } catch {
    return null;
  }
  return agrees(q) ? q : null;
}

const templatesOf = (f: Fact) =>
  f.kind === 'measure' && Object.hasOwn(TEMPLATES, f.set) ? TEMPLATES[f.set] : [];

/** Whether some template can ask about this fact. */
export const usableMeasure = (f: Fact) => templatesOf(f).some((tpl) => make(f, tpl));

/** Questions with the family of each, for checking the mix. */
export function drafted(facts: Fact[], random: Random, most = Infinity) {
  const sets = new Map<string, Fact[]>();
  const seen = new Set<string>();
  for (const f of facts) {
    if (!usable(f) || seen.has(f.id) || !templatesOf(f).length) continue;
    seen.add(f.id);
    if (!sets.has(f.set)) sets.set(f.set, []);
    sets.get(f.set)!.push(f);
  }
  // Better known facts tend to come first.
  const queues = random.shuffle([...sets.keys()]).map((set) => ({
    set,
    facts: sets
      .get(set)!
      .map((f) => ({ f, k: f.level + random.next() * 3 }))
      .sort((a, b) => a.k - b.k)
      .map((e) => e.f),
    tpls: random.shuffle(TEMPLATES[set]),
    taken: 0,
    // A little jitter, and a head start for the less repetitive sources.
    lean: random.next() + (Object.hasOwn(COUNTRY, set) ? 0.5 : 0),
  }));
  const used = new Map<string, number>();
  const asked = new Set<string>();
  const recent: string[] = [];
  const out: { family: string; set: string; draft: Draft }[] = [];
  let live = queues;
  while (live.length && out.length < most) {
    // Take from the set used least so far.
    let q = live[0];
    for (const o of live) if (o.taken + o.lean < q.taken + q.lean) q = o;
    let i = q.facts.findIndex((f) => !recent.includes(f.subject));
    if (i < 0) i = 0;
    const [f] = q.facts.splice(i, 1);
    if (!q.facts.length) live = live.filter((o) => o !== q);
    const order = q.tpls
      .slice()
      .sort((a, b) => (used.get(a.family) ?? 0) - (used.get(b.family) ?? 0));
    for (const tpl of order) {
      const c = make(f, tpl);
      if (!c || asked.has(c.ask)) continue;
      const draft: Draft = {
        id: f.id,
        content: { ...c },
        ask: c.ask,
        answer: `${show(c.answer)} ${c.unit}`,
        detail: `${c.steps.join(' ')} Source: ${c.source}`,
        group: c.topic,
        level: f.level,
        band: SETS.indexOf(f.set) % 20,
        sources: sourcesOf(f),
      };
      if (draftProblem(draft)) continue;
      asked.add(c.ask);
      used.set(tpl.family, (used.get(tpl.family) ?? 0) + 1);
      // Planets and moons are many sets about few things.
      q.taken += /^(planet|moon)-/.test(f.set) ? 2 : 1;
      recent.push(f.subject);
      if (recent.length > 30) recent.shift();
      out.push({ family: tpl.family, set: f.set, draft });
      break;
    }
  }
  return out;
}

/** Up to `most` questions, one per fact, mixed across kinds of measure. */
export const estimates = (facts: Fact[], random: Random, most = Infinity): Draft[] =>
  drafted(facts, random, most).map((d) => d.draft);
