import {
  BINARY,
  countLots,
  defineMini,
  type MiniChoice,
  type MiniMark,
  type MiniPlace,
  miniChain,
  miniPlaces,
  miniRace,
  type Race,
} from 'zolvery';
import { choices, DICE, type Field, HOME, held, indexOf, landing, OFF, type Stack } from './road';

interface Last {
  seat: number;
  from: number;
  to: number;
  foes: number;
  friends: number;
}

interface State extends Race, Field {
  last: Last | null;
  moves: number;
}

// The road winds up from the player's home at the bottom left, counted from their side.
const STOPS = Array.from({ length: OFF + 1 }, (_, k) => k);
const AT = STOPS.map((k): [number, number] => {
  const row = Math.floor(k / 4);
  return [row % 2 ? 3 - (k % 4) : k % 4, 2 - row];
});
const ROAD = miniPlaces(4, 3, AT);
const LINKS = miniChain(STOPS);
const way = (k: number): MiniMark => {
  const x = AT[k + 1][0] - AT[k][0];
  return x > 0 ? 'right' : x < 0 ? 'left' : 'up';
};

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const whose = (seat: number) => `{${seat}'s}`;

function news(l: Last | null): string {
  if (!l) return '';
  const who = `{${l.seat}}`;
  if (l.to === OFF) {
    if (l.foes) return `${who} carried off ${many(l.foes, 'prisoner')}.`;
    return l.friends ? `${who} freed ${many(l.friends, 'piece')}.` : '';
  }
  if (!l.foes) return '';
  return l.friends
    ? `${who} captured ${l.foes} and rescued ${l.friends}.`
    : `${who} captured ${many(l.foes, 'piece')}.`;
}

const load = (t: Stack) => [
  t.foes > 0 && `holding ${many(t.foes, 'prisoner')}`,
  t.friends > 0 && `carrying ${many(t.friends, 'rescued piece')}`,
];

export default defineMini<State>({
  preview: false,
  scored: true,
  accent: 'sand',
  things: {
    home: { label: 'home', aliases: ['base', 'start', 'camp'] },
    capture: {
      about: ['the prisoner travels under your piece'],
      aliases: ['capture', 'take prisoner', 'jump on'],
      icon: 'attack',
    },
    rescue: {
      about: ['the whole stack goes under your piece'],
      aliases: ['rescue', 'free my piece', 'capture', 'save'],
      icon: 'attack',
    },
    off: {
      about: ['your pieces in the stack return home'],
      aliases: ['leave the road', 'go off the end', 'carry off', 'bear off'],
      icon: 'score',
    },
  },
  view(s, ctx) {
    const { me } = ctx;
    const { last } = s;
    const them = 1 - me;
    const stop = (seat: number, at: number) => (seat === me ? at : OFF - at);
    const was =
      last && !ctx.result
        ? last.to === OFF
          ? stop(last.seat, HOME)
          : stop(last.seat, last.to)
        : -1;

    const by = countLots(s.dice);
    const open = ctx.myTurn ? choices(s, me, by) : [];
    const ends = open.map((from) => landing(s, me, from, by));
    const cells = STOPS.map((k): MiniPlace => {
      if (k === HOME || k === OFF) {
        const seat = k === HOME ? me : them;
        const n = s.home[seat];
        return {
          bare: true,
          last: was === k,
          ...(n ? { piece: { seat }, count: n } : { piece: { mark: 'flag' }, faint: true }),
          a11y: {
            label: `${whose(seat)} home, ${n} waiting`,
            thing: k === HOME ? 'home' : undefined,
            about: [k === OFF && 'you leave the road here'],
          },
        };
      }
      const t = s.road[indexOf(me, k)];
      if (!t)
        return ends.includes(k)
          ? { a11y: `Space ${k}` }
          : { last: was === k, piece: { mark: way(k) }, faint: true, a11y: `Space ${k}` };
      const size = 1 + t.foes + t.friends;
      return {
        last: was === k,
        piece: { seat: t.seat },
        count: size,
        a11y: {
          label: `Space ${k}, ${whose(t.seat)} ${size > 1 ? 'stack' : 'piece'}`,
          about: load(t),
          value: size,
        },
      };
    });

    const leaving = ends.filter((to) => to === OFF).length;
    const small = ctx.room === 'watch';
    const items: MiniChoice[] = [];
    const moves = open.map((from, k) => {
      const to = landing(s, me, from, by);
      const mine = from === HOME ? null : s.road[indexOf(me, from)];
      const under = to === OFF ? null : s.road[indexOf(me, to)];
      const what = `${mine && mine.foes + mine.friends ? 'stack' : 'piece'} on ${from}`;
      const go = from === HOME ? `Enter on ${to}` : `Move ${what} to ${to}`;
      if (small)
        items.push({
          label: `${from === HOME ? 'Enter' : from} to ${to === OFF ? 'end' : to}`,
          mark: under ? 'cross' : to === OFF ? 'flag' : undefined,
        });
      const label =
        to === OFF
          ? `Move ${what} off the road`
          : under
            ? `${go} and ${under.foes ? 'rescue' : 'capture'}`
            : go;
      return {
        // Several pieces can leave by the same end, so those are tapped where they stand.
        to: small ? `go:${k}` : to === OFF && leaving > 1 ? from : to,
        move: ['move', from] as [string, number],
        step: from,
        enters: from === HOME,
        hits: !!under,
        a11y: {
          label,
          thing: to === OFF ? 'off' : under ? (under.foes ? 'rescue' : 'capture') : undefined,
          about: under
            ? [`captures ${1 + under.friends}`, under.foes > 0 && `rescues ${under.foes}`]
            : to === OFF && mine
              ? [
                  mine.foes > 0 && `carries off ${many(mine.foes, 'prisoner')} for good`,
                  mine.friends > 0 && `frees ${many(mine.friends, 'piece')}`,
                ]
              : [mine && mine.foes > 0 && `carrying ${many(mine.foes, 'prisoner')}`],
          value: under
            ? 1 + under.friends + under.foes
            : to === OFF && mine?.foes
              ? mine.foes
              : undefined,
        },
      };
    });

    const told = news(last);
    const race = miniRace(s, ctx, {
      faces: BINARY,
      most: DICE,
      total: countLots,
      moves,
      lead: told,
    });
    const caught = [held(s, me), held(s, them)];
    return {
      ...race,
      prompt: ctx.result ? undefined : race.prompt || told,
      parts: small
        ? items.length
          ? [{ id: 'go', a11y: 'Moves', choices: { items, cols: 1 } }]
          : race.parts
        : [
            {
              a11y: 'Road',
              track: { places: ROAD, cells, links: LINKS, upright: true },
            },
            ...race.parts,
          ],
      a11y: {
        label: `${told} You have ${s.home[me]} at home, {${them}} has ${s.home[them]}.`.trim(),
        about: [
          (caught[0] > 0 || caught[1] > 0) &&
            `held under other pieces: ${caught[0]} of yours, ${caught[1]} of theirs`,
          (s.taken[me] > 0 || s.taken[them] > 0) &&
            `carried off for good: ${s.taken[me]} by you, ${s.taken[them]} by them`,
          !ctx.result && 'capture every enemy piece to win',
        ],
      },
    };
  },
});
