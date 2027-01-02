import {
  countVotes,
  defineMini,
  type MiniArt,
  type MiniPart,
  type MiniPlace,
  type MiniTap,
  miniCouncil,
  miniSays,
  miniWho,
} from 'zolvery';
import { isleOf } from './island';
import { type Assault, repulsed, tableFor, taken, type View } from './rules';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const inIt = (a: Assault, i: number) => a.seat === i || a.ally === i;
const field = (c: number) => `field ${c + 1}`;
const fields = (l: number[]) =>
  `${l.length === 1 ? 'field' : 'fields'} ${l.map((c) => c + 1).join(', ')}`;

export default defineMini<View>({
  accent: 'sky',
  players: 4,
  watch: false,
  view(v, ctx) {
    const { me } = ctx;
    const t = tableFor(v.seats);
    const { hex, isShore, cutOff, targets } = isleOf(v.coast);
    const role = ctx.watching ? null : v.roles[me];
    const raider = role === 'raider';
    const { assaults, land } = v;
    const held = taken(land);
    const fails = repulsed(assaults);
    const last: Assault | undefined = assaults[assaults.length - 1];
    const war = (v.phase === 'lead' || v.phase === 'join') && !ctx.result;
    const traitor = t.raiders === 1 ? 'the raider' : 'a raider';
    const mates = v.roles.flatMap((r, i) => (r === 'raider' && i !== me ? [i] : []));
    const ballot = v.phase === 'vote' && !ctx.watching ? v.votes[me] : null;
    const pair = (a: number, b: number) => (b === me ? `{${b}} and {${a}}` : `{${a}} and {${b}}`);
    const told = (a: Assault) =>
      a.won
        ? `${pair(a.seat, a.ally)} took ${field(a.cell)}${a.cut.length ? ` and cut off ${a.cut.length} more` : ''}`
        : `${pair(a.seat, a.ally)} were driven back from ${field(a.cell)}`;
    const tally = (i: number) => {
      const all = assaults.filter((a) => inIt(a, i));
      const won = all.filter((a) => a.won).length;
      return all.length ? `${won} won, ${all.length - won} lost` : 'no assaults';
    };
    const known = (c: number) => {
      const won = assaults.some((a) => a.won && a.cell === c);
      return !won && (ctx.result || !land[c]) ? v.forts[c] : null;
    };
    const forts = hex.cells.filter((c) => known(c) === true);
    const clear = raider ? [] : hex.cells.filter((c) => known(c) === false);
    const betrayed = assaults.filter((a) => a.betrayed.includes(me)).map((a) => a.cell);

    const c = miniCouncil(ctx, {
      at: `${v.phase}:${assaults.length}`,
      role: role && {
        name: raider ? 'Raider' : 'Warden',
        says: raider ? 'a Raider' : 'a Warden',
        art: raider ? { name: 'sword', tone: 'bad' } : { name: 'shield', tone: 'accent' },
        bad: raider,
        goal: raider
          ? `hold the wardens under ${t.foothold} fields, or escape the final vote`
          : `take ${t.foothold} fields and catch ${traitor} in the final vote, or take ${t.conquest}`,
        secret: [
          ballot !== null && `you voted for {${ballot}}`,
          mates.length > 0 && `${miniWho(mates)} is a raider with you`,
          (forts.length > 0 || clear.length > 0) &&
            [
              forts.length > 0 && `forts on ${fields(forts)}`,
              clear.length > 0 && `${fields(clear)} clear`,
            ]
              .filter(Boolean)
              .join(', '),
          war && betrayed.length > 0 && `you betrayed assaults on ${fields(betrayed.slice(-5))}`,
        ],
      },
      stats: [
        {
          label: 'Fields',
          value: held,
          of: t.conquest,
          a11y: `${plural(held, 'field')} taken`,
        },
        ...(war
          ? [
              {
                label: 'Assault',
                value: assaults.length + 1,
                of: t.turns,
                a11y: `Assault ${assaults.length + 1} of ${t.turns}`,
              },
            ]
          : []),
      ],
      seat(i, { over }) {
        const r = v.roles[i];
        if (over) {
          const n = countVotes(v.votes, i);
          const lies = assaults.filter((a) => a.betrayed.includes(i)).length;
          return {
            role: r && (r === 'raider' ? 'Raider' : 'Warden'),
            note: r === 'raider' ? `betrayed ${lies}` : tally(i),
            about: [n > 0 && plural(n, 'vote')],
            on: r === 'raider',
          };
        }
        const secret = i !== me && r === 'raider' && 'Raider';
        if (war) {
          const fought = last && inIt(last, i) && v.phase === 'lead' && v.turn !== i;
          return {
            secret,
            note:
              v.turn === i
                ? 'leads'
                : v.phase === 'join' && v.ally === i
                  ? 'joins'
                  : fought && (last.won ? 'won last' : 'lost last'),
            past: [tally(i)],
            on: v.turn === i || (v.phase === 'join' && v.ally === i),
          };
        }
        return {
          secret,
          stance: v.said[i],
          note: tally(i),
          on: v.phase === 'talk' && v.turn === i,
          done: v.phase === 'vote' && v.acted[i] && 'voted',
        };
      },
    });

    const open = war && v.phase === 'lead' ? targets(land) : [];
    const aimed: number | null =
      v.phase === 'lead' && c.acting && open.includes(c.step) ? c.step : null;
    const target = aimed ?? (war && v.phase === 'join' ? v.target : null);
    const cuts = target === null ? [] : cutOff(land, target);

    const xs = hex.cells.map((i) => hex.col(i) + hex.row(i) / 2);
    const ys = hex.cells.map((i) => hex.row(i) * 0.87);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const round = (n: number) => Math.round(n * 100) / 100;

    /** What this player may say of a field. */
    const notes = (i: number) => {
      const k = c.open ? known(i) : null;
      const lied = c.open && assaults.some((a) => a.cell === i && a.betrayed.length);
      return [
        k === true && (c.over ? 'fort' : 'hidden fort'),
        k === false && !raider && !c.over && 'scouted clear',
        fails[i] > 0 && `${plural(fails[i], 'assault')} failed here`,
        lied && (c.over ? 'betrayed' : 'you betrayed it'),
      ].filter((s): s is string => !!s);
    };
    const place = (i: number): MiniPlace => {
      if (isShore(i)) return { tint: 'accent', a11y: 'Shore, held by the wardens' };
      const mine = land[i] === 1;
      const k = c.open ? known(i) : null;
      const art: MiniArt | null =
        k === true
          ? 'tower'
          : target === i
            ? 'sword'
            : mine
              ? 'flag'
              : fails[i]
                ? 'cross'
                : k === false && !raider && !c.over
                  ? 'check'
                  : null;
      const words = [`Field ${i + 1}`, mine ? 'held by wardens' : 'held by raiders', ...notes(i)];
      const label = words.join(', ');
      return {
        tint: target === i ? 'hold' : mine ? 'accent' : 'quiet',
        ...(art ? { art } : {}),
        note: String(i + 1),
        ...(war && last?.cell === i && target !== i ? { last: true } : {}),
        a11y: {
          label: label.length <= 80 ? label : words.slice(0, 3).join(', '),
          about: [
            ...(label.length <= 80 ? [] : words.slice(3)),
            cuts.includes(i) && 'would be cut off',
          ],
          aliases: [`field ${hex.name(i)}`],
        },
      };
    };
    const map: MiniPart = {
      id: 'map',
      a11y: 'Island',
      track: {
        places: {
          width: round(Math.max(...xs) - x0 + 1),
          height: round(Math.max(...ys) - y0 + 1),
          at: hex.cells.map((i) => [round(xs[i] - x0 + 0.5), round(ys[i] - y0 + 0.5)] as const),
        },
        cells: hex.cells.map(place),
        upright: true,
      },
    };

    const past = assaults.slice(-6).map((a) => {
      const lied = c.open && a.betrayed.length > 0;
      return `${told(a)}${lied ? `, betrayed by ${miniWho(a.betrayed)}` : ''}`;
    });
    const failed = hex.cells.filter((i) => fails[i] > 0 && !land[i]);
    const exposed = hex.cells.filter(
      (i) => fails[i] > 0 && assaults.some((a) => a.won && a.cell === i),
    );
    const ground = [
      failed.length > 0 && `assaults failed on ${fields(failed)}`,
      exposed.length > 0 && `taken after an assault failed there: ${fields(exposed)}`,
    ];

    if (c.over) {
      const hid = v.roles.flatMap((r, i) => (r === 'raider' ? [i] : []));
      let end = 'The war stopped early';
      if (v.winner && v.tried) {
        const hit = v.named.some((i) => v.roles[i] === 'raider');
        const who = !v.named.length
          ? 'The vote was tied'
          : v.named.length === 1
            ? `The vote named {${v.named[0]}}, ${hit ? 'a raider' : 'a warden'}`
            : `The vote tied between ${miniWho(v.named)}, ${hit ? 'catching a raider' : 'both wardens'}`;
        end = `${who}. The ${hit ? 'wardens' : 'raiders'} win`;
      } else if (v.winner) {
        const was =
          hid.length > 1
            ? `${miniWho(hid)} were the raiders`
            : `${miniSays(hid[0], 'were', 'was')} the raider`;
        end =
          v.winner === 'warden'
            ? `The wardens conquered ${held} fields. ${was}`
            : `The wardens took only ${plural(held, 'field')}, short of ${t.foothold}. ${was}`;
      }
      return c.view({ prompt: end, about: end, past });
    }

    const latest = last
      ? told(last)
      : t.raiders === 1
        ? 'One of you is secretly a raider'
        : `${t.raiders} of you are secretly raiders`;

    if (!war) {
      const talking = v.phase === 'talk';
      const step = talking
        ? c.talk({ say: (s) => ['speak', s.stance ? { stance: s.stance } : {}] })
        : c.vote({
            vote: (i) => ['vote', i],
            aliases: ['vote {who}', 'accuse {who}', `{who} is ${traitor}`],
            prompt: `Who is ${traitor}?`,
          });
      return c.view({
        ...step,
        prompt: c.acting
          ? step.prompt
          : talking
            ? `{${v.turn}} is speaking`
            : `Waiting for ${plural(ctx.turn.length, 'player')}`,
        about: `${talking ? 'Discussion' : 'Final vote'} after ${plural(held, 'field')} taken`,
        news: `${talking && !v.acted.some(Boolean) ? `${latest}. ` : ''}Catch ${traitor} and the wardens win. Miss and the raiders win`,
        facts: c.record ? [] : ground,
        past,
      });
    }

    const common = {
      about: `Assault ${assaults.length + 1} of ${t.turns}, ${plural(held, 'field')} taken`,
      news:
        v.phase === 'join'
          ? `${miniSays(v.turn, 'ask')} {${v.ally}} to join an assault on ${field(v.target)}`
          : latest,
      facts: [`${t.foothold} fields lead to a vote, ${t.conquest} win for the wardens`, ...ground],
      past,
    };
    const gain = (i: number) => 1 + cutOff(land, i).length;
    const worth = (i: number) => [`would take ${plural(gain(i), 'field')}`, ...notes(i)];

    if (v.phase === 'join') {
      const step = c.choose(
        [
          {
            label: 'Fight',
            says: `Fight in the assault on ${field(v.target)}`,
            move: ['join', false],
            icon: 'attack',
            aliases: ['fight', 'join', 'join the assault', 'attack', 'i fight'],
            about: worth(v.target),
          },
          raider && {
            label: 'Betray',
            says: `Betray the assault on ${field(v.target)}`,
            move: ['join', true],
            icon: 'challenge',
            aliases: ['betray', 'betray it', 'betray the assault', 'sabotage', 'i betray'],
          },
        ],
        { label: 'Your order', cols: 2, prompt: `{${v.turn}} asks you to join this assault` },
      );
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : `{${v.ally}} is joining {${v.turn}'s} assault`,
        board: [map],
        players: false,
        secret: true,
        covered: 'Show your role to join the assault',
      });
    }

    if (aimed !== null) {
      const back: MiniTap = {
        to: 'menu',
        label: 'Choose another field',
        draft: c.draft(null),
        a11y: {
          label: 'Choose another field',
          icon: 'undo',
          aliases: ['another field', 'change field', 'go back', 'undo'],
        },
      };
      const prompt = `Who joins your attack on ${field(aimed)}?`;
      let moves: MiniTap[];
      if (raider)
        moves = v.roles.flatMap((_, ally) =>
          ally === me
            ? []
            : [false, true].map(
                (betray): MiniTap => ({
                  to: c.at(ally),
                  label: betray ? 'Betray' : 'Fight',
                  ask: `Fight with {${ally}}, or betray them?`,
                  move: ['launch', betray ? { cell: aimed, ally, betray } : { cell: aimed, ally }],
                  a11y: betray
                    ? {
                        label: `Attack with {${ally}} and betray`,
                        icon: 'challenge',
                        aliases: [`betray {${ally}}`, `{${ally}} and betray`, `sabotage {${ally}}`],
                      }
                    : {
                        label: `Attack with {${ally}} and fight`,
                        icon: 'attack',
                        aliases: [`fight with {${ally}}`, `{${ally}} and fight`],
                        about: worth(aimed),
                      },
                }),
              ),
        );
      else
        moves = c.vote({
          vote: (ally) => ['launch', { cell: aimed, ally }],
          does: 'Attack with {who}',
          icon: 'attack',
          aliases: ['with {who}', 'ally with {who}', 'choose {who}', 'take {who}'],
          about: () => worth(aimed),
        }).moves as MiniTap[];
      return c.view({
        ...common,
        facts: [`${field(aimed)}: ${worth(aimed).join(', ')}`, ...common.facts],
        prompt,
        moves: [...moves, back],
        secret: true,
      });
    }

    const moves: MiniTap[] = c.acting
      ? open.map((i) => ({
          to: `map:${i}`,
          draft: c.draft(i),
          a11y: {
            label: `Attack ${field(i)}`,
            icon: 'attack',
            aliases: [field(i), String(i + 1), `attack ${i + 1}`, `choose ${field(i)}`],
            about: worth(i),
          },
        }))
      : [];
    return c.view({
      ...common,
      prompt: c.acting ? 'Choose a field to attack' : `{${v.turn}} is planning an assault`,
      board: [map],
      players: false,
      moves,
      secret: true,
      covered: 'Show your role to lead an assault',
    });
  },
});
