// Voice control at casual online tables, and in Cards and Marbles.
import { expect, it, vi } from 'vitest';
import {
  cardName,
  defineGame,
  defineMini,
  MINI_INPUT,
  type MiniMove,
  type Move,
  parseCards,
  refuse,
} from 'zolvery';
import { suitsVoice, type Table } from 'zolvery/platform';
import {
  chance,
  describeMini,
  directRules,
  fitsWidget,
  type Match,
  type MatchHost,
  miniGaps,
  miniListing,
  miniSession,
  type Observation,
  observe,
} from 'zolvery/runtime';
import { readAsk, type VoiceAsk } from 'zolvery/voice';
import { playsBeside } from '../apps/web/src/table/seating';
import {
  choicesOf,
  exactChoice,
  type Moment,
  seatNames,
  situationOf,
  toldOf,
  within,
} from '../apps/web/src/voice/choices';
import { createControl } from '../apps/web/src/voice/control';
import { undoIn } from '../apps/web/src/voice/local';
import { BASE, CENTER, progressAt } from '../games/cards-and-marbles/board';
import { game } from '../games/cards-and-marbles/game';
import mini from '../games/cards-and-marbles/mini';
import { type State, setup } from '../games/cards-and-marbles/rules';
import summary from '../games/cards-and-marbles/summary';

const rules = directRules(game as any, summary as any, undefined, undefined, mini as any);
const NAMES = ['Marisol', 'Tobias', 'Ingrid', 'Kwame', 'Odette', 'Rasmus'];

async function begin(seats = 4, settings: Record<string, any> = {}, seed = 'ab') {
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: seed.repeat(32),
    day: '2027-01-01',
    daily: false,
    settings,
    seats: NAMES.slice(0, seats).map((name) => ({ name, bot: null })),
  });
  return { m, match };
}

/** A four-seat position with seat 0 to move. */
async function at(hand: string, mine: number[], more: (s: State) => void = () => {}) {
  const { m, match } = await begin();
  const s = setup(4, { marbles: '4', dice: false }, chance('cd'.repeat(32)));
  s.at = s.at.map(() => BASE);
  mine.forEach((p, i) => {
    s.at[i] = p;
  });
  s.hands = [parseCards(hand), parseCards('AS'), parseCards('AH'), parseCards('AD')];
  s.folded = [[], [], [], []];
  s.done = [null, null, null, null];
  s.turn = 0;
  s.lead = 0;
  more(s);
  return seat(m, { ...match, state: s as any, turn: [0] }, 0);
}

async function seat(m: any, first: Match, me: number) {
  let match = first;
  let seen: Observation = await observe(rules, match, me, [me]);
  const host: MatchHost = {
    get: () => seen,
    subscribe: () => () => {},
    close: () => {},
    async move(move) {
      const r = await rules.call('move', { match, seat: me, move });
      if (!r.ok) return { ok: false, reason: r.reason };
      match = r.match;
      seen = await observe(rules, match, me, [me]);
      return { ok: true };
    },
  };
  const session = miniSession(host);
  const look = async (): Promise<Moment> => {
    const { frame } = await session.look(rules, m, seen);
    expect(miniGaps(frame)).toEqual([]);
    const names = NAMES.slice(0, seen.seats.length);
    return {
      frame,
      seen: describeMini(frame, { names }),
      told: describeMini(frame, { names: seatNames(names.length), people: true }),
    };
  };
  const labels = async () => choicesOf(await look()).map((c) => c.label);
  const say = async (words: string) => {
    const list = choicesOf(await look());
    const c = exactChoice(list, words);
    expect(c, `"${words}" among ${list.map((x) => x.label).join(' | ')}`).toBeTruthy();
    expect(await session.move(c!.move!)).toEqual({ ok: true });
    return session.news();
  };
  return {
    look,
    labels,
    say,
    session,
    state: () => match.state as unknown as State,
    match: () => match,
  };
}

it('offers voice in online-only games and keeps them out of widgets', async () => {
  const { m } = await begin();
  expect(suitsVoice(m)).toBe(true);
  expect(fitsWidget(m)).toBe(false);
  expect(await miniListing(rules, m)).toMatchObject({ voiceOnly: true, watch: false });
  expect(suitsVoice({ ...m, realtime: {} as any })).toBe(false);
  expect(suitsVoice({ ...m, group: {} as any })).toBe(false);
});

it('offers other ways of playing only to seated players at casual tables', () => {
  const table = (t: object = {}, match: object = {}) =>
    ({
      casual: true,
      ranked: false,
      reset: false,
      players: [{ id: 'a' }, { id: 'b' }],
      match: { version: 'v1', ranked: false, observation: { me: 1 }, ...match },
      ...t,
    }) as unknown as Table;
  expect(playsBeside(table(), 'a')).toBe(true);
  expect(playsBeside(table({ pace: 'unhurried' }), 'a')).toBe(true);
  expect(playsBeside(table({ casual: false, ranked: true }), 'a')).toBe(false);
  expect(playsBeside(table({ casual: false, reset: true }), 'a')).toBe(false);
  expect(playsBeside(table({}, { ranked: true }), 'a')).toBe(false);
  expect(playsBeside(table(), 'c')).toBe(false);
  expect(playsBeside(table(), null)).toBe(false);
});

it('plays a card of Cards and Marbles in one breath', async () => {
  const t = await at('9S 9H KC', [30, 10]);
  expect(await t.labels()).toEqual([
    'Move your lead marble 9',
    'Move your last marble 9',
    'Bring out a marble with the king',
    'Move your lead marble 13',
    'Move your last marble 13',
  ]);
  await t.say('move your lead marble 9');
  expect(t.state().at[0]).toBe(39);
});

it('splits a seven step by step', async () => {
  const t = await at('7S', [30, 10]);
  expect(exactChoice(choicesOf(await t.look()), 'split the seven')?.quick).toBe(true);
  expect(await t.say('split the seven')).toMatch(/Split 7 steps/);
  expect(await t.say('move your lead marble 3 steps')).toBe('4 steps left. Choose the next marble');
  const now = await t.look();
  expect(undoIn(now).map((c) => c.label)).toEqual(['Undo the last step']);
  await t.say('undo the last step');
  await t.say('move your lead marble 5 steps');
  await t.say('move 2');
  expect(t.state().at.slice(0, 2)).toEqual([35, 12]);
});

it('chooses a marble before a swap when many are open', async () => {
  const t = await at('JS', [30, 10], (s) => {
    for (let k = 0; k < 12; k++) {
      const seat = 1 + Math.floor(k / 4);
      s.at[4 + k] = progressAt(s, seat, [44, 46, 48, 50, 56, 58, 60, 62, 2, 4, 6, 64][k]);
    }
  });
  await t.say('swap');
  expect(await t.labels()).toContain('Choose your last marble');
  await t.say('last marble');
  const list = choicesOf(await t.look());
  const swap = list.find((c) => c.label.startsWith('Swap your last marble with Tobias'))!;
  expect(swap.text).toContain('Player 2');
  expect(JSON.stringify(list.map((c) => c.text))).not.toMatch(/Tobias|Ingrid|Kwame/);
  expect(toldOf(await t.look(), 'swap with Tobias', NAMES.slice(0, 4), 0)).toBe(
    'swap with Player 2',
  );
  expect(await t.session.move(swap.move!)).toEqual({ ok: true });
  expect(t.state().done[0]).toMatchObject({ kind: 'swap', other: 1 });
});

it('discards or rolls when stuck and tells the roll', async () => {
  const t = await at('5S 8H', [30], (s) => {
    s.at[4] = 0;
    s.at[0] = 17;
  });
  expect(await t.labels()).toEqual(['Discard the five', 'Discard the eight']);
  const r = await at('5S 8H', [], (s) => {
    s.dice = true;
  });
  expect(await r.labels()).toEqual([
    'Roll the die with the five',
    'Roll the die with the eight',
    'Sit out the rest of this deal',
  ]);
  expect(await r.say('roll')).toMatch(/^You rolled \d/);
});

it('describes only what the player sees through whole games', async () => {
  for (const [seats, seed] of [
    [4, '1c'],
    [6, '2d'],
  ] as const) {
    const { m, match: first } = await begin(seats, { dice: seats === 6 }, seed);
    let match = first;
    for (let i = 0; i < 160 && !match.result; i++) {
      const me = match.turn[0];
      const s = match.state as unknown as State;
      const t = await seat(m, match, me);
      let now = await t.look();
      const told = JSON.stringify([now.told, situationOf(now)]);
      for (const name of NAMES) expect(told).not.toContain(name);
      const shown = JSON.stringify(now.frame.shown);
      s.hands.forEach((h, k) => {
        if (k === me) return;
        // A card played earlier may have been dealt again.
        for (const c of h.filter((c) => !s.done.some((d) => d?.card === c))) {
          expect(shown).not.toContain(`"${c}"`);
          expect(told.toLowerCase()).not.toContain(cardName(c).toLowerCase());
        }
      });
      // Follow steps now and then, checking every move they lead to.
      let list = choicesOf(now);
      for (let depth = 0; depth < 4; depth++) {
        const ask = readAsk({
          heard: 'play',
          game: m.name,
          situation: situationOf(now),
          choices: within(list, 'play', now).map((c) => c.text),
        });
        expect(ask).toBeTruthy();
        const real = list.filter((c) => c.move![0] !== '~draft');
        for (const c of real.filter((_, k) => k % 5 === i % 5 || real.length < 6)) {
          const r = await rules.call('move', { match, seat: me, move: c.move! });
          expect(r.ok, c.label).toBe(true);
        }
        const steps = list.filter((c) => c.move![0] === '~draft' && !/^(Undo|Put)/.test(c.label));
        if (!steps.length || i % 2) break;
        await t.session.move(steps[(i + depth) % steps.length].move!);
        now = await t.look();
        list = choicesOf(now);
      }
      const move = (await rules.call('bot', { match, seat: me, strength: 'medium' })) as Move;
      const r = await rules.call('move', { match, seat: me, move });
      if (!r.ok) throw new Error(r.reason);
      match = r.match;
    }
  }
}, 60_000);

it('leaves the center by a named corner', async () => {
  const t = await at('3S', [CENTER]);
  expect(await t.labels()).toContain('Leave the center by your corner with the three');
  await t.say("leave by Tobias's corner");
  expect(t.state().at[0]).toBe(27);
});

// A table game whose moves are all free answers, seen from two devices.
interface Quiz {
  secrets: string[];
  turn: number;
  said: unknown[];
}
const quiz = defineGame({
  name: 'Quiz',
  description: 'Answer in turn.',
  seats: 2,
  onlineOnly: true,
  setup: (): Quiz => ({ secrets: ['lantern', 'harbor'], turn: 0, said: [] }),
  turn: (s) => s.turn,
  view: (s, seat) => ({ ...s, secrets: s.secrets.map((x, i) => (i === seat ? x : '')) }),
  moves: {
    go(s, x: unknown) {
      s.said.push(x);
      s.turn = 1 - s.turn;
    },
  },
  end: (s) => (s.said.length >= 20 ? { winners: [0] } : null),
});
const quizMini = defineMini<Quiz>({
  voiceOnly: true,
  view(s, { me, myTurn, draft }) {
    const them = 1 - me;
    const moves: MiniMove[] = [
      { to: 'menu', label: 'Get ready', draft: true, quick: true, news: 'Ready' },
      { answer: { kind: 'number', a11y: 'Bid', move: ['go', MINI_INPUT] } },
      { answer: { kind: 'span', a11y: 'Estimate', move: ['go', MINI_INPUT] } },
      { answer: { kind: 'letter', a11y: 'Pick a letter', move: ['go', MINI_INPUT] } },
      {
        answer: {
          a11y: 'Say a word',
          words: 1,
          resolve(word: string) {
            if (word === 'taken') refuse(`{${them}} already said that`);
            if (word === s.secrets[me]) return { move: ['go', word], a11y: 'Reveal your word' };
            return ['Give', 'Show'].map((verb) => ({
              move: ['go', `${verb} ${word}`],
              a11y: {
                label: `${verb} ${word} to {${them}}`,
                about: [`{${them}} keeps it`],
                aliases: [`for {${them}}`],
              },
            }));
          },
        },
      },
      ...(draft ? [{ to: 'menu', label: 'Finish', move: ['go', 'done'] as Move }] : []),
    ];
    return {
      prompt: `Your word is ${s.secrets[me]}`,
      draft: { name: 'plan' },
      moves: myTurn ? moves : [],
      news: s.said.length ? [{ move: ['go', MINI_INPUT], says: `{${them}} is next` }] : [],
    };
  },
});

it('takes every kind of answer at a table and keeps names from the model', async () => {
  const r = directRules(quiz as any, undefined, undefined, undefined, quizMini as any);
  const m = await r.call('describe', {});
  expect(suitsVoice(m)).toBe(true);
  const names = ['Marisol', 'Will'];
  let match = await r.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    daily: false,
    settings: {},
    seats: names.map((name) => ({ name, bot: null })),
  });
  const said = () => (match.state as unknown as Quiz).said;
  const seen = await Promise.all([0, 1].map((i) => observe(r, match, i, [i])));
  const watchers = new Set<() => void>();
  const asks: VoiceAsk[] = [];
  vi.useFakeTimers();
  const devices = [0, 1].map((i) => {
    const host: MatchHost = {
      get: () => seen[i],
      subscribe(fn) {
        watchers.add(fn);
        return () => void watchers.delete(fn);
      },
      close: () => {},
      async move(move) {
        const out = await r.call('move', { match, seat: i, move });
        if (!out.ok) return { ok: false, reason: out.reason };
        match = out.match;
        for (const k of [0, 1]) seen[k] = await observe(r, match, k, [k]);
        for (const w of [...watchers]) w();
        return { ok: true };
      },
    };
    const session = miniSession(host);
    const look = async () => {
      const { frame } = await session.look(r, m, seen[i]);
      return {
        frame,
        seen: describeMini(frame, { names }),
        told: describeMini(frame, { names: seatNames(2), people: true }),
      };
    };
    const c = createControl({
      host,
      game: 'Quiz',
      look,
      session,
      async decide(ask) {
        asks.push(ask);
        return { kind: 'go', pick: 1 };
      },
      recognizer: null,
      wait: () => 1500,
      once: () => false,
      over: () => false,
      explain: (e) => (e as Error).message,
    });
    c.start();
    const say = async (t: string) => {
      c.hear(t);
      await vi.advanceTimersByTimeAsync(0);
    };
    const play = async (t: string) => {
      await say(t);
      await vi.advanceTimersByTimeAsync(1600);
    };
    return { c, look, say, play };
  });
  try {
    const [a, b] = devices;
    await vi.advanceTimersByTimeAsync(0);
    expect(a.c.get()).toEqual({ kind: 'idle', note: 'Say a number' });
    expect(b.c.get()).toEqual({ kind: 'idle', note: 'Waiting for your turn' });
    expect(JSON.stringify(await a.look())).not.toContain('harbor');
    expect(JSON.stringify(await b.look())).not.toContain('lantern');

    await b.say('40');
    expect(b.c.get()).toMatchObject({ kind: 'note', label: "It's not your turn" });
    await a.play('40');
    expect(a.c.get()).toEqual({ kind: 'done', label: 'Will is next' });
    await b.play('between 20 and 50');
    await a.play('bee');
    await b.play('harbor');
    await a.say('get ready');
    expect(a.c.get()).toEqual({ kind: 'done', label: 'Ready' });
    await a.play('finish');
    expect(said()).toEqual([40, [20, 50], 'b', 'harbor', 'done']);
    expect(asks).toEqual([]);

    await b.say('taken');
    expect(b.c.get()).toMatchObject({ kind: 'note', label: 'Marisol already said that' });
    await b.say('kite');
    expect(b.c.get()).toMatchObject({
      kind: 'ask',
      options: ['Give kite to Marisol', 'Show kite to Marisol'],
    });
    await b.play('for Marisol');
    expect(said().at(-1)).toBe('Show kite');

    // A name that is an everyday word stays hidden too.
    await a.say('kite');
    await a.play('the generous one');
    expect(asks[1].choices[0]).toContain('Give kite to Player 2');
    expect(JSON.stringify(asks)).not.toMatch(/Will|Marisol/);
    // So does a name spoken inside the answer.
    await b.say('marisol');
    await b.play('the generous one');
    expect(JSON.stringify(asks[2])).not.toMatch(/marisol/i);
  } finally {
    for (const d of devices) d.c.close();
    vi.useRealTimers();
  }
});
