// Hidden-role games by voice: the shared table, and whole matches of each game.
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { defineGame, type Mini, type Move, miniCouncil, miniSquare, type Settings } from 'zolvery';
import {
  describeMini,
  directRules,
  type Game,
  layMini,
  type Match,
  miniGaps,
  miniRoom,
  observe,
  observedMini,
  showMini,
} from 'zolvery/runtime';
import { readAsk } from 'zolvery/voice';
import {
  choicesOf,
  exactChoice,
  seatNames,
  situationOf,
  within,
} from '../apps/web/src/voice/choices';
import { localChoice, undoIn } from '../apps/web/src/voice/local';
import { isDrafting } from '../packages/kit/src/runtime/mini/check';
import { miniFrame } from '../packages/kit/src/runtime/mini/play';
import { moved, offered } from '../packages/kit/src/runtime/mini/select';

const NAMES = ['Ann', 'Sam', 'Kim', 'Lee', 'Max', 'Ivy', 'Ben', 'Zoe', 'Gus', 'Fay'];
const games = join(import.meta.dirname, '../games');

async function table(game: Game<any>, mini: Mini, seats: number, settings?: Settings, seed = '5a') {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const names = NAMES.slice(0, seats);
  let match: Match = await rules.call('start', {
    seed: seed.repeat(32),
    day: '2027-01-01',
    daily: false,
    seats: names.map((name) => ({ name, bot: null })),
    ...(settings ? { settings } : {}),
  });
  let draft: any;

  const look = async (me: number, value = draft) => {
    const held = value === undefined ? undefined : { name: 'council', key: 'match', value };
    const shown = await showMini(rules, m, match, me, { draft: held, setup: true });
    const frame = miniFrame(m, match, me, shown, held ? { draft: held } : {});
    const d = describeMini(frame, { names, people: true });
    const told = describeMini(frame, { names: seatNames(seats), people: true });
    const moment = { frame, seen: d, told };
    return { shown, frame, d, moment, list: choicesOf(moment) };
  };
  type Look = Awaited<ReturnType<typeof look>>;

  /** The choice `heard` names without a model. */
  const hear = (l: Look, heard: string) => {
    const hit = exactChoice(l.list, heard);
    if (hit) return hit;
    const r = localChoice(l.moment, l.list, heard);
    if (r && 'go' in r) return r.go;
    throw new Error(`"${heard}" names none of: ${l.list.map((c) => c.label).join(' | ')}`);
  };
  const play = async (seat: number, move: Move) => {
    const r = await rules.call('move', { match, seat, move });
    if (!r.ok) throw new Error(`${JSON.stringify(move)}: ${r.reason}`);
    match = r.match;
    draft = undefined;
  };
  const say = async (me: number, heard: string) => {
    const l = await look(me);
    const c = hear(l, heard);
    if (isDrafting(c.move)) draft = moved(l.shown, {}, c.move!).draft!.value;
    else await play(me, c.move!);
    return c;
  };
  const bot = async (seat: number) =>
    play(seat, (await rules.call('bot', { match, seat, strength: 'medium' }))!);
  const until = async (done: (s: any) => boolean) => {
    while (!done(match.state)) {
      if (match.result) throw new Error('The match ended first');
      await bot(match.turn[0]);
    }
    return match.turn[0];
  };
  return {
    rules,
    m,
    look,
    hear,
    say,
    play,
    bot,
    until,
    get match() {
      return match;
    },
  };
}

async function load(slug: string, seats: number, record = false, seed?: string) {
  const { game } = await import(join(games, slug, 'game.tsx'));
  const settings = record && game.settings?.record ? { record } : undefined;
  const mini = (await import(join(games, slug, 'mini.ts'))).default;
  return table(game, mini, seats, settings, seed);
}

const toy = defineGame({
  name: 'Table',
  seats: 5,
  settings: { record: { type: 'toggle', label: 'Record', default: false } },
  setup: () => ({ said: null as any }),
  turn: () => 0,
  moves: {
    go(s, x: any) {
      s.said = x;
    },
  },
  end: () => null,
});

const words = (l: { d: unknown }) => JSON.stringify(l.d);

it('covers a secret role and tells the record only when asked', async () => {
  const mini: Mini = {
    view(_, ctx) {
      const c = miniCouncil(ctx, {
        role: { name: 'Pirate', bad: true, goal: 'Sink ships', secret: 'Kim is with you' },
        seat: (i) => ({
          secret: i === 2 && 'Ally',
          stance: i === 1 ? { kind: 'suspect', target: 3 } : null,
          past: ['sank a ship'],
          out: i === 4,
        }),
      });
      return c.view({
        about: 'Night',
        past: ['round one was quiet'],
        ...c.vote({ vote: (i) => ['go', i] }),
      });
    },
  };
  const t = await table(toy, mini, 5);
  const l = await t.look(0);
  expect(l.d.status).toContain('you are a Pirate: sink ships');
  expect(words(l)).toContain('Ally');
  expect(words(l)).toContain('suspects Lee');
  expect(words(l)).not.toMatch(/sank a ship|round one/);
  expect(l.d.actions.map((a) => a.label)).toEqual([
    'Vote for Sam',
    'Vote for Kim',
    'Vote for Lee',
    'Hide my role',
  ]);
  const vote = t.hear(l, 'sam');
  expect(vote.move).toEqual(['go', 1]);
  expect(vote.caution).toBeTruthy();

  await t.say(0, 'hide my role');
  const shut = await t.look(0);
  expect(words(shut)).not.toMatch(/Pirate|Ally|with you/);
  await t.say(0, 'show my role');
  expect(words(await t.look(0))).toContain('Pirate');

  const full = await table(toy, mini, 5, { record: true });
  expect(words(await full.look(0))).toMatch(/round one was quiet/);
  expect(words(await full.look(0))).toMatch(/sank a ship/);
});

it('holds back secret moves while the role is covered', async () => {
  const t = await table(
    toy,
    {
      view(_, ctx) {
        const c = miniCouncil(ctx, { role: { name: 'Pirate' } });
        return c.view({
          secret: true,
          ...c.choose([{ label: 'Sabotage', move: ['go', 1] }]),
        });
      },
    },
    5,
  );
  await t.say(0, 'hide role');
  expect((await t.look(0)).list.map((c) => c.label)).toEqual(['Show my role']);
  await t.say(0, 'show my role');
  expect((await t.say(0, 'sabotage')).move).toEqual(['go', 1]);
});

it('gathers a statement of several parts', async () => {
  const t = await table(
    toy,
    {
      view(_, ctx) {
        const c = miniCouncil(ctx);
        return c.view(
          c.talk({
            combine: true,
            say: (s) => ['go', s],
            remarks: [{ is: 'left', label: 'Go left' }],
            claims: [
              { is: 'seer', label: 'Seer', names: { count: 2 } },
              { is: 'cook', label: 'Cook' },
            ],
            reports: (s) =>
              s.claim === 'cook'
                ? [{ is: 'fed', label: 'Fed', says: 'Say you fed {who}', can: (i) => i !== 0 }]
                : [],
          }),
        );
      },
    },
    5,
  );
  const l = await t.look(0);
  expect(t.hear(l, 'i suspect sam').move).toEqual([
    'go',
    { stance: { kind: 'suspect', target: 1 } },
  ]);
  expect(t.hear(l, 'vouch for kim').move).toEqual(['go', { stance: { kind: 'trust', target: 2 } }]);
  expect(t.hear(l, 'stay quiet').move).toEqual(['go', {}]);

  await t.say(0, "i'm the seer");
  await t.say(0, 'sam');
  expect((await t.look(0)).list.some((c) => c.label.startsWith('Say it'))).toBe(false);
  await t.say(0, 'kim');
  await t.say(0, 'suspect sam');
  await t.say(0, 'go left');
  expect((await t.say(0, 'say it')).move).toEqual([
    'go',
    {
      claim: 'seer',
      named: [1, 2],
      stance: { kind: 'suspect', target: 1 },
      extra: { remark: 'left' },
    },
  ]);

  await t.say(0, 'claim cook');
  await t.say(0, 'say you fed lee');
  await t.say(0, 'say you fed max');
  expect(t.hear(await t.look(0), 'say it').move).toEqual([
    'go',
    { claim: 'cook', reports: [{ is: 'fed', target: 4 }] },
  ]);
  await t.say(0, 'clear');
  expect(t.hear(await t.look(0), 'stay quiet').move).toEqual(['go', {}]);

  // A draft from anywhere else is ignored.
  const odd = await t.look(0, {
    at: t.match.seq,
    step: { talk: true, said: { claim: 'king', stance: { kind: 'suspect', target: 9 } } },
  });
  expect(t.hear(odd, 'stay quiet').move).toEqual(['go', {}]);
});

it('chooses a team and answers a yes or no vote', async () => {
  const t = await table(
    toy,
    {
      view(s: any, ctx) {
        const c = miniCouncil(ctx, { seat: () => ({ note: 'ready' }) });
        return c.view(
          s.said
            ? c.approve({ vote: (y) => ['go', y], what: 'the crew' })
            : c.team({ count: 3, move: (x) => ['go', x], does: 'Propose a crew' }),
        );
      },
    },
    5,
  );
  const l = await t.look(0);
  expect(l.list).toHaveLength(1);
  expect((await t.say(0, 'me, sam and kim')).move).toEqual(['go', [0, 1, 2]]);
  const v = await t.look(0);
  expect(t.hear(v, 'yes').move).toEqual(['go', true]);
  expect(t.hear(v, 'vote no').move).toEqual(['go', false]);
  expect(miniSquare('C4')).toEqual(expect.arrayContaining(['c4', 'c 4', 'c four', 'see 4']));
});

it('claims the Detective and reports in Mafia', async () => {
  const t = await load('mafia', 7);
  const me = await t.until((s) => s.phase === 'talk');
  await t.say(me, "i'm the detective");
  const l = await t.look(me);
  const report = l.list.find((c) => /^Report .* as Mafia$/.test(c.label))!;
  await t.say(me, report.label);
  await t.say(me, `suspect ${report.label.split(' ')[1]}`);
  await t.say(me, 'say it');
  const s = t.match.state as any;
  expect(s.claims[me]).toBe('detective');
  expect(s.reports).toHaveLength(1);
  expect(s.stances[me].kind).toBe('suspect');
});

it('proposes a crew and makes a claim in Sourcomb', async () => {
  const t = await load('sourcomb', 5);
  const me = t.match.turn[0];
  const other = (me + 1) % 5;
  await t.say(me, `me and ${NAMES[other]}`);
  expect([...(t.match.state as any).crew].sort()).toEqual([me, other].sort());
  await t.say(me, 'claim scout');
  for (const i of [other, (me + 2) % 5]) await t.say(me, NAMES[i]);
  await t.say(me, 'back the crew');
  await t.say(me, 'say it');
});

it('fakes a reading as the jammer in Crossed Beacons', async () => {
  const t = await load('crossed-beacons', 4);
  const s = t.match.state as any;
  const j = s.roles.indexOf('jammer');
  await t.until(() => t.match.turn[0] === j);
  const l = await t.look(j);
  const miss = l.list.find((c) => c.text.includes('truly reads'))!;
  const sq = miss.label.slice(7);
  await t.say(j, sq.toLowerCase());
  const back = undoIn((await t.look(j)).moment);
  expect(back.map((c) => c.label)).toEqual(['Choose another square']);
  const fake = (await t.look(j)).list.find((c) => c.label.startsWith('Fake'))!;
  await t.say(j, fake.label);
  expect((t.match.state as any).searches.at(-1).seat).toBe(j);
  const seeker = (j + 1) % 4;
  expect(words(await t.look(seeker))).not.toMatch(/hidden beacon at|truly|faked/);
});

it('leads an assault in Crooked Front', async () => {
  const t = await load('crooked-front', 4);
  for (let k = 0; k < 4; k++) {
    const me = t.match.turn[0];
    const raider = (t.match.state as any).roles[me] === 'raider';
    const l = await t.look(me);
    const n = l.list[0].label.replace('Attack field ', '');
    await t.say(me, `field ${n}`);
    const ally = (me + 1) % 4;
    await t.say(me, raider ? `betray ${NAMES[ally]}` : NAMES[ally]);
    expect((t.match.state as any).plot).toBe(raider);
    await t.say(ally, 'fight');
  }
});

it('builds track in Branch Line', async () => {
  const t = await load('branch-line', 4);
  for (let i = 0; i < 4; i++) await t.say(i, 'mark my station');
  await t.until((s) => s.phase === 'build');
  const me = t.match.turn[0];
  const l = await t.look(me);
  await t.say(me, l.list[0].label.replace('Lay track at ', ''));
  const next = t.match.turn[0];
  const lift = (await t.look(next)).list.find((c) => c.label.startsWith('Lift'))!;
  expect((await t.say(next, lift.label)).caution).toBeTruthy();
});

const GAMES: [string, number][] = [
  ['four-sluices', 4],
  ['on-balance', 4],
  ['raft-astray', 4],
  ['shared-gauge', 4],
  ['branch-line', 6],
  ['crooked-front', 6],
  ['crossed-beacons', 6],
  ['mafia', 10],
  ['sourcomb', 10],
];

it.each(GAMES)(
  'plays %s through by voice',
  async (slug, seats) => {
    for (const record of [false, true]) {
      const t = await load(slug, seats, record, record ? 'c3' : '5a');
      for (let i = 0; i < 300 && !t.match.result; i++) {
        const me = t.match.turn[0];
        let l = await t.look(me);
        if (i % 5 === 0) {
          const seen = await observe(t.rules, t.match, me, [me]);
          const here = await observedMini(t.rules, t.m, seen, {});
          expect(here.frame.shown.taps.length).toBe(l.shown.taps.length);
        }
        const check = (x: typeof l) => {
          expect(miniGaps(x.frame)).toEqual([]);
          expect(x.list.length).toBeGreaterThan(0);
          const list = within(x.list, 'play', x.moment);
          const ask = readAsk({
            heard: 'play',
            game: slug,
            situation: situationOf(x.moment),
            choices: list.map((c) => c.text),
          });
          expect(ask?.choices.length).toBe(list.length);
          expect(words(x)).not.toMatch(/\{\d|undefined|NaN/);
        };
        check(l);
        if (i % 4 === 0) {
          const shut = await t.look(me, { hide: true });
          check(shut);
          expect(shut.d.status).not.toContain('only you know');
          expect(words(shut)).not.toContain('(secret)');
        }
        // Follow the steps a turn takes, now and then gathering a statement.
        for (let k = 0; k < 6; k++) {
          const real = l.list.filter((c) => c.move && !isDrafting(c.move));
          const steps = l.list.filter(
            (c) =>
              isDrafting(c.move) &&
              c.icon !== 'undo' &&
              c.label !== 'Hide my role' &&
              (k > 0 || !real.length || i % 3 === 0),
          );
          if (!steps.length || (real.length && k > 2)) break;
          const c = steps[(i * 7 + k * 3) % steps.length];
          l = await t.look(me, c.move![1]);
          check(l);
          if (seats <= 4 && i % 6 === 0) {
            const laid = layMini(
              { ...l.frame, shown: offered(l.shown) },
              l.shown.setup!,
              miniRoom(undefined),
              { name: slug, names: NAMES.slice(0, seats) },
            );
            expect(laid.tight).toBeUndefined();
          }
        }
        const real = l.list.filter((c) => c.move && !isDrafting(c.move));
        for (const c of real.filter((_, k) => k % Math.ceil(real.length / 5) === 0)) {
          const r = await t.rules.call('move', { match: t.match, seat: me, move: c.move! });
          expect(r.ok ? '' : `${c.label}: ${r.reason}`).toBe('');
        }
        if (real.length && i % 2 === 0) await t.play(me, real[(i * 5) % real.length].move!);
        else await t.bot(me);
      }
      expect(t.match.result).toBeTruthy();
      const end = await t.look(0);
      expect(miniGaps(end.frame)).toEqual([]);
    }
  },
  60_000,
);
