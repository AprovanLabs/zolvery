import {
  defineMini,
  type MiniFace,
  type MiniMark,
  type MiniPart,
  type MiniShape,
  type MiniTap,
  miniCouncil,
  miniSays,
  miniWho,
} from 'zolvery';
import {
  CURRENTS,
  type Current,
  chances,
  isMouth,
  type Leg,
  lean,
  mouthAt,
  other,
  pilots,
  sideOf,
  tableFor,
  type View,
} from './rules';

const NAME: Record<Current, string> = { left: 'Left', right: 'Right', drift: 'Drift' };
const MARK: Record<Current, MiniMark> = { left: 'left', right: 'right', drift: 'down' };
const WAY = ['left', 'right'];

export default defineMini<View>({
  preview: false,
  accent: 'sea',
  players: 4,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const r = v.river;
    const odds = chances(r);
    const t = tableFor(v.seats);
    const last: Leg | undefined = v.legs[v.legs.length - 1];
    const phase = v.phase;
    const talking = phase === 'talk' && !!last;
    const role = ctx.watching ? null : v.roles[me];
    const bad = role === 'smuggler';
    const mate = bad ? v.roles.findIndex((x, i) => x === 'smuggler' && i !== me) : -1;

    const leanOf = (at: number, side: number) => lean(r, odds, at, side);
    const toward = (at: number, side: number) => {
      const l = leanOf(at, side);
      if (!l) return '';
      if (isMouth(r, r.forks[at].down[side])) return l === 'rafter' ? 'home' : 'into the cove';
      return l === 'rafter' ? 'toward home' : 'toward the cove';
    };
    const goes = (at: number, card: Current) => {
      const side = sideOf(r, at, card);
      const to = toward(at, side);
      return `goes ${WAY[side]}${to ? `, ${to}` : ''}`;
    };
    const told = (l: Leg) => {
      const side = sideOf(r, l.from, l.card);
      const to = toward(l.from, side);
      const verb = l.card === 'drift' ? 'drifted' : 'steered';
      return `{${l.pilot}} ${verb} ${WAY[side]}${to ? `, ${to}` : ''}`;
    };
    const claims = (l: Leg) => {
      const a = l.pilotSaid;
      const b = l.captainSaid;
      if (a && b && a === b) return `both say the other card was ${NAME[a]}`;
      if (a && b)
        return `${miniSays(l.pilot, 'say')} the other card was ${NAME[a]}, ${miniSays(l.captain, 'say')} ${NAME[b]}`;
      if (a) return `${miniSays(l.pilot, 'say')} the other card was ${NAME[a]}`;
      if (b) return `${miniSays(l.captain, 'say')} the other card was ${NAME[b]}`;
      return false;
    };

    const captain = talking ? last.captain : v.captain;
    const pilot = talking ? last.pilot : v.pilot;
    const pool = phase === 'pick' ? pilots(v) : [];
    const truth = talking ? other(last) : null;

    const c = miniCouncil(ctx, {
      role: role && {
        name: bad ? 'Smuggler' : 'Rafter',
        art: bad ? { name: 'chest', tone: 'bad' } : { name: 'boat', tone: 'accent' },
        bad,
        goal: bad
          ? `steer the raft into the cove${mate >= 0 ? `. {${mate}} is with you` : ''}`
          : 'bring the raft home',
        secret: truth && `the other card was ${NAME[truth]}`,
      },
      stats: isMouth(r, v.at)
        ? []
        : [0, 1].map((side) => {
            const l = leanOf(v.at, side);
            const to = !l ? 'Either' : l === 'rafter' ? 'Home' : 'Cove';
            return {
              label: side ? 'Right' : 'Left',
              value: to,
              a11y: `${WAY[side]} ${l ? `goes ${toward(v.at, side)}` : 'is even'}`,
            };
          }),
      seat(i, { open, over }) {
        const known = v.roles[i];
        const past = v.legs
          .filter((l) => l.pilot === i || l.captain === i)
          .slice(-2)
          .map((l) => {
            const rest = over || open ? other(l) : null;
            return `${told(l)} with {${l.captain}} as captain${rest ? `, other card ${NAME[rest]}` : ''}`;
          });
        if (over)
          return {
            role: known && (known === 'smuggler' ? 'Smuggler' : 'Rafter'),
            on: known === 'smuggler',
            past,
          };
        const said =
          last && (talking || phase === 'pick')
            ? i === last.pilot
              ? last.pilotSaid
              : i === last.captain
                ? last.captainSaid
                : null
            : null;
        const rests = phase === 'pick' && i !== v.captain && !pool.includes(i);
        const job = i === captain ? 'Captain' : i === pilot ? 'Pilot' : '';
        return {
          secret: i === mate && 'Smuggler',
          tag: rests ? 'Resting' : job,
          note: [job.toLowerCase(), said && `said ${NAME[said]}`, rests && 'resting']
            .filter(Boolean)
            .join(', '),
          on: i === captain,
          past,
        };
      },
    });

    // The river, flowing down.
    const W = 300;
    const H = 170;
    const px = (x: number) => Math.round(30 + x * 2.4);
    const py = (row: number) => Math.round(12 + (row / Math.max(1, r.length)) * 120);
    const ahead = new Set([v.at]);
    r.forks.forEach((f, i) => {
      if (ahead.has(i)) for (const d of f.down) ahead.add(d);
    });
    const shapes: MiniShape[] = [];
    r.forks.forEach((f, i) => {
      f.down.forEach((d, side) => {
        const g = r.forks[d];
        const path = [px(f.x), py(f.row)];
        path.push(px(g.x), py(g.row));
        const took = v.legs.some((l) => l.from === i && l.to === d);
        const l = i === v.at ? leanOf(i, side) : null;
        shapes.push({
          path,
          width: r.flow[i] === side ? 5 : 2.5,
          line: took
            ? 'ink'
            : l === 'rafter'
              ? 'good'
              : l === 'smuggler'
                ? 'bad'
                : ahead.has(i)
                  ? 'accent'
                  : 'faint',
        });
      });
    });
    for (const side of [0, 1]) {
      const f = r.forks[mouthAt(r, side)];
      const home = side === r.home;
      const x = Math.max(40, Math.min(W - 40, px(f.x)));
      shapes.push({
        text: home ? 'Home' : 'Cove',
        at: [x, 158],
        size: 15,
        fill: home ? 'good' : 'bad',
      });
    }
    const here = r.forks[v.at];
    shapes.push({ art: 'boat', at: [px(here.x), py(here.row)], size: 26 });
    const map: MiniPart = {
      id: 'river',
      optional: true,
      a11y: `River. Home is on the ${WAY[r.home]} and the cove on the ${WAY[1 - r.home]}`,
      scene: { width: W, height: H, shapes },
    };

    if (c.over) {
      const hid = v.roles.flatMap((x, i) => (x === 'smuggler' ? [i] : []));
      const was =
        hid.length > 1
          ? `${miniWho(hid)} were the smugglers`
          : hid.length
            ? `${miniSays(hid[0], 'were', 'was')} the smuggler`
            : '';
      const news = !v.winner
        ? 'The trip stopped early'
        : `${v.winner === 'rafter' ? 'The raft made it home' : 'The raft landed in the cove'}. ${was}`;
      return c.view({ prompt: was || news, about: news });
    }

    const branch = (side: number) => {
      const to = toward(v.at, side);
      return `${WAY[side]} ${to ? `goes ${to}` : 'is even'}`;
    };
    const fork = `${branch(0)}, ${branch(1)}, the strong current goes ${WAY[r.flow[v.at]]}`;
    const news = last
      ? told(last)
      : t.smugglers === 1
        ? 'One of you is secretly a smuggler'
        : 'Two of you are secretly smugglers';
    const common = {
      about: `Fork ${talking ? v.legs.length : v.legs.length + 1}`,
      news,
      facts: [
        last && claims(last),
        last && `{${last.captain}} {${last.captain}:were|was} captain`,
        fork,
      ],
    };
    const face = (card: Current, at: number): MiniFace => {
      const l = leanOf(at, sideOf(r, at, card));
      return {
        label: NAME[card],
        mark: MARK[card],
        sub: !l ? 'Either' : l === 'rafter' ? 'Home' : 'Cove',
        a11y: `${NAME[card]}, ${goes(at, card)}`,
      };
    };

    if (phase === 'pick') {
      const step = c.vote({
        vote: (i) => ['pick', i],
        can: (i) => pool.includes(i),
        does: 'Choose {who} to pilot',
        aliases: ['pick {who}', 'let {who} pilot', '{who} pilots', 'choose {who}'],
        prompt: 'You are captain. Choose a pilot',
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : `${miniSays(v.captain, 'are', 'is')} choosing a pilot`,
        board: [map],
      });
    }

    if (talking) {
      const step = c.talk({
        stances: false,
        prompt: 'What was the other card?',
        cols: 2,
        claims: CURRENTS.map((card) => ({
          is: card,
          label: NAME[card],
          says: `Say the other card was ${NAME[card]}`,
          about: [
            `that card ${goes(last.from, card).replace('goes', 'would have gone')}`,
            c.open && truth === card && 'the truth',
          ],
          aliases: [NAME[card], `it was ${card}`, `the other card was ${card}`, `say ${card}`],
        })),
        say: (s) => ['speak', s.claim ? { card: s.claim } : {}],
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : `${miniSays(v.speaker, 'are', 'is')} explaining the turn`,
        board: [map],
        players: !c.acting,
      });
    }

    const dropping = phase === 'discard';
    const shown = v.hand.length > 0 && c.open && !ctx.watching;
    const cards: MiniFace[] = shown
      ? v.hand.map((card) => face(card, v.at))
      : Array.from({ length: dropping ? 3 : 2 }, () => ({ back: true }));
    const moves: MiniTap[] = c.acting
      ? v.hand.flatMap((card, i) => {
          // Alike cards do the same.
          if (v.hand.indexOf(card) !== i) return [];
          const rest = v.hand.filter((_, j) => j !== i).map((x) => NAME[x]);
          const side = sideOf(r, v.at, card);
          return [
            {
              to: `hand:${i}`,
              move: [dropping ? 'discard' : 'steer', i],
              a11y: dropping
                ? {
                    label: `Throw away ${NAME[card]}`,
                    icon: 'discard' as const,
                    aliases: [`discard ${card}`, `drop ${card}`, card, `get rid of ${card}`],
                    about: [
                      `passes ${rest.join(' and ')} to {${v.pilot}}`,
                      `that card ${goes(v.at, card)}`,
                    ],
                  }
                : {
                    label: `Steer with ${NAME[card]}`,
                    icon: side ? ('right' as const) : ('left' as const),
                    aliases: [card, `play ${card}`, `steer ${card}`, `go ${card}`],
                    about: [goes(v.at, card)],
                  },
            },
          ];
        })
      : [];
    return c.view({
      ...common,
      prompt: c.acting
        ? dropping
          ? `Throw away one card. {${v.pilot}} gets the other two`
          : 'Play one card to steer the raft'
        : dropping
          ? `${miniSays(v.captain, 'are', 'is')} looking at three cards`
          : `${miniSays(v.pilot, 'are', 'is')} steering`,
      secret: true,
      covered: 'Show your role to see your cards',
      board: [map],
      players: false,
      parts: [
        {
          a11y: !shown ? 'Hidden cards' : c.acting ? 'Your cards' : 'The two cards you passed',
          hand: { cards, most: 3 },
        },
      ],
      moves,
    });
  },
});
