import {
  countVotes,
  defineMini,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniCouncil,
  miniSays,
  miniWho,
} from 'zolvery';
import {
  downstream,
  JAMS,
  jamOf,
  NAMES,
  passed,
  ROUNDS,
  type Round,
  SLUICES,
  score,
  suspects,
  tableFor,
  type View,
  walks,
} from './rules';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const told = (r: Round) => {
  const n = passed(r);
  const got = n ? `${plural(n, 'boat')} got through` : 'No boats got through';
  const j = jamOf(r);
  return j < 0 ? got : `${got}, and ${NAMES[j]} was jammed`;
};
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const nearText = (r: Round) => {
  const near = suspects(r);
  return near.length > 0 && `${miniWho(near)} could reach ${NAMES[jamOf(r)]}`;
};

/** Where each sluice sits around the ring. */
const SPOTS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function stateOf(r: Round, s: number, boat: boolean | null, going: boolean) {
  const out = r.out[s];
  if (out === 'jammed') return 'Jammed';
  if (out === 'open') return boat ? 'Boat through' : 'Opened empty';
  if (out === 'shut') return boat ? 'Boat stuck' : 'Shut';
  if (boat) return going ? 'Spotted' : 'Boat waiting';
  return boat === null ? 'Unknown' : 'No boat';
}

export default defineMini<View>({
  preview: false,
  accent: 'sea',
  players: 4,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const t = tableFor(v.seats);
    const role = ctx.watching ? null : v.roles[me];
    const pirate = role === 'pirate';
    const done = v.rounds.filter((r) => r.out.length);
    const k = v.rounds.length - 1;
    const r = v.rounds[k];
    const tally = score(done);
    const going = v.phase === 'go';
    const working = v.phase === 'work';
    const trial = v.phase === 'talk' || v.phase === 'vote';
    const before = going && k > 0 ? v.rounds[k - 1].at : null;
    const ballot = v.phase === 'vote' && !ctx.watching ? v.votes[me] : null;
    const spotted = r.boats.indexOf(true);
    const last: Round | undefined = done[done.length - 1];

    const secret =
      ballot !== null
        ? `you voted for {${ballot}}`
        : going && spotted >= 0
          ? `you spotted a boat at ${NAMES[spotted]}`
          : working && v.mine !== null
            ? v.mineJam
              ? `you are jamming ${NAMES[v.mine]}`
              : `you are helping at ${NAMES[v.mine]}`
            : working && pirate && 'you may jam a sluice in reach';
    const c = miniCouncil(ctx, {
      role: role && {
        name: pirate ? 'Pirate' : 'Keeper',
        says: pirate ? 'the Pirate' : 'a Keeper',
        art: pirate ? { name: 'flag', tone: 'bad' } : { name: 'anchor', tone: 'accent' },
        bad: pirate,
        goal: pirate
          ? `keep the Keepers under ${t.goal} boats, then escape the vote`
          : `get ${t.goal} boats through, or catch the Pirate in the vote`,
        secret,
      },
      stats: [
        {
          label: 'Boats',
          value: Math.min(tally.boats, t.goal),
          of: t.goal,
          a11y: `${tally.boats} of ${t.goal} boats through`,
        },
        { label: 'Jams', value: tally.jams, of: JAMS, a11y: `${tally.jams} of ${JAMS} jams` },
      ],
      seat(i, { open, over }) {
        const past = [
          done
            .map((x, j) => {
              const to = x.to[i];
              const close = suspects(x).includes(i);
              const did =
                to != null && to === jamOf(x) && v.roles[i] === 'pirate' && (open || i !== me)
                  ? ` jammed ${NAMES[to]}`
                  : close && !over
                    ? ' near jam'
                    : '';
              return `${j + 1} ${NAMES[x.at[i]]}${did}`;
            })
            .join(', '),
        ];
        if (over) {
          const known = v.roles[i];
          const n = countVotes(v.votes, i);
          return {
            role: known && (known === 'pirate' ? 'Pirate' : 'Keeper'),
            note: n > 0 && `got ${plural(n, 'vote')}`,
            on: known === 'pirate',
            past,
          };
        }
        if (trial)
          return {
            stance: v.said[i],
            on: v.phase === 'talk' ? v.turn === i : open && ballot === i,
            done: v.phase === 'vote' && v.acted[i] && 'voted',
            past,
          };
        return { done: v.acted[i] && 'chose', past };
      },
    });

    const choices = !c.acting
      ? []
      : going
        ? walks(v.rounds, me)
        : working
          ? [r.at[me], downstream(r.at[me])]
          : [];

    const W = 300;
    const H = 150;
    const w = 138;
    const h = 66;
    const shapes: MiniShape[] = [
      { rect: [60, 30, 180, 90, 20], line: 'tint', width: 8, fill: 'paper' },
      { path: [146, 12, 154, 18, 146, 24], line: 'accent', width: 3 },
      { path: [224, 71, 230, 79, 236, 71], line: 'accent', width: 3 },
      { path: [154, 126, 146, 132, 154, 138], line: 'accent', width: 3 },
      { path: [64, 79, 70, 71, 76, 79], line: 'accent', width: 3 },
    ];
    const spots: MiniSpot[] = [];
    const standing = r.at.length ? r.at : (before ?? []);
    const crew = (s: number) => standing.flatMap((a, i) => (a === s ? [i] : []));
    for (const s of SLUICES) {
      const x = SPOTS[s][0] * (W - w);
      const y = SPOTS[s][1] * (H - h);
      const boat = going && !c.open ? null : r.boats[s];
      const state = stateOf(r, s, boat, going);
      const here = crew(s);
      const can = choices.includes(s);
      const mine = (going || working) && v.mine === s;
      shapes.push({
        rect: [x + 1, y + 1, w - 2, h - 2, 10],
        fill: mine ? 'hold' : r.out[s] === 'jammed' ? 'bad' : can ? 'paper' : 'soft',
        ...(can || mine ? { line: 'ink' as const, width: 2 } : {}),
      });
      shapes.push({ text: NAMES[s], at: [x + 44, y + 16], size: 15, fill: 'ink' });
      if (boat) shapes.push({ art: 'boat', at: [x + w - 22, y + 20], size: 26 });
      else if (boat === null)
        shapes.push({ text: '?', at: [x + w - 22, y + 20], size: 18, fill: 'muted' });
      shapes.push({ text: state, at: [x + 44, y + 33], size: 11, fill: 'muted' });
      here.forEach((i, j) => {
        shapes.push({ piece: { seat: i }, at: [x + 16 + j * 21, y + 52], size: before ? 14 : 18 });
      });
      spots.push({
        id: `s${s}`,
        r: [x, y, w, h],
        label: NAMES[s],
        a11y: {
          label: `${NAMES[s]}, ${going && boat ? 'you spotted a boat' : state.toLowerCase()}`,
          about: [
            here.length > 0 && `${before ? 'last round' : 'here'}: ${miniWho(here)}`,
            `${NAMES[downstream(s)]} is downstream`,
          ],
        },
      });
    }
    const ring: MiniPart = {
      id: 'ring',
      a11y: 'Sluices',
      directions: false,
      scene: { width: W, height: H, shapes, spots },
    };
    const standingNow = `${tally.boats} of ${t.goal} boats through, ${tally.jams} of ${JAMS} jams`;
    const waiting = `Waiting for ${plural(ctx.turn.length, 'player')}`;
    const past = done.slice(0, -1).map((x, j) => `in round ${j + 1}, ${lower(told(x))}`);

    if (c.over) {
      const hid = v.roles.indexOf('pirate');
      const was = `${miniSays(hid, 'were', 'was')} the Pirate`;
      const news = !v.winner
        ? 'The game ended early'
        : !v.tried
          ? `The Keepers got ${plural(tally.boats, 'boat')} through. ${was}`
          : v.winner === 'keeper'
            ? `The vote caught {${hid}}, the Pirate`
            : `${v.named === null ? 'The vote was tied' : `The vote named {${v.named}}, a Keeper`}. ${was}`;
      return c.view({ prompt: v.winner ? was : news, about: news, facts: [standingNow], past });
    }

    if (trial) {
      const step =
        v.phase === 'talk'
          ? c.talk({ say: (s) => ['speak', s.stance ? { stance: s.stance } : {}] })
          : c.vote({ vote: (i) => ['vote', i], prompt: 'Who is the Pirate?' });
      return c.view({
        ...step,
        prompt: c.acting ? step.prompt : v.phase === 'talk' ? `{${v.turn}} is speaking` : waiting,
        about: `${v.phase === 'talk' ? 'Discussion' : 'Final vote'}. Catch the Pirate and the Keepers win`,
        news: `In the last round, ${lower(told(r))}`,
        facts: [nearText(r), standingNow],
        past,
      });
    }

    const moves: MiniTap[] = [];
    for (const s of choices) {
      const to = `ring:s${s}`;
      const name = NAMES[s];
      if (going) {
        const stays = before?.[me] === s;
        moves.push({
          to,
          move: ['go', s],
          a11y: {
            label: `${stays ? 'Stay at' : 'Go to'} ${name}`,
            icon: stays ? 'keep' : 'move',
            aliases: [
              name,
              ...(stays ? ['stay', 'stay put', 'stay here', `go to ${name}`] : [`move to ${name}`]),
            ],
            about: [`from there you can help at ${name} or ${NAMES[downstream(s)]}`],
          },
        });
        continue;
      }
      const jam = pirate && c.open;
      const about = [
        s === r.at[me] ? 'where you stand' : 'downstream of you',
        r.boats[s] ? 'a boat waits there' : 'no boat waits there',
      ];
      const menu = jam ? { ask: `What will you do at ${name}?` } : {};
      moves.push({
        to,
        ...menu,
        ...(jam ? { label: 'Help' } : {}),
        move: ['work', { to: s }],
        a11y: {
          label: `Help at ${name}`,
          icon: 'build',
          aliases: [`help ${name}`, `work at ${name}`, `open ${name}`, ...(jam ? [] : [name])],
          about,
        },
      });
      if (jam)
        moves.push({
          to,
          ...menu,
          label: 'Jam',
          move: ['work', { to: s, jam: true }],
          a11y: {
            label: `Jam ${name}`,
            icon: 'attack',
            aliases: [`sabotage ${name}`, `block ${name}`, `jam at ${name}`],
            about: [...about, 'keeps the sluice shut'],
          },
        });
    }

    const boats = SLUICES.filter((s) => r.boats[s]).map((s) => NAMES[s]);
    const recap = going && last ? `In the last round, ${lower(told(last))}` : false;
    return c.view({
      prompt: !c.acting
        ? waiting
        : going
          ? 'Choose a sluice to go to'
          : `Help at ${NAMES[choices[0]]} or downstream at ${NAMES[choices[1]]}?`,
      about: `Round ${k + 1} of ${ROUNDS}`,
      news: working
        ? `Boats wait at ${boats.join(' and ')}. Two hands open a sluice`
        : recap || `One of you is secretly the Pirate. ${t.boats} boats wait each round`,
      facts: [going && last && nearText(last), standingNow],
      past,
      board: [ring],
      players: false,
      moves,
    });
  },
});
