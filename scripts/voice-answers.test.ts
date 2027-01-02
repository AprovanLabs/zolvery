// Plays the games answered in free words through voice control, without a model.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLocalHost, describeMini, directRules, miniSession } from 'zolvery/runtime';
import { fixedCommand, plainWords } from 'zolvery/voice';
import { doubtful, ledChoice, openGuesses } from '../apps/web/src/voice/answers';
import { choicesOf, exactChoice } from '../apps/web/src/voice/choices';
import { createControl } from '../apps/web/src/voice/control';
import { localChoice } from '../apps/web/src/voice/local';
import { countries } from '../games/name-the-flag/flags';
import { find, nameOf, type Prompt } from '../games/past-the-obvious/answers';
import { bankAt, bankSize } from '../games/riddlewright/clues';

const games = join(import.meta.dirname, '../games');
const bank = (slug: string): any[] => {
  const dir = join(games, slug, 'data/days');
  return readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function start(slug: string, more: object = {}) {
  const { game } = await import(join(games, slug, 'game.tsx'));
  const mini = (await import(join(games, slug, 'mini.ts'))).default;
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const host = await createLocalHost(rules, m, {
    seed: '5a'.repeat(32),
    day: '2027-01-01',
    daily: false,
    seats: [{ name: 'Ann', bot: null }],
    ...more,
  });
  const session = miniSession(host);
  const asked: string[] = [];
  const look = async () => {
    const { frame } = await session.look(rules, m, host.get());
    const seen = describeMini(frame, { names: ['Ann'] });
    return { frame, seen, told: seen };
  };
  const c = createControl({
    host,
    game: m.name,
    look,
    session,
    async decide(ask) {
      asked.push(ask.heard);
      return { kind: 'miss' };
    },
    recognizer: null,
    wait: () => 1000,
    once: () => false,
    over: () => false,
    explain: (e) => (e as Error).message,
  });
  c.start();
  const say = async (t: string) => {
    c.hear(t);
    await vi.advanceTimersByTimeAsync(0);
    const f = c.get();
    return 'label' in f ? f.label : f.kind === 'ask' ? f.options.join(' | ') : f.kind;
  };
  const play = async (t: string) => {
    await say(t);
    if (c.get().kind === 'go') c.confirm();
    await vi.advanceTimersByTimeAsync(0);
    const f = c.get();
    expect(f.kind, `${t}: ${JSON.stringify(f)}`).toBe('done');
    return (f as { label: string }).label;
  };
  return {
    c,
    asked,
    look,
    say,
    play,
    state: () => host.match.state as any,
    seen: () => host.get().state as any,
    over: () => !!host.get().result,
  };
}

type T = Awaited<ReturnType<typeof start>>;

/** What saying `t` outright would give as an answer, without asking. */
async function reader(t: T) {
  const m = await t.look();
  const list = choicesOf(m);
  return (said: string) => {
    if (fixedCommand(said) || exactChoice(list, said) || localChoice(m, list, said)) return null;
    if (ledChoice(m, list, said)) return null;
    const [g] = openGuesses(m, said);
    return g && !doubtful(g, said) ? g.values[0] : null;
  };
}

it('plays Name the Flag', async () => {
  const t = await start('name-the-flag');
  const read = await reader(t);
  for (const c of countries()) expect(read(c.name), c.name).toBe(c.name);
  const flag = () => t.state().flags[t.state().at].name as string;
  const wrong = flag() === 'Peru' ? 'Chile' : 'Peru';
  expect(await t.play(`Is it ${wrong}?`)).toBe(`Not ${wrong}. 2 tries left`);
  expect(await t.say(wrong)).toBe(`You already tried ${wrong}`);
  expect(await t.play('hint')).toMatch(/^Region: /);
  const first = flag();
  expect(await t.play(first)).toBe(`Correct, ${first}! +40`);
  await t.play('next');
  expect(await t.play("I don't know")).toMatch(/^It was /);
  expect(t.asked).toEqual([]);
});

it('plays Past the Obvious', async () => {
  const t = await start('past-the-obvious');
  const read = await reader(t);
  const lost: string[] = [];
  let all = 0;
  for (const p of bank('past-the-obvious') as Prompt[])
    for (const a of p.answers.slice(0, 10)) {
      all++;
      const got = read(nameOf(a));
      if (typeof got !== 'string' || find(p, got).kind !== 'hit') lost.push(nameOf(a));
    }
  // A few answers are also commands, and "answer ..." enters those.
  expect(lost.length / all, lost.slice(0, 40).join(', ')).toBeLessThan(0.01);

  expect(await t.play('xqzv')).toMatch(/isn't on our list/);
  expect(await t.say('xqzv')).toBe('You already tried that');
  const p = (bank('past-the-obvious') as Prompt[]).find((x) => x.ask === t.seen().ask)!;
  expect(await t.play(`answer ${nameOf(p.answers[0])}`)).toMatch(/10 points, obvious/);
  expect(await t.play(`answer ${nameOf(p.answers[p.answers.length - 1])}`)).toMatch(
    /paid off! \+100/,
  );
  await t.play('next');
  expect(await t.play('skip')).toBe('No answer this round. +0');
  expect(t.asked).toEqual([]);
});

it('plays Rough Guess', async () => {
  const t = await start('rough-guess');
  const answer = () => t.state().questions[t.state().at].answer as number;
  const n = (x: number) => String(Number(x.toPrecision(3)));
  expect(await t.play(`between ${n(answer() * 0.8)} and ${n(answer() * 1.2)}`)).toMatch(
    /Inside your range! \+100/,
  );
  await t.play('next');
  expect(await t.play('2 million')).toBe('At least 2 million. Now say the high end');
  expect(await t.play('5 million')).toMatch(/\+\d+$/);
  await t.play('next');
  expect(await t.say('at least 20 and at most 50')).toBe('Guess 20 to 50');
  await t.say('cancel');
  expect(await t.say('2 to 5 million')).toBe('Guess 2 million to 5 million');
  expect(t.asked).toEqual([]);
});

it('plays Fib Almanac', async () => {
  const t = await start('fib-almanac');
  const round = () => t.state().rounds[t.state().at];
  expect(await t.play(`I think ${'ABCD'[round().truth]}`)).toBe("That's the truth!");
  await t.play('next');
  expect(await t.play(round().options[round().fib])).toMatch(/You fell for a fib/);
  await t.play('next');
  expect(await t.play('show me')).toMatch(/^The truth is/);
  await t.play('next');

  const read = await reader(t);
  const fibs: string[] = bank('fib-almanac').flatMap((q) => q.fibs);
  const lost = fibs.filter((f) => read(f) !== f);
  expect(lost.length / fibs.length, lost.join(', ')).toBeLessThan(0.02);

  const was = t.seen().mine.id;
  await t.play('swap question');
  expect(t.seen().mine.id).not.toBe(was);
  expect(await t.say(`my fib is ${t.seen().mine.answer}`)).toBe("That's too close to the truth");
  const q = bank('fib-almanac').find((x) => x.id === t.seen().mine.id);
  expect(await t.play(`my fib is ${q.fibs[0]}`)).toBe('Fib written');
  expect(t.over()).toBe(true);
  expect(t.asked).toEqual([]);
});

it('plays Riddlewright', async () => {
  const t = await start('riddlewright');
  const read = await reader(t);
  const all = Array.from({ length: bankSize() }, (_, i) => bankAt(i));
  const lost = all.filter((c) => read(c.word) !== c.word).map((c) => c.word);
  expect(lost.length / all.length, lost.join(', ')).toBeLessThan(0.02);

  const word = () => t.state().rounds[t.state().at].word as string;
  expect(await t.say('zz')).toMatch(/has 2 letters/);
  expect(await t.play(`a ${word()}`)).toMatch(/Cracked it on the sly half! \+2/);
  await t.play('brilliant');
  expect(await t.play('hint')).toMatch(/Starts with/);
  expect(await t.play([...word()].join(' '))).toMatch(/Solved! \+1/);
  await t.play('fine');
  await t.play('open');
  expect(await t.play('give up')).toMatch(/^It was/);
  await t.play('flat');

  const write = await reader(t);
  const clues = all.flatMap((c) => c.clue);
  const dropped = clues.filter((c) => plainWords(String(write(c) ?? '')) !== plainWords(c));
  expect(dropped.length / clues.length, dropped.slice(0, 30).join(' / ')).toBeLessThan(0.02);

  const other = t.seen().choices[1].word;
  expect(await t.play(`switch to ${other}`)).toBe(`Writing for ${other}`);
  const mine = all.find((c) => c.word === other)!;
  expect(await t.say(`sly half it is a ${other} for sure`)).toMatch(/gives away/);
  expect(await t.play(`sly half ${mine.clue[0]}`)).toMatch(/Now the plain half/);
  expect(await t.play(`plain half ${mine.clue[1]}`)).toMatch(/finish clue/);
  expect(await t.play('finish clue')).toBe('Clue written');
  expect(t.state().mine.word).toBe(other);
  expect(t.asked).toEqual([]);
});
