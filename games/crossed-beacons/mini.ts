import {
  countVotes,
  defineMini,
  type MiniCell,
  type MiniPart,
  type MiniTap,
  miniCouncil,
  miniGrid,
  miniSays,
  miniSquare,
} from 'zolvery';
import {
  BEACONS,
  BONUS,
  CHECK,
  canFake,
  caught,
  FAR,
  FOUND,
  field,
  foundIn,
  MISSES,
  type Reading,
  type Search,
  SIZE,
  searcher,
  sense,
  truths,
  type View,
} from './rules';

const MEANS = [
  'a beacon',
  'a beacon 1 square away',
  'a beacon 2 squares away',
  'no beacon within 2 squares',
];
const WORDS = ['zero', 'one', 'two', 'three'];
const letter = (c: number) => 'ABCDEFG'[c];
const square = (i: number) => `${letter(field.col(i))}${field.row(i) + 1}`;
const EDGES = Array.from({ length: SIZE }, (_, i) => i);
const mark = (r: Reading) => (r === FAR ? '3+' : String(r));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const brief = (x: Search) =>
  `${square(x.cell)} ${x.reading === FOUND ? 'beacon' : mark(x.reading)}`;

export default defineMini<View>({
  accent: 'sand',
  players: 4,
  watch: false,
  view(v, ctx) {
    const { me } = ctx;
    const role = ctx.watching ? null : v.roles[me];
    const jammer = role === 'jammer';
    const { searches } = v;
    const found = foundIn(searches);
    const hidden = v.beacons.filter((b) => !found.includes(b));
    const voted = v.votes.length > 0;
    const exposed = caught(v);
    const left = v.budget - searches.length;
    const last: Search | undefined = searches[searches.length - 1];
    const searching = v.phase === 'search' && !ctx.result;
    const judging = (v.phase === 'talk' || v.phase === 'vote') && !ctx.result;
    const current = searching ? searcher(v) : null;
    const ballot = v.phase === 'vote' && !ctx.watching ? v.ballots[0]?.vote : undefined;
    const knows = v.beacons.length === BEACONS && (v.phase === 'over' || jammer);
    const real = knows ? truths(searches, v.beacons) : null;
    const lieAt = (x: Search, n: number): Reading | null =>
      x.was ?? (real && real[n] !== x.reading ? x.reading : null);
    const lies = searches.flatMap((x, n) =>
      lieAt(x, n) !== null && !x.was ? [`${square(x.cell)} is truly ${mark(real![n])}`] : [],
    );

    const c = miniCouncil(ctx, {
      at: `${v.phase}:${searches.length}`,
      role: role && {
        name: jammer ? 'Jammer' : 'Seeker',
        says: jammer ? 'the Jammer' : 'a Seeker',
        art: jammer ? { name: 'bolt', tone: 'bad' } : { name: 'eye', tone: 'accent' },
        bad: jammer,
        goal: jammer
          ? 'keep a beacon hidden until the searches run out'
          : 'find all four beacons before the searches run out',
        secret: [
          ballot !== undefined && `you voted for {${ballot}}`,
          jammer && `hidden beacons at ${hidden.map(square).join(', ')}`,
          jammer && exposed !== null && 'you were caught, so your readings are now true',
          jammer && lies.length > 0 && `you faked readings: ${lies.slice(-4).join(', ')}`,
        ],
      },
      stats: [
        {
          label: 'Beacons',
          value: found.length,
          of: BEACONS,
          a11y: `${found.length} of ${BEACONS} beacons found`,
        },
        { label: 'Searches', value: left, a11y: `${plural(left, 'search', 'searches')} left` },
      ],
      seat(i) {
        const mine = searches.filter((x) => x.seat === i);
        if (ctx.result) {
          const known = v.roles[i];
          const n = voted ? countVotes(v.votes, i) : 0;
          const fakes = searches.filter((x, k) => x.seat === i && lieAt(x, k) !== null).length;
          return {
            role: known && (known === 'jammer' ? 'Jammer' : 'Seeker'),
            note:
              known === 'jammer'
                ? `faked ${plural(fakes, 'reading')}`
                : `found ${plural(foundIn(mine).length, 'beacon')}`,
            about: [n > 0 && plural(n, 'vote')],
            on: known === 'jammer',
          };
        }
        const checked = v.accused === i && (exposed === i ? 'Jammer, caught' : 'Cleared seeker');
        const did = mine.map(brief).join(', ');
        return {
          role: checked,
          stance: judging ? v.stances[i] : null,
          note: judging && did,
          about: [judging && did && `searched ${did}`],
          past: [!judging && did && `searched ${did}`],
          on: v.speaker === i || current === i,
          done: v.phase === 'vote' && v.done[i] && 'voted',
        };
      },
    });

    const at = new Map(searches.map((x, n) => [x.cell, { x, n }]));
    const sees = c.open && knows;
    const faking = c.acting && searching && canFake(v, me);
    const picked: number | null = faking && field.isCell(c.step) && !at.has(c.step) ? c.step : null;

    const cell = (i: number): MiniCell => {
      const hit = at.get(i);
      if (hit) {
        const { x, n } = hit;
        const lie = x.was ?? (sees ? lieAt(x, n) : null);
        const shown = c.over && real ? real[n] : x.reading;
        // During play only the latest searches show who made them.
        const told = c.record || n >= searches.length - v.roles.length;
        const hush = lie !== null && !x.was && !c.over;
        const words = [
          square(i),
          shown === FOUND ? 'beacon' : `reads ${mark(shown)}`,
          lie !== null && (hush ? `faked, truly ${mark(real![n])}` : `was faked as ${mark(lie)}`),
          told && `by {${x.seat}}`,
        ];
        return {
          ...(shown === FOUND
            ? { art: { name: 'bulb', tone: 'yellow' } }
            : {
                text: mark(shown),
                ...(lie !== null ? { note: mark(hush ? real![n] : lie) } : {}),
              }),
          ...(told ? { tint: x.seat } : { tint: 'quiet' as const }),
          ...(x === last && searching ? { last: true } : {}),
          a11y: {
            label: words.filter(Boolean).join(', '),
            about: [MEANS[shown], c.record && `search ${n + 1}`],
          },
        };
      }
      if (sees && v.beacons.includes(i))
        return {
          art: 'bulb',
          faint: !c.over,
          ...(picked === i ? { tint: 'hold' as const } : {}),
          a11y: `${square(i)}, hidden beacon`,
        };
      return picked === i
        ? { tint: 'hold', a11y: `${square(i)}, chosen` }
        : { a11y: `${square(i)}, empty` };
    };
    const map: MiniPart = {
      id: 'map',
      a11y: 'Map',
      ...miniGrid(SIZE, SIZE, cell, {
        clues: { top: EDGES.map(letter), left: EDGES.map((r) => String(r + 1)) },
      }),
    };

    const standing = `${found.length} of ${BEACONS} beacons found, ${plural(left, 'search', 'searches')} left`;
    const read = searches.map((x, n) => brief(c.over && real ? { ...x, reading: real[n] } : x));
    const readings = [
      read.length > 0 && `readings: ${read.slice(0, 8).join(', ')}`,
      read.length > 8 && `later readings: ${read.slice(8).join(', ')}`,
    ];
    const fixed = searches.flatMap((x) => (x.was ? [`${square(x.cell)} was ${mark(x.was)}`] : []));
    const past = searches
      .slice(-8)
      .map((x) => `{${x.seat}} searched ${square(x.cell)}: ${MEANS[x.reading]}`);

    if (c.over) {
      const j = v.roles.indexOf('jammer');
      const was = j < 0 ? '' : `. ${miniSays(j, 'were', 'was')} the jammer`;
      const end = !v.ending
        ? 'The search stopped early'
        : v.ending === 'found'
          ? `All ${BEACONS} beacons found${was}`
          : `Only ${found.length} of ${BEACONS} beacons found${was}`;
      return c.view({ prompt: end, about: end, facts: readings, board: [map], players: false });
    }

    const latest = !last
      ? 'One of you is the jammer and can fake readings'
      : last.reading === FOUND
        ? `{${last.seat}} found a beacon at ${square(last.cell)}`
        : `{${last.seat}} searched ${square(last.cell)}: ${MEANS[last.reading]}`;

    if (judging) {
      const talking = v.phase === 'talk';
      const step = talking
        ? c.talk({ say: (s) => ['speak', s.stance ? { stance: s.stance } : {}] })
        : c.vote({
            vote: (i) => ['vote', i],
            aliases: ['vote {who}', 'accuse {who}', '{who} is the jammer'],
            prompt: 'Who is the jammer?',
          });
      return c.view({
        ...step,
        prompt: c.acting
          ? step.prompt
          : talking
            ? `{${v.speaker}} is speaking`
            : `Waiting for ${plural(ctx.turn.length, 'player')}`,
        about: `${talking ? 'Discussion' : 'Secret vote'}. ${standing}`,
        news: `${latest}. Catching the jammer earns ${BONUS} extra searches and stops the fakes`,
      });
    }

    const until = CHECK - searches.length;
    let news = latest;
    if (voted && searches.length < CHECK + 2) {
      const who = v.accused === null ? '' : miniSays(v.accused, 'are', 'is');
      news =
        v.accused === null
          ? 'The vote was tied, so nobody was checked'
          : exposed === null
            ? `${who} a seeker. The jammer is still hidden`
            : `${who} the jammer! The table gains ${BONUS} searches${fixed.length ? ' and false readings are fixed' : ''}`;
      if (searches.length > CHECK) news += `. ${latest}`;
    } else if (!voted && until > 0 && until <= 2)
      news += `. Vote in ${plural(until, 'search', 'searches')}`;

    const common = {
      about: standing,
      news,
      facts: [
        ...readings,
        v.accused !== null &&
          (exposed !== null
            ? `{${v.accused}} is the jammer, caught`
            : `{${v.accused}} is a cleared seeker`),
        fixed.length > 0 && `faked before the fix: ${fixed.join(', ')}`,
        'a reading is the distance to the nearest hidden beacon, diagonals included',
      ],
      past,
      board: [map],
      players: false,
    };

    if (picked !== null) {
      const sq = square(picked);
      const truth = sense(picked, hidden);
      const step = c.choose(
        truth === FOUND
          ? [
              {
                label: `Search ${sq}`,
                move: ['search', { cell: picked }],
                icon: 'score',
                aliases: ['search', 'search it', 'find the beacon', 'take it'],
                about: ['finds the hidden beacon'],
              },
            ]
          : MISSES.map((r) => {
              const honest = r === truth;
              const verb = honest ? 'Report' : 'Fake';
              return {
                label: `${verb} ${mark(r)}`,
                says: honest ? `Report the true ${mark(r)} at ${sq}` : `Fake ${mark(r)} at ${sq}`,
                move: ['search', honest ? { cell: picked } : { cell: picked, fake: r }],
                icon: honest ? ('yes' as const) : ('challenge' as const),
                aliases: [
                  String(r),
                  WORDS[r],
                  `report ${r}`,
                  `${verb} ${r}`,
                  honest ? 'tell the truth' : `fake ${WORDS[r]}`,
                  honest ? 'the truth' : `lie with ${r}`,
                ],
                about: [MEANS[r]],
              };
            }),
        {
          label: 'Reading to report',
          cols: 3,
          look: 'chips',
          prompt:
            truth === FOUND
              ? `Find the beacon at ${sq}?`
              : `${sq} truly reads ${mark(truth)}. Report it, or fake it?`,
        },
      );
      const back: MiniTap = {
        to: 'menu',
        label: 'Choose another square',
        draft: c.draft(null),
        a11y: {
          label: 'Choose another square',
          icon: 'undo',
          aliases: ['another square', 'change square', 'go back', 'undo'],
        },
      };
      return c.view({ ...common, ...step, moves: [...step.moves, back], secret: true });
    }

    const moves: MiniTap[] = [];
    if (c.acting)
      for (const i of field.cells) {
        if (at.has(i)) continue;
        const sq = square(i);
        const truth = faking ? sense(i, hidden) : null;
        moves.push({
          to: `map:${i}`,
          ...(faking ? { draft: c.draft(i) } : { move: ['search', { cell: i }] }),
          a11y: {
            label: `Search ${sq}`,
            icon: 'choose',
            aliases: miniSquare(sq),
            about: [
              truth !== null && (truth === FOUND ? 'hidden beacon' : `truly reads ${mark(truth)}`),
            ],
          },
        });
      }
    return c.view({
      ...common,
      prompt: c.acting ? 'Choose a square to search' : `{${current}} is searching`,
      moves,
      secret: true,
      covered: 'Show your role to search',
    });
  },
});
