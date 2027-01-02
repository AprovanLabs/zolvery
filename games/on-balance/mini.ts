import { countVotes, defineMini, type MiniPart, miniCouncil, miniWho } from 'zolvery';
import {
  against,
  crossed,
  favors,
  GOALS,
  kept,
  lean,
  type Report,
  ROLE_NAMES,
  type Round,
  score,
  sumOf,
  tableFor,
  tied,
  type View,
} from './rules';
import { phrase, ROUTES } from './valley';

const SIDES = [0, 1];
const nameOf = (r: Round, on: number) => ROUTES[r.routes[on]].name;
const words = (r: Round, s: Report) => phrase(r.routes[s.on], s.value, s.text);
const pair = (r: Round, t: readonly number[]) => `${nameOf(r, 0)} ${t[0]}, ${nameOf(r, 1)} ${t[1]}`;
const outcome = (r: Round) =>
  crossed(r)
    ? `The convoy crossed safely on the ${nameOf(r, r.taken!)} route`
    : `The convoy was wrecked on the ${nameOf(r, r.taken!)} route`;
const verdict = (r: Round) => {
  const yes = countVotes(r.votes, r.taken!);
  const how = tied(r.votes)
    ? `tied ${yes} to ${yes}, and {${r.leader}'s} vote decided`
    : `chosen ${yes} to ${r.votes.length - yes}`;
  return crossed(r) ? how : `${how}. The ${nameOf(r, r.safe!)} route was safe`;
};

export default defineMini<View>({
  accent: 'stone',
  players: 4,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const n = v.roles.length;
    const t = tableFor(n);
    const role = ctx.watching ? null : v.roles[me];
    const bad = role === 'wrecker';
    const done = v.rounds.filter((x) => x.taken !== null);
    const k = ctx.result ? Math.max(0, done.length - 1) : v.rounds.length - 1;
    const r = v.rounds[k];
    const before: Round | undefined = v.rounds[k - 1];
    const arguing = !ctx.result && v.phase === 'argue';
    const hand = ctx.watching ? null : r.hands[me];
    const tally = score(v.rounds);
    const said = sumOf(r.shown);
    const ties = n % 2 === 0;
    const mate = bad ? v.roles.findIndex((x, i) => i !== me && x === 'wrecker') : -1;

    let secret = '';
    if (hand) {
      const mine = sumOf(hand);
      const own = nameOf(r, favors(mine));
      if (bad && r.totals)
        secret = `${nameOf(r, 1 - r.safe!)} is unsafe. True totals: ${pair(r, r.totals)}`;
      else if (arguing && v.mine !== null) secret = `you will show “${words(r, hand[v.mine])}”`;
      else if (!arguing && against(hand, r.shown[me]))
        secret = `you argued against your own reports, which favor ${own}`;
      else secret = `your reports favor ${own} by ${Math.abs(lean(mine))}`;
    }

    const c = miniCouncil(ctx, {
      role: role && {
        name: ROLE_NAMES[role],
        art: bad ? { name: 'bomb', tone: 'bad' } : { name: 'flag', tone: 'accent' },
        bad,
        goal: bad
          ? `wreck ${GOALS.wrecker} crossings${mate >= 0 ? `. {${mate}} is with you` : ''}`
          : `make ${GOALS.driver} safe crossings`,
        secret,
      },
      stats: [
        {
          label: 'Safe',
          value: tally.good,
          of: GOALS.driver,
          a11y: `${tally.good} of ${GOALS.driver} safe crossings`,
        },
        {
          label: 'Wrecked',
          value: tally.bad,
          of: GOALS.wrecker,
          a11y: `${tally.bad} of ${GOALS.wrecker} wrecked crossings`,
        },
      ],
      seat(i, { over }) {
        const way = (x: Round, on: number) => (on === x.safe ? 'safe' : 'unsafe');
        const past = done.length
          ? [
              done
                .map(
                  (x, j) =>
                    `${j + 1}: backed ${way(x, x.shown[i].on)}, voted ${way(x, x.votes[i])}`,
                )
                .slice(-2)
                .join('; '),
            ]
          : [];
        if (over) {
          const known = v.roles[i];
          return { role: known && ROLE_NAMES[known], on: known === 'wrecker', past };
        }
        const leads = ties && i === r.leader;
        return {
          secret: i === mate && 'Wrecker',
          tag: leads && 'Lead',
          about: [leads && 'has the lead, which breaks a tie'],
          done: v.ready[i] && 'chose',
          past,
        };
      },
    });

    const standing = `${tally.good} of ${GOALS.driver} safe crossings, ${tally.bad} of ${GOALS.wrecker} wrecked`;
    const past = done.map((x, j) => `crossing ${j + 1}: ${outcome(x)}`);
    const waiting = `Waiting for ${v.ready.filter((x) => !x).length} more`;

    if (c.over) {
      const foes = v.roles.flatMap((x, i) => (x === 'wrecker' ? [i] : []));
      const news = !v.winner
        ? 'The game ended early'
        : `${v.winner === 'driver' ? 'The Drivers win' : t.wreckers === 1 ? 'The Wrecker wins' : 'The Wreckers win'}. ${miniWho(foes)} ${foes.length > 1 ? 'were the Wreckers' : `{${foes[0]}:were|was} the Wrecker`}`;
      return c.view({ prompt: news, about: news, facts: [standing], past });
    }

    const lead = ties && `{${r.leader}'s} vote breaks a tie`;
    if (arguing) {
      const twin = !!hand && hand[0].on === hand[1].on && hand[0].value === hand[1].value;
      const step = c.choose(
        (hand ?? []).map((s, j) => {
          const name = nameOf(r, s.on);
          const why = words(r, s);
          const other = hand![1 - j];
          return {
            label: `${name} +${s.value}`,
            sub: why,
            says: twin ? `Back ${name} with “${why}”` : `Back ${name} with plus ${s.value}`,
            move: ['show', j],
            icon: 'choose',
            rank: s.value,
            about: [`“${why}”`, `keeps ${nameOf(r, other.on)} plus ${other.value} hidden`],
            aliases: [
              why,
              ...(hand![0].on !== hand![1].on ? [name, `back ${name}`, `show ${name}`] : []),
              ...(twin ? [j ? 'second report' : 'first report'] : [`plus ${s.value}`]),
            ],
          };
        }),
        { label: 'Your reports', look: 'list', prompt: 'Choose one report to show' },
      );
      return c.view({
        ...step,
        prompt: c.acting ? step.prompt : waiting,
        secret: true,
        covered: 'Show your role to read your reports',
        about: `Crossing ${k + 1}: ${nameOf(r, 0)} or ${nameOf(r, 1)}`,
        news: before
          ? `${outcome(before)}. ${verdict(before)}`
          : `${t.wreckers === 1 ? 'One of you is' : 'Two of you are'} secretly a Wrecker`,
        facts: ['the route with the higher total across all reports is safe', lead, standing],
        past,
        players: 'optional',
      });
    }

    const d = lean(said);
    const back = hand && c.open ? kept(hand, r.shown[me]) : null;
    const backers = (on: number) => r.shown.flatMap((s, i) => (s.on === on ? [i] : []));
    const table: MiniPart = {
      a11y: 'Reports shown',
      optional: true,
      table: {
        look: 'rows',
        deep: n,
        piles: SIDES.map((on) => ({
          label: nameOf(r, on),
          value: said[on],
          cards: backers(on).map((i) => ({
            label: `+${r.shown[i].value}`,
            tone: i,
            a11y: `{${i}} backed ${nameOf(r, on)} with plus ${r.shown[i].value}`,
          })),
          a11y: {
            label: `${nameOf(r, on)} has ${said[on]} from ${backers(on).length} ${backers(on).length === 1 ? 'report' : 'reports'}`,
            about: backers(on)
              .slice(0, 5)
              .map((i) => `{${i}} plus ${r.shown[i].value}: ${words(r, r.shown[i])}`),
          },
        })),
      },
    };
    const step = c.choose(
      SIDES.map((on) => {
        const name = nameOf(r, on);
        return {
          label: `Vote ${name}`,
          says: `Vote for ${name}`,
          move: ['vote', on],
          icon: 'choose',
          rank: said[on],
          aliases: [name, `vote ${name}`, `take ${name}`, `take the ${name} route`, `go ${name}`],
          about: [
            `reports shown add up to ${said[on]}`,
            backers(on).length > 0 && `backed by ${miniWho(backers(on))}`,
            !!back && back.on === on && `you kept back plus ${back.value} for it`,
            !!hand && c.open && bad && (r.safe === on ? 'secretly safe' : 'secretly unsafe'),
          ],
        };
      }),
      { label: 'Routes', cols: 2, prompt: 'Which route should the convoy take?' },
    );
    return c.view({
      ...step,
      prompt: c.acting
        ? step.prompt
        : v.mine !== null && !ctx.watching
          ? `You voted for ${nameOf(r, v.mine)}`
          : waiting,
      about: `Crossing ${k + 1}. Reports shown: ${pair(r, said)}`,
      news: d === 0 ? 'They are level' : `They favor ${nameOf(r, favors(said))} by ${Math.abs(d)}`,
      facts: [lead, standing],
      past,
      board: [table],
      players: false,
    });
  },
});
