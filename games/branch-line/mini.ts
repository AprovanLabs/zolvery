import {
  defineMini,
  type MiniCell,
  type MiniPart,
  type MiniTap,
  miniCouncil,
  miniGrid,
  miniSays,
} from 'zolvery';
import {
  ends,
  gap,
  HILL,
  joinsOf,
  netOf,
  type Played,
  reach,
  reached,
  STOP,
  spots,
  TRACK,
  type View,
} from './rules';

const letter = (seat: number) => 'ABCDEF'[seat];
const SOUNDS = ['ay', 'bee', 'see', 'dee', 'ee', 'eff'];

export default defineMini<View>({
  accent: 'stone',
  players: 4,
  watch: false,
  view(v, ctx) {
    const { me } = ctx;
    const n = netOf(v);
    const r = reach(n);
    const role = ctx.watching ? null : v.roles[me];
    const rival = role === 'rival';
    const claiming = v.phase === 'claim' && !ctx.result;
    const talking = v.phase === 'talk' && !ctx.result;
    const away = v.stations.map((c) => gap(n, r, c));
    const needed = v.roles.length - 1;
    const where = (i: number) => `row ${Math.floor(i / v.size) + 1}, column ${(i % v.size) + 1}`;
    const whose = (i: number, p: Played) =>
      i === p.seat ? (i === me ? 'your own' : 'their own') : `{${i}'s}`;

    let secret = '';
    if (role === 'builder') {
      const k = v.needed.findIndex((x, i) => x !== null && i !== v.mine);
      if (k < 0) secret = `your station is ${letter(me)}`;
      else if (claiming)
        secret = `you checked the station in ${where(v.stations[k])}: ${v.needed[k] ? 'needed' : 'not needed'}`;
      else secret = `{${v.claims.indexOf(k)}'s} station is ${v.needed[k] ? 'needed' : 'false'}`;
    }
    if (rival) secret = `your station, ${letter(me)}, is the false one`;

    const c = miniCouncil(ctx, {
      role: role && {
        name: rival ? 'Rival' : 'Builder',
        says: rival ? 'the Rival' : 'a Builder',
        art: rival ? { name: 'arrow', tone: 'bad' } : { name: 'house', tone: 'accent' },
        bad: rival,
        goal: rival ? 'run the builders out of track' : `reach all ${needed} needed stations`,
        secret,
      },
      stats: [{ label: 'Track', value: v.left, a11y: `${v.left} track left` }],
      seat(i, { over }) {
        const k = claiming ? null : v.claims[i];
        const yes = k === null ? null : v.needed[k];
        const far = k === null ? '' : away[k] === 0 ? 'reached' : `${away[k]} away`;
        if (over) {
          const known = v.roles[i];
          return {
            role: known && (known === 'rival' ? 'Rival' : 'Builder'),
            note: k !== null && (away[k] === 0 ? 'reached' : `${away[k]} short`),
            on: known === 'rival',
          };
        }
        return {
          tag: claiming ? undefined : `Station ${letter(i)}`,
          secret: i !== me && !rival && yes !== null && (yes ? 'Needed' : 'False'),
          stance: v.stances[i],
          note:
            !claiming &&
            `station ${letter(i)}${talking && v.done[i] && !v.stances[i] ? ', kept quiet' : ''}`,
          about: [k !== null && `station ${letter(i)} is ${far}, in ${where(v.stations[k])}`],
          on: !claiming && v.turn === i,
          done: claiming && v.done[i] && 'ready',
        };
      },
    });

    const owner = v.stations.map((_, k) =>
      v.phase === 'claim' ? (k === v.mine && role && c.open ? me : -1) : v.claims.indexOf(k),
    );
    const known = (k: number) => (c.open ? v.needed[k] : null);
    const last: Played | undefined = v.plays[v.plays.length - 1];
    // During play only the latest lap shows who laid what.
    const recent = new Set(v.plays.slice(-v.roles.length).map((p) => p.cell));
    const joins = joinsOf(v, v.plays);

    const cell = (i: number): MiniCell | null => {
      const g = n.ground[i];
      const isLast = last?.cell === i || undefined;
      if (g === HILL) return { art: 'mountain', a11y: `${where(i)}, hill` };
      if (i === v.depot) return { piece: { tone: 'dark' }, a11y: `${where(i)}, depot` };
      if (g === STOP) {
        const k = v.stations.indexOf(i);
        const who = owner[k];
        const yes = known(k);
        const marked = yes !== null && (c.over || !rival || !yes);
        const on = reached(n, i);
        return {
          piece: who < 0 ? { tone: 'light', shape: 'diamond' } : { seat: who, label: letter(who) },
          ...(marked ? { tint: yes ? 'good' : 'bad' } : {}),
          ...(on ? { won: true } : {}),
          a11y: {
            label: `${where(i)}, ${who < 0 ? 'station' : `station ${letter(who)}`}${marked ? (yes ? ', needed' : ', not needed') : ''}`,
            about: [
              who >= 0 && `{${who}'s} station`,
              yes !== null && (yes ? 'needed' : 'not needed'),
              v.phase !== 'claim' && (on ? 'reached' : `${away[k]} away`),
            ],
          },
        };
      }
      if (g === TRACK) {
        const who = v.track[i];
        const told = c.record || recent.has(i);
        return {
          piece: told ? { seat: who, shape: 'square' } : { tone: 'dark', shape: 'square' },
          ...(isLast ? { last: true } : {}),
          a11y: `${where(i)}, ${told ? `{${who}'s} track` : 'track'}`,
        };
      }
      return isLast ? { last: true } : null;
    };
    const map: MiniPart = {
      id: 'map',
      a11y: 'Map',
      ...miniGrid(v.size, v.size, cell, { marks: true }),
    };

    if (c.over) {
      const hid = v.roles.indexOf('rival');
      const was = `${miniSays(hid, 'were', 'was')} the rival`;
      const end = !v.winner
        ? 'The game ended early'
        : `${v.winner === 'builders' ? 'Every needed station is on the line' : 'The track ran out'}. ${was}`;
      return c.view({ prompt: v.winner ? was : end, about: end, board: [map], players: false });
    }

    const stations = v.roles.map((_, i) => {
      const k = v.claims[i];
      return k === null ? '' : `${letter(i)} ${away[k] === 0 ? 'reached' : away[k]}`;
    });
    const distances = !claiming && `track still needed: ${stations.join(', ')}`;
    const places = v.roles.map((_, i) => {
      const k = v.claims[i];
      return k === null ? '' : `${letter(i)} in ${where(v.stations[k])}`;
    });
    const mapFacts = [
      distances,
      `stations: ${places.slice(0, 3).join('; ')}`,
      places.length > 3 && `stations: ${places.slice(3).join('; ')}`,
    ];

    if (claiming) {
      const step = c.choose(
        [
          {
            label: `Mark station ${letter(me)}`,
            move: ['claim', v.mine],
            main: true,
            icon: 'place',
            aliases: [
              'mark my station',
              'mark your station',
              'mark station',
              'mark it',
              `mark ${letter(me)}`,
            ],
            about: [v.mine >= 0 && `in ${where(v.stations[v.mine])}`],
          },
        ],
        { label: 'Your station', prompt: 'Mark your station' },
      );
      return c.view({
        ...step,
        prompt: c.acting ? step.prompt : 'Waiting for the others',
        about: 'Marking stations',
        news: `One of you is secretly the rival. ${needed} stations are needed`,
        secret: true,
        covered: 'Show your role to mark your station',
        board: [map],
        players: false,
      });
    }

    if (talking) {
      const step = c.talk({
        say: (s) => ['speak', s.stance ? { stance: s.stance } : {}],
        aliases: (i, kind) => [`${kind} station ${letter(i)}`, `${kind} station ${SOUNDS[i]}`],
      });
      return c.view({
        ...step,
        prompt: c.acting ? step.prompt : `{${v.turn}} is speaking`,
        about: `Discussion. ${v.left} track to lay`,
        news: 'One station is false, and track is too short for all',
        facts: mapFacts,
      });
    }

    let news = v.talk ? 'Time to build' : 'One marked station is false. Talk it over as you build';
    if (last) {
      const hit = v.stations.findIndex((s) => joins.get(s) === last.cell);
      news =
        last.from >= 0
          ? `{${last.seat}} lifted ${whose(last.from, last)} track`
          : hit >= 0
            ? `{${last.seat}} reached ${whose(owner[hit], last)} station`
            : `{${last.seat}} laid track in ${where(last.cell)}`;
    }

    const moves: MiniTap[] = [];
    if (c.acting) {
      const open = spots(n);
      const ways = open.map((i) => {
        const track = v.track.slice();
        track[i] = me;
        const m = netOf({ ...v, track });
        const q = reach(m);
        return v.stations
          .map((s, k) => ({ k, now: gap(m, q, s) }))
          .filter((x) => x.now < away[x.k]);
      });
      // A station names a move only where one move alone leads there.
      const leads = (k: number) => ways.filter((w) => w.some((x) => x.k === k)).length;
      open.forEach((i, j) => {
        const w = ways[j];
        const hits = w.filter((x) => x.now === 0).map((x) => letter(owner[x.k]));
        const closer = w.filter((x) => x.now > 0).sort((a, b) => a.now - b.now);
        moves.push({
          to: `map:${i}`,
          move: ['lay', i],
          a11y: {
            label: `Lay track at ${where(i)}`,
            icon: 'build',
            about: [
              hits.length > 0 && `reaches station ${hits.join(' and ')}`,
              closer.length > 0 &&
                `closer to ${closer
                  .slice(0, 4)
                  .map((x) => `${letter(owner[x.k])} (${x.now} away)`)
                  .join(', ')}`,
            ],
            aliases: w
              .filter((x) => leads(x.k) === 1)
              .slice(0, 2)
              .flatMap((x) => {
                const o = owner[x.k];
                return [
                  `build toward station ${letter(o)}`,
                  `build toward ${o === me ? 'my' : `{${o}'s}`} station`,
                ];
              }),
          },
        });
      });
      if (!v.lifted[me])
        for (const i of ends(v, v.plays))
          moves.push({
            to: `map:${i}`,
            move: ['lift', i],
            confirm: true,
            label: 'Lift track',
            ask: 'Lift this track?',
            unmarked: true,
            a11y: {
              label: `Lift track at ${where(i)}`,
              icon: 'discard',
              caution: 'You can lift track only once a game',
              about: ['returns the piece to the supply'],
            },
          });
    }
    return c.view({
      prompt: `${c.acting ? 'Lay one piece of track' : `{${v.turn}} is building`}. ${v.left} left`,
      about: `${v.left} track left`,
      news,
      facts: [...mapFacts, c.acting && !v.lifted[me] && 'you may lift one dead end once this game'],
      board: [map],
      players: false,
      sides: v.roles.map((_, seat) => ({ seat, label: letter(seat) })),
      moves,
    });
  },
});
