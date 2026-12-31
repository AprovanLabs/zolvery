// Kinds of dated events gathered from Wikidata, and how each is put to players.
import type { Fact } from './bank';
import { ofClass } from './wikidata';

type More = Record<string, string | number>;

export interface EventSet {
  id: string;
  topic: string;
  /** SPARQL patterns for ?x, each queried on its own. */
  where: string | string[];
  /** Fewest Wikimedia sites covering an item. */
  links: number;
  /** Fewest English Wikipedia views over 60 days, in thousands. */
  fame: number;
  /** Most facts kept. */
  most: number;
  /** Properties that date it, in order of preference. */
  date: string;
  /** A year attached to a claim: [property, values, qualifier]. */
  claim?: [string, string[], string];
  /** Linked names kept in `more`. */
  more?: Record<string, string>;
  /** The Wikidata description must match. */
  is?: RegExp;
  /** The Wikidata description must not match. */
  not?: RegExp;
  /** A property that ends it: the close of a war or a death. */
  end?: string;
  /** Credited names must appear in the same sentence as the year. */
  beside?: boolean;
  /** The title must match. */
  titled?: RegExp;
  /** Earliest and latest years. */
  span?: [number, number];
  /** The opening of the article must use one of these words near the year. */
  says?: RegExp;
  /** What players read, and the line shown afterward. */
  say: (name: string, m: More) => [string, string] | null;
}

const cap = (s: string) => (/^[a-z][A-Z]/.test(s) ? s : s[0].toUpperCase() + s.slice(1));
const a = (s: string) =>
  (/^([aeio]|u(?!ni|s[aeu]|kr|ru))/i.test(s) && !/^(eu|one|U\.?S|U\.?K)\b|^eu/i.test(s)) ||
  /^(hour|honest|heir)/i.test(s)
    ? `an ${s}`
    : `a ${s}`;
const COUNTRY: Record<string, string> = {
  "People's Republic of China": 'China',
  'United States of America': 'the United States',
  'United States': 'the United States',
  'Kingdom of the Netherlands': 'the Netherlands',
  Netherlands: 'the Netherlands',
  'United Kingdom': 'the United Kingdom',
  'United Arab Emirates': 'the United Arab Emirates',
  Philippines: 'the Philippines',
  'Czech Republic': 'Czechia',
  'Kingdom of Denmark': 'Denmark',
  'Democratic Republic of the Congo': 'DR Congo',
  'Republic of Ireland': 'Ireland',
  'Dominican Republic': 'the Dominican Republic',
  Bahamas: 'the Bahamas',
  'The Bahamas': 'the Bahamas',
  'The Gambia': 'the Gambia',
  'Central African Republic': 'the Central African Republic',
  'Republic of the Congo': 'the Republic of the Congo',
  'Soviet Union': 'the Soviet Union',
  'Ottoman Empire': 'the Ottoman Empire',
  'Roman Empire': 'the Roman Empire',
  'Byzantine Empire': 'the Byzantine Empire',
  'Holy Roman Empire': 'the Holy Roman Empire',
  'Russian Empire': 'the Russian Empire',
  'Mughal Empire': 'the Mughal Empire',
  'British Empire': 'the British Empire',
};
export const country = (c: string | number) => COUNTRY[c] ?? String(c);
const inC = (m: More) => (m.country ? ` in ${country(m.country)}` : '');
const where = (m: More, lead: string, fallback = '') =>
  m.country ? `${lead}${inC(m)}.` : about(m) || fallback;
/** "the X", unless X already has an article. */
const the = (s: string) => (/^the /i.test(s) ? `the ${s.slice(4)}` : `the ${s}`);
/** "The X" at the start of a sentence. */
const The = (s: string) => cap(the(s));
/** Places named "X of Y" or ending in a common noun take "the". */
const named = (s: string) =>
  /^(One |Cloud Gate|.* Stadium$)/.test(s) && !/^Olympic|^.*National/.test(s)
    ? s
    : /^the /i.test(s) || /^(Tokyo Tower)$/.test(s)
      ? s
      : /^(Burj|Louvre|Shard|Pentagon|Kremlin|Colosseum|Reichstag|Alhambra)$|^Burj |\b(Hotel|Cemetery|Walk)$/.test(
            s,
          ) ||
          / of |^(University|Museum|National|Royal|Grand|Great|Old|New|Imperial|Metropolitan|British|American)\b/.test(
            s,
          ) ||
          /\b(Museum|Gallery|Library|Bridge|Tower|Palace|Castle|Cathedral|Abbey|Building|Center|Centre|Monument|Memorial|Arch|Dam|Canal|Tunnel|Railway|Railroad|Underground|Metro|Subway|Observatory|Zoo|Gardens?|Stadium|Arena|House|Hall|Theatre|Theater|Opera|Mosque|Temple|Basilica|Fortress|Gate|Wall|Needle|Skytree|Pyramid|Fountain|Coliseum)$|^Musée |^Guggenheim Museum/.test(
            s,
          )
        ? The(s)
        : s;
const plain = (s: string) =>
  s
    .replace(/association football player/g, 'footballer')
    .replace(/the Soviet Russia/, 'Soviet Russia');
const about = (m: More) => (m.about ? `${cap(plain(String(m.about))).replace(/\.$/, '')}.` : '');
const note = (m: More, fallback: string) => about(m) || fallback;

const FOUNDED =
  /found|establish|incorporat|form|creat|start|open|began|begin|launch|set up|establish|charter|inaugur|institut|origin|since|dat(es|ing) (back )?(to|from)|trac/i;
const OUT =
  /releas|publish|premier|debut|appear|launch|issued|written|came out|aired|broadcast|perform|introduc|develop|creat|invent|design|film|novel|book|album|game|series|play|opera|musical|song|paint/i;

const person = (
  id: string,
  topic: string,
  where: string,
  is: RegExp,
  links: number,
  fame: number,
  most: number,
): EventSet => ({
  id,
  topic,
  where: `${where} ?x wdt:P570 [].`,
  links,
  fame: Math.round(fame / 2),
  most,
  date: 'P569',
  end: 'P570',
  is,
  span: [1000, 1960],
  say: (n, m) => {
    const d = plain(String(m.about)).replace(
      /-Jewish\b|Jewish-|\b(Jewish|Catholic|Muslim|Hindu|Protestant) /g,
      '',
    );
    return [`${n}, ${a(d)}, is born`, `${n} died in ${m.end}.`];
  },
});

const NOBEL: [string, string, string][] = [
  ['Q38104', 'Physics', 'Science'],
  ['Q44585', 'Chemistry', 'Science'],
  ['Q80061', 'Physiology or Medicine', 'Science'],
  ['Q37922', 'Literature', 'Arts'],
];

export const EVENTS: EventSet[] = [
  // ---------- History ----------
  {
    id: 'battle',
    topic: 'World history',
    where: ofClass('Q178561 Q1261499 Q188055'),
    links: 22,
    fame: 12,
    most: 160,
    date: 'P585 P580',
    more: { war: 'P361' },
    titled:
      /^(First |Second |Third |Fourth |Fifth )?(Battle|Siege|Fall|Sack|Capture|Raid|Defense|Defence|Storming) (of|on) /,
    span: [100, 1990],
    say: (n, m) => {
      const verb = /Siege/.test(n)
        ? 'begins'
        : /^(Fall|Sack|Capture)/.test(n)
          ? 'takes place'
          : 'is fought';
      return [
        `${The(n)} ${verb}`,
        m.war ? `It was part of ${warName(String(m.war))}.` : note(m, ''),
      ];
    },
  },
  {
    id: 'war',
    topic: 'World history',
    where: ofClass('Q198 Q103495 Q8465 Q1006311 Q350604 Q124734'),
    links: 35,
    fame: 20,
    most: 70,
    date: 'P580',
    end: 'P582',
    not: /ongoing|taking place|current|theat(er|re)/i,
    titled:
      /\b(War|Wars|Rebellion|Revolt|Uprising|Mutiny|Insurrection|Crusade|Conquest|Invasion)\b/,
    span: [100, 1995],
    say: (n, m) => {
      const many = /\bWars\b/.test(n);
      return [
        `${cap(warName(n))} ${many ? 'begin' : 'begins'}`,
        m.end ? `${many ? 'They' : 'It'} lasted until ${m.end}.` : note(m, ''),
      ];
    },
  },
  {
    id: 'treaty',
    topic: 'World history',
    where: ofClass('Q131569 Q625298 Q7748'),
    links: 20,
    fame: 8,
    most: 70,
    date: 'P585',
    not: /system|series/i,
    titled:
      /\b(Treaty|Peace|Convention|Accords?|Agreement|Pact|Protocol|Charter|Edict|Declaration|Act|Concordat|Proclamation|Compromise)\b/,
    span: [300, 2020],
    say: (n, m) => {
      const plural = /Accords$/.test(n);
      const verb = /\b(Act|Edict|Declaration|Proclamation|Charter)\b/.test(n)
        ? 'is issued'
        : plural
          ? 'are signed'
          : 'is signed';
      return [`${The(n)} ${verb}`, note(m, '')];
    },
  },
  {
    id: 'revolution',
    topic: 'World history',
    where: ofClass('Q10931 Q45382'),
    links: 20,
    fame: 12,
    most: 40,
    date: 'P580 P585',
    titled: /Revolution|Uprising|Revolt|Rebellion|Rising|Coup/,
    span: [1000, 2000],
    say: (n, m) => [`${The(n)} ${/Coup/.test(n) ? 'takes place' : 'begins'}`, note(m, '')],
  },
  {
    id: 'state',
    topic: 'World history',
    where: ofClass('Q35657'),
    links: 40,
    fame: 10,
    most: 50,
    date: 'P571',
    says: /state|admitted|union|ratif/i,
    say: (n) => [`${n} becomes a US state`, `${n} joined the Union that year.`],
  },
  {
    id: 'president',
    topic: 'World history',
    where: '?x wdt:P39 wd:Q11696.',
    links: 40,
    fame: 10,
    most: 45,
    date: '',
    claim: ['P39', ['Q11696'], 'P580'],
    span: [1789, 2025],
    say: (n) => [`${n} becomes president of the United States`, `${n} took office that year.`],
  },
  {
    id: 'monarch',
    topic: 'World history',
    where: '?x wdt:P39 wd:Q18810062.',
    links: 40,
    fame: 20,
    most: 40,
    date: '',
    claim: ['P39', ['Q18810062'], 'P580'],
    end: 'P570',
    span: [1066, 1685],
    say: (n, m) => {
      const bare = n
        .replace(/,? (King |Queen )?of England$/, '')
        .replace('James VI and I', 'James I');
      const who = bare === 'John' ? 'King John' : bare;
      return [
        `${who} takes the throne of England`,
        m.end ? `${who} died in ${m.end}.` : note(m, ''),
      ];
    },
  },
  {
    id: 'body',
    topic: 'World history',
    where: ofClass('Q245065 Q484652 Q1335818 Q79913 Q163740'),
    links: 50,
    fame: 15,
    most: 40,
    date: 'P571',
    says: FOUNDED,
    not: /club|church|religio|islam|political international|socialist|party|leak|museum|artificial intelligence/i,
    span: [1800, 2010],
    say: (n, m) => [`${orgName(n)} is founded`, note(m, '')],
  },
  {
    id: 'university',
    topic: 'World history',
    where: ofClass('Q3918 Q875538 Q902104 Q1371037 Q15936437 Q3354859 Q62078547 Q189004'),
    links: 45,
    fame: 20,
    most: 60,
    date: 'P571',
    more: { country: 'P17' },
    titled: /University|College|Institute|School|Academy|Polytechni|École|Sorbonne/,
    says: FOUNDED,
    span: [1000, 2010],
    say: (n, m) => [
      `${/^University of|^Massachusetts Institute|^California Institute|^London School|^Royal /.test(n) ? The(n) : n} is founded`,
      where(m, 'It is'),
    ],
  },
  // ---------- Exploration ----------
  {
    id: 'expedition',
    topic: 'Exploration',
    where: ofClass('Q2401485 Q366301'),
    links: 10,
    fame: 4,
    most: 40,
    date: 'P580 P585',
    titled: /expedition|voyage|circumnavigation/i,
    not: /military/i,
    span: [1000, 2000],
    say: (n, m) => {
      const who = /^\S+'s /.test(n)
        ? n
        : The(n.replace(/^(First|Second|Third|Voyages?) /, (w) => w.toLowerCase()));
      return [
        `${who} ${/voyages/i.test(n) ? 'begin' : /voyage|circumnavigation/i.test(n) ? 'begins' : 'sets out'}`,
        note(m, ''),
      ];
    },
  },
  {
    id: 'spaceflight',
    topic: 'Exploration',
    where: '?x wdt:P619 [].',
    links: 20,
    fame: 8,
    most: 70,
    date: 'P619',
    says: /launch/i,
    span: [1957, 2025],
    say: (n, m) => {
      const d = String(m.about ?? '');
      if (/modular space station/i.test(d))
        return [`The first module of ${/Station/.test(n) ? the(n) : n} is launched`, about(m)];
      if (!d || d.length > 80 || d.includes(';')) return null;
      const kind = /^(Curiosity|Perseverance|Opportunity|Spirit|Sojourner)$/.test(n)
        ? ' rover'
        : '';
      const who = kind
        ? `The ${n}${kind}`
        : / (Telescope|telescope|Observatory|Orbiter|Probe|Mission|Explorer|Test)$/.test(n)
          ? The(n)
          : n;
      return [`${who} is launched into space`, about(m)];
    },
  },
  person(
    'explorer',
    'Exploration',
    '?x wdt:P106 wd:Q11900058.',
    /explorer|navigator|astronaut|aviator|cosmonaut|mountaineer/i,
    30,
    12,
    40,
  ),
  // ---------- Science ----------
  {
    id: 'element',
    topic: 'Science',
    where: ofClass('Q11344'),
    links: 60,
    fame: 8,
    most: 80,
    date: 'P575',
    more: { by: 'P61' },
    beside: true,
    says: /discover|isolat|identif|synthes|produc|prepar|found|creat|made|observ|first/i,
    span: [1600, 2020],
    say: (n, m) => [
      `The element ${n.toLowerCase()} is discovered`,
      m.by ? `${credit(m.by)} is credited with the discovery.` : `${n} is a chemical element.`,
    ],
  },
  ...NOBEL.map(
    ([q, prize, topic]): EventSet => ({
      id: `nobel-${prize.split(' ')[0].toLowerCase()}`,
      topic,
      where: `?x wdt:P166 wd:${q}; wdt:P31 wd:Q5.`,
      links: 30,
      fame: 10,
      most: 50,
      date: '',
      claim: ['P166', [q], 'P585'],
      says: /Nobel|prize|laureate/i,
      say: (n, m) => [
        `${n} wins the Nobel Prize in ${prize}`,
        /nobel|laureate/i.test(String(m.about)) || !m.about
          ? `${n} received the prize that year.`
          : about(m),
      ],
    }),
  ),
  person(
    'scientist',
    'Science',
    'VALUES ?o { wd:Q169470 wd:Q170790 wd:Q593644 wd:Q864503 wd:Q11063 wd:Q205375 wd:Q39631 wd:Q82594 } ?x wdt:P106 ?o.',
    /^(?!.*(philosopher|business|politician|broadcaster)).*(physicist|mathematician|chemist|biologist|astronomer|inventor|naturalist|scientist|physician|engineer|polymath|botanist|geologist)/i,
    70,
    40,
    90,
  ),
  // ---------- Technology ----------
  {
    id: 'company',
    topic: 'Technology',
    where: ofClass(
      'Q4830453 Q891723 Q6881511 Q783794 Q18388277 Q1058914 Q786820 Q210167 Q1137109 Q1762059 Q18509232 Q507619 Q2085381 Q46970 Q778575 Q167037 Q1589009 Q1252971',
    ),
    links: 55,
    fame: 30,
    most: 120,
    date: 'P571',
    more: { by: 'P112' },
    beside: true,
    says: FOUNDED,
    not: /football|sports club|museum|lingerie|holding|conglomerate|defunct|former|tobacco|casino|gambl|weapon|defen[cs]e|firearm|arms /i,
    span: [1800, 2020],
    say: (n, m) => {
      const s = n.replace(/,? (Inc\.?|Corporation|Corp\.?|Ltd\.?|plc|AG|S\.A\.|Co\.)$/, '');
      const by =
        m.by &&
        /^[A-Z]/.test(String(m.by)) &&
        !/Front|Industries|Government|Group|Company/.test(String(m.by))
          ? m.by
          : '';
      return [
        `${/ Company$/.test(s) ? The(s) : s} is founded`,
        by ? `${by} founded it.` : note(m, ''),
      ];
    },
  },
  {
    id: 'product',
    topic: 'Technology',
    where: ofClass(
      'Q56682555 Q941818 Q3220391 Q7397 Q166142 Q9135 Q9143 Q620615 Q19723451 Q35127 Q431289 Q10929058 Q1668024 Q16338 Q341 Q131436 Q11422',
    ),
    links: 40,
    fame: 20,
    most: 120,
    date: 'P577 P571',
    says: /releas|launch|introduc|creat|invent|unveil|debut|founded|went on sale|appear|publish|first (came|went|made)/i,
    not: /shadow|pira|torrent|chain|magazine|newspaper|publication|retail|dating|gambl|crypto|cash system|currency|state-controlled|conglomerate|corporation|generation (of the )?(smart)?phone|generation of the|smartphones|brand name owned|family of|defunct|former|leak|hack/i,
    span: [1700, 2024],
    say: (n, m) => {
      const d = String(m.about ?? '');
      if (!d || d.length > 90 || / and /.test(n)) return null;
      const kind =
        /programming language|operating system|web browser|search engine|video game console|board game|website|web browser|social network/i
          .exec(d)?.[0]
          .toLowerCase();
      if (kind === 'programming language') return [`The ${kind} ${n} is created`, about(m)];
      if (kind === 'website' || kind === 'social network' || kind === 'search engine')
        return [`The ${kind} ${n} launches`, about(m)];
      if (kind) return [`The ${kind} ${n} is released`, about(m)];
      const verb =
        /service|platform|site|portal|app\b|marketplace|messenger|database|library|project|streaming|chatbot/i.test(
          d,
        )
          ? 'launches'
          : 'is introduced';
      return [`${n} ${verb}`, about(m)];
    },
  },
  {
    id: 'aircraft',
    topic: 'Technology',
    where: ofClass('Q15056993 Q15056995'),
    links: 30,
    fame: 12,
    most: 50,
    date: 'P606',
    says: /fl(ew|ight|ying)|flown/i,
    not: /trainer|family of south|variant|version|upgraded|derivative/i,
    span: [1903, 2025],
    say: (n, m) => [
      `${/^Concorde$/.test(n) ? n : The(n.replace(/ family$/, ''))} makes its first flight`,
      note(m, ''),
    ],
  },
  {
    id: 'car',
    topic: 'Technology',
    where: ofClass('Q3231690 Q59773381'),
    links: 30,
    fame: 20,
    most: 40,
    date: 'P571 P577',
    not: /series|generation/i,
    says: /introduc|launch|produc|unveil|debut|releas|built|manufactur|first|began|since/i,
    span: [1900, 2024],
    say: (n, m) => [`${The(n)} is introduced`, note(m, '')],
  },
  {
    id: 'transit',
    topic: 'Technology',
    where: ofClass(
      'Q5503 Q1412403 Q728937 Q12284 Q12570 Q12280 Q537127 Q158438 Q1311958 Q12323 Q15911738',
    ),
    links: 25,
    fame: 10,
    most: 60,
    date: 'P1619',
    more: { country: 'P17' },
    says: /open|inaugur|complet|began|service|operat|commission/i,
    span: [1700, 2023],
    titled: /^(?!.*[,\d])(?!Mass Rapid|PATH|Bay Area)/,
    say: (n, m) => [
      `${/^(London|Tower|Westminster) Bridge$/.test(n) ? n : The(n)} opens`,
      where(m, 'It is'),
    ],
  },
  // ---------- Landmarks ----------
  {
    id: 'landmark',
    topic: 'Landmarks',
    where: [
      ofClass('Q11303 Q1440300 Q1440476 Q12518 Q2319498 Q153562 Q24354 Q1060829'),
      ofClass('Q483110 Q2416723 Q194195 Q43501 Q4989906 Q5003624 Q575759 Q82117'),
      ofClass('Q179700 Q860861 Q33506 Q207694 Q7075 Q16560 Q23413 Q57821'),
      ofClass('Q57831 Q2087181 Q1497364 Q41176 Q16970 Q2977 Q56242215 Q120560'),
      ofClass('Q163687 Q44613 Q160742 Q32815 Q44539 Q34627 Q57660343'),
    ],
    links: 28,
    fame: 12,
    most: 140,
    date: 'P1619',
    more: { country: 'P17' },
    says: /open|complet|inaugur|dedicat|unveil|consecrat/i,
    not: /former|demolish|destroy|ruin|nightclub|cemetery|unfinished|cathedral|church|basilica|castle|abbey|mosque|temple/i,
    span: [1500, 2024],
    titled:
      /^(?!.*(MetLife|Hard Rock|Mercedes-Benz|Gillette|Reliant|Dolby|United Center|Allianz|Emirates|Etihad|AT&T|SoFi|Barclays|Hillsborough|Ibrox|Valley of the Fallen))/,
    say: (n, m) => {
      const verb = /Fountain|Arch|Statue|Monument|Memorial|Needle/.test(n)
        ? 'is completed'
        : /Gardens$/.test(n)
          ? 'open'
          : 'opens';
      return [`${named(n)} ${verb}`, where(m, 'It is')];
    },
  },
  {
    id: 'park',
    topic: 'Landmarks',
    where: ofClass('Q46169 Q34918903'),
    links: 30,
    fame: 10,
    most: 50,
    date: 'P571',
    more: { country: 'P17' },
    titled: /National Park/,
    says: /establish|found|creat|designat|declar|became|made|proclaimed|gazett/i,
    span: [1870, 2025],
    say: (n, m) => [`${/^National Park/.test(n) ? The(n) : n} is established`, where(m, 'It lies')],
  },
  // ---------- Arts ----------
  {
    id: 'book',
    topic: 'Arts',
    where: ofClass('Q7725634 Q47461344 Q8261 Q571'),
    links: 30,
    fame: 12,
    most: 160,
    date: 'P577',
    more: { by: 'P50' },
    says: OUT,
    span: [1000, 2024],
    not: /series|collection|anthology|manga|comic|encyclop|hoax|fraud|propaganda|sequel|\bplay\b|trilogy/i,
    say: (n, m) =>
      m.by && kindOf(m, '') !== 'play'
        ? [
            `${possessive(String(m.by))} ${quoted(n)} is published`,
            `${quoted(n)} is ${a(kindOf(m, 'book'))}.`,
          ]
        : null,
  },
  {
    id: 'painting',
    topic: 'Arts',
    where: ofClass('Q3305213'),
    links: 15,
    fame: 8,
    most: 80,
    date: 'P571',
    more: { by: 'P170', at: 'P195' },
    span: [1300, 2024],
    say: (n, m) =>
      m.by
        ? [
            `${m.by} paints ${quoted(n)}`,
            m.at && !/Church|San |Santa |Chapel|Cathedral|private/i.test(String(m.at))
              ? `It is held by ${holder(String(m.at))}.`
              : note(m, ''),
          ]
        : null,
  },
  {
    id: 'stage',
    topic: 'Arts',
    where: ofClass('Q58483083 Q116476516 Q15079786 Q1344 Q2743 Q25379'),
    links: 20,
    fame: 8,
    most: 80,
    date: 'P1191',
    more: { by: 'P86', writer: 'P50' },
    says: /premier|perform|stag|open|debut|produc|first|present/i,
    span: [1700, 2024],
    say: (n, m) => {
      const kind = kindOf(m, '');
      // Musicals have several makers.
      if (kind === 'musical')
        return [
          `The musical ${quoted(n)} premieres`,
          m.by ? `${m.by} wrote music for it.` : `${quoted(n)} is a stage musical.`,
        ];
      const who = /^(play|tragedy|comedy)$/.test(kind)
        ? m.writer
        : /^(opera|operetta|ballet)$/.test(kind)
          ? m.by
          : '';
      return who
        ? [`${possessive(String(who))} ${quoted(n)} premieres`, `${quoted(n)} is ${a(kind)}.`]
        : null;
    },
  },
  {
    id: 'composition',
    topic: 'Arts',
    where: 'VALUES ?g { wd:Q9734 wd:Q9730 wd:Q9748 wd:Q85477 wd:Q189201 } ?x wdt:P7937 ?g.',
    links: 12,
    fame: 5,
    most: 40,
    date: 'P1191',
    more: { by: 'P86' },
    says: /premier|perform|first|debut/i,
    span: [1600, 2024],
    say: (n, m) =>
      m.by ? [`${possessive(String(m.by))} ${quoted(n)} is first performed`, note(m, '')] : null,
  },
  {
    id: 'press',
    topic: 'Technology',
    where: ofClass('Q11032 Q1110794 Q41298 Q1002697'),
    links: 35,
    fame: 15,
    most: 40,
    date: 'P571',
    more: { country: 'P17' },
    says: /found|establish|launch|first|began|start|publish|debut|creat|since/i,
    not: /ranking|defunct|former|men's|lad|reference book/i,
    titled: /^(?!.*(Maxim|News of the World|The Sun( |$)))/,
    span: [1600, 2022],
    say: (n, m) => {
      const kind = /newspaper|magazine|tabloid/i.exec(String(m.about ?? ''))?.[0].toLowerCase();
      return [
        `${kind ? `The ${kind} ` : ''}${quoted(n)} begins publication`,
        where(m, 'It is based'),
      ];
    },
  },
  person(
    'artist',
    'Arts',
    'VALUES ?o { wd:Q36834 wd:Q1028181 wd:Q49757 wd:Q6625963 wd:Q214917 wd:Q42973 wd:Q1281618 } ?x wdt:P106 ?o.',
    /^(?!.*(singer|songwriter|actor|actress|rapper|filmmaker|director|musician|comedian)).*(composer|painter|poet|novelist|playwright|writer|architect|sculptor|author|dramatist|artist)/i,
    80,
    50,
    100,
  ),
  // ---------- Screen and music ----------
  {
    id: 'film',
    topic: 'Screen and music',
    where: ofClass('Q11424 Q202866 Q29168811 Q24862 Q506240'),
    links: 45,
    fame: 40,
    most: 220,
    date: 'P577',
    more: { by: 'P57' },
    says: OUT,
    not: /sequel|remake|slasher|exploitation|softcore|documentary|reboot|prequel|spin-?off|bond film|installment|instalment/i,
    titled: /^(?!.*(\b([2-9]|II|III|IV|V|VI|Part|Chapter|Vol\.)\b|: ))/,
    span: [1910, 2022],
    say: (n, m) => [
      `The film ${quoted(n)} is released`,
      m.by ? `${m.by} directed it.` : note(m, ''),
    ],
  },
  {
    id: 'series',
    topic: 'Screen and music',
    where: ofClass('Q5398426 Q117467246 Q1259759 Q581714 Q63952888 Q526877'),
    links: 35,
    fame: 40,
    most: 120,
    date: 'P580',
    more: { on: 'P449' },
    says: /premier|debut|aired|air|broadcast|ran|run|launch|began|first|releas|since|from/i,
    not: /true crime|reality|anime|erotic|adult|remake|spin-?off|prequel|sequel|adaptation of the british/i,
    span: [1940, 2022],
    say: (n, m) => {
      const on = NETWORK[String(m.on)] ?? String(m.on ?? '');
      return [
        `The TV series ${quoted(n)} premieres`,
        /^[A-Z]/.test(on) && !/syndicat/i.test(on) ? `It first aired on ${on}.` : note(m, ''),
      ];
    },
  },
  {
    id: 'album',
    topic: 'Screen and music',
    where: ofClass('Q482994 Q208569'),
    links: 22,
    fame: 20,
    most: 120,
    date: 'P577',
    more: { by: 'P175' },
    says: OUT,
    not: /live|soundtrack|compilation|greatest hits/i,
    span: [1950, 2024],
    say: (n, m) => {
      if (!m.by || / and /i.test(String(m.about ?? '').split(' by ')[1] ?? '')) return null;
      const debut = /debut/i.test(String(m.about));
      return [
        `The album ${quoted(n)} by ${m.by} is released`,
        debut ? `It was the debut album from ${m.by}.` : `It is a studio album by ${m.by}.`,
      ];
    },
  },
  {
    id: 'song',
    topic: 'Screen and music',
    where: [ofClass('Q7366'), ofClass('Q134556')],
    links: 28,
    fame: 25,
    most: 80,
    date: 'P577',
    more: { by: 'P175' },
    says: /releas|record|single|written|song|perform|chart/i,
    span: [1920, 2024],
    say: (n, m) => {
      const d = String(m.about ?? '');
      if (
        !m.by ||
        new RegExp(`${String(m.by).replace(/\W/g, '.')} (and|&|featuring|with) `).test(d)
      )
        return null;
      const w = /written(?: and composed)? by ([^;]+?)(?: with lyrics.*)?$/.exec(
        d.split(';')[0],
      )?.[1];
      return [
        `The song ${quoted(n)} by ${m.by} is released`,
        w && w !== m.by ? `${cap(w)} wrote it.` : `${m.by} recorded it.`,
      ];
    },
  },
  {
    id: 'band',
    topic: 'Screen and music',
    where: ofClass('Q215380 Q5741069 Q9212979 Q2088357 Q216337'),
    links: 55,
    fame: 40,
    most: 60,
    date: 'P571 P2031',
    more: { country: 'P495' },
    says: /form|found|establish|start|creat|began|since/i,
    span: [1950, 2022],
    say: (n, m) => [
      `The band ${n} is formed`,
      m.country ? `The group formed${inC(m)}.` : note(m, ''),
    ],
  },
  person(
    'performer',
    'Screen and music',
    'VALUES ?o { wd:Q177220 wd:Q33999 wd:Q2526255 wd:Q639669 wd:Q2405480 } ?x wdt:P106 ?o.',
    /singer|actor|actress|musician|director|filmmaker|comedian|rapper|guitarist|songwriter|entertainer/i,
    70,
    80,
    80,
  ),
  // ---------- Sport and play ----------
  {
    id: 'videogame',
    topic: 'Sport and play',
    where: ofClass('Q7889'),
    links: 35,
    fame: 30,
    most: 100,
    date: 'P577',
    more: { by: 'P178' },
    titled:
      /^(?!.*(\b([2-9]|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|Part|Stories|Advance)\b|Call of Duty:|Need for Speed:|Grand Theft Auto:))/,
    says: OUT,
    span: [1970, 2024],
    say: (n, m) => [
      `The video game ${quoted(n)} is released`,
      m.by ? `${m.by} developed it.` : note(m, ''),
    ],
  },
  {
    id: 'olympics',
    topic: 'Sport and play',
    where: ofClass('Q135976384 Q137592217'),
    links: 30,
    fame: 5,
    most: 60,
    date: 'P580',
    more: { at: 'P276' },
    say: (n, m) => {
      const at = String(m.at ?? '')
        .replace(/ Olympic Stadium$/, '')
        .replace('-Mont-Blanc', '');
      const kind = /Winter/.test(n) ? 'Winter' : 'Summer';
      // The games named for 2020 were held a year later.
      if (!at || /^2020|Intercalated/.test(n) || /Stadium|Tahoe|Arena|Park/.test(at)) return null;
      return [
        `${at} hosts the ${kind} Olympics`,
        `The ${kind} Games took place in ${at} that year.`,
      ];
    },
  },
  {
    id: 'worldcup',
    topic: 'Sport and play',
    where: '?x wdt:P3450 wd:Q19317.',
    links: 30,
    fame: 5,
    most: 30,
    date: 'P580',
    more: { at: 'P17', won: 'P1346' },
    say: (_n, m) =>
      m.won
        ? [
            `${cap(country(String(m.won).replace(/ (men's )?national.*/i, '')))} wins the FIFA World Cup`,
            m.at ? `The tournament was held${inC({ country: m.at })}.` : '',
          ]
        : null,
  },
  {
    id: 'team',
    topic: 'Sport and play',
    where: ofClass('Q476028 Q13393265 Q13027888 Q17156793 Q4498974 Q15991290 Q623109 Q114608872'),
    links: 40,
    fame: 30,
    most: 70,
    date: 'P571',
    says: /found|establish|form|creat|start|began|first|inaugur|since|launch|origin/i,
    span: [1800, 2022],
    not: /having|section/i,
    say: (n, m) => {
      const d = String(m.about ?? '');
      const us =
        /basketball|baseball|hockey|American football|NFL|NBA|NHL|MLB|National Football League/i.test(
          d,
        ) &&
        /team|franchise/i.test(d) &&
        !/association football|soccer/i.test(d);
      if (us) return [`${The(n)} ${/s$/.test(n) ? 'are' : 'is'} founded`, note(m, '')];
      return [
        `${teamName(n)} ${/Championships|Open|Cup|Marathon|Games|Bowl/.test(n) ? 'is first held' : 'is founded'}`,
        note(m, ''),
      ];
    },
  },
  person(
    'athlete',
    'Sport and play',
    'VALUES ?o { wd:Q937857 wd:Q3665646 wd:Q19204627 wd:Q10833314 wd:Q11338576 wd:Q10871364 wd:Q10841764 wd:Q11513337 wd:Q12299841 wd:Q11303721 wd:Q10843402 wd:Q13141064 } ?x wdt:P106 ?o.',
    /player|footballer|boxer|athlete|driver|swimmer|cricketer|golfer|sprinter|runner|cyclist|chess|skater|gymnast|wrestler/i,
    55,
    60,
    70,
  ),
  // ---------- Disasters ----------
  {
    id: 'storm',
    topic: 'Disasters',
    where: ofClass('Q34439356 Q8092'),
    links: 15,
    fame: 8,
    most: 40,
    date: 'P580 P585',
    titled: /^(Hurricane|Typhoon|Cyclone|Super Typhoon) [A-Z]/,
    span: [1900, 2018],
    say: (n, m) => [`${n} strikes`, note(m, '')],
  },
  {
    id: 'disaster',
    topic: 'Disasters',
    where: ofClass(
      'Q7944 Q8070 Q8068 Q7692360 Q168983 Q3839081 Q906512 Q15725976 Q8065 Q12184 Q44512 Q852190 Q169950',
    ),
    links: 20,
    fame: 10,
    most: 50,
    date: 'P585 P580',
    span: [500, 2015],
    titled:
      /earthquake|eruption|flood|fire|Smog|Black Death|Chernobyl|Hindenburg|Halifax Explosion/i,
    not: /man-made/i,
    say: (n, m) => {
      const verb = /earthquakes|fires|floods|eruptions| and /i.test(n)
        ? 'occur'
        : /Black Death/.test(n)
          ? 'begins'
          : /eruption/i.test(n)
            ? 'begins'
            : 'occurs';
      return [`${The(n)} ${verb}`, note(m, '')];
    },
  },
];

const NETWORK: Record<string, string> = {
  'American Broadcasting Company': 'ABC',
  'Fox Broadcasting Company': 'Fox',
  'British Broadcasting Corporation': 'the BBC',
  BBC: 'the BBC',
};

function warName(s: string) {
  return /^World War|^Operation/.test(s)
    ? s
    : the(s.replace(/^(Unification|Fall) /, (w) => w.toLowerCase()));
}
function orgName(s: string) {
  if (/^(NASA|UNESCO|UNICEF|NATO|OPEC|Interpol|Amnesty|Greenpeace|Oxfam|People)/.test(s)) return s;
  return /^(G\d+|YMCA|YWCA|WWF|WHO)$|Archive|Pact|Army|Movement|Press|Forum|Institution|Cooperation|Brotherhood|Organization|Organisation|Union|Agency|Fund|Bank|Nations|Association|Council|Society|League|Treaty|Cross|Court|Foundation|Administration|Institute|Community|Commonwealth|Programme|Program|Alliance|Commission|Federation|Committee|Area| of /.test(
    s,
  )
    ? The(s)
    : s;
}
function teamName(s: string) {
  return /(League|Association|Championships|Open|Cup|Marathon|Games|Bowl|Series|Derby|Tour)$|^Tour de/.test(
    s,
  )
    ? The(s)
    : s;
}
const credit = (s: string | number) =>
  /Institute|Centre|Center|Laboratory|University/.test(String(s)) ? The(String(s)) : String(s);
const holder = (s: string) => {
  const h = s.replace(/^Department of .* of the /, '');
  return /^(Tate|The )/i.test(h) ? h : the(h);
};
const quoted = (s: string) => `“${s}”`;
const possessive = (s: string) =>
  `${/^Brothers /.test(s) ? 'The ' : ''}${s.endsWith('s') ? `${s}'` : `${s}'s`}`;
function kindOf(m: More, fallback: string) {
  const d = String(m.about ?? '');
  const k =
    /\b(musical|operetta|opera|ballet|novel|novella|play|tragedy|comedy|poem|memoir|autobiography|treatise|children's book|short story|fairy tale|essay|manifesto|fable)\b/i.exec(
      d.split(/ (based|adapted|from|after) /)[0],
    );
  return k ? k[1].toLowerCase() : fallback;
}

/** What players read for a gathered event. */
export function phrase(f: Fact): [string, string] | null {
  const set = EVENTS.find((e) => e.id === f.set);
  const out = set?.say(f.subject, f.more ?? {});
  if (!out?.[1] || out[0].length > 120 || out[1].length > 140) return null;
  if (/https?:|www\.|\S@\S|undefined/.test(out.join(' '))) return null;
  return out;
}
