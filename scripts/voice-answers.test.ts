// Plays the games answered in free words through voice control, without a model.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLocalHost, describeMini, directRules, miniSession } from 'zolvery/runtime';
import { fixedCommand } from 'zolvery/voice';
import { doubtful, ledChoice, openGuesses } from '../apps/web/src/voice/answers';
import { choicesOf, exactChoice } from '../apps/web/src/voice/choices';
import { createControl } from '../apps/web/src/voice/control';
import { localChoice } from '../apps/web/src/voice/local';
import { countries } from '../games/name-the-flag/flags';
import { bankAt, bankSize } from '../games/riddlewright/clues';

const games = join(import.meta.dirname, '../games');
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

it('leaves Past the Obvious to typing', () => {
  // Its answers are hidden from mini views, so any spoken phrase would be kept.
  expect(existsSync(join(games, 'past-the-obvious/mini.ts'))).toBe(false);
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

  const was = t.seen().mine.id;
  await t.play('swap question');
  expect(t.seen().mine.id).not.toBe(was);
  expect(t.asked).toEqual([]);
  // Fibs are typed, so spoken ones never become moves.
  expect((await reader(t))('my fib is a flock of purple geese')).toBe(null);
  expect(await t.say('my fib is a flock of purple geese')).not.toMatch(/geese/);
  expect(t.over()).toBe(false);
  await t.play('skip writing');
  expect(t.over()).toBe(true);
  expect(t.seen().fib).toBeFalsy();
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

  expect(t.asked).toEqual([]);
  // Clues are typed, so spoken ones never become moves.
  expect((await reader(t))('sly half everyone has met it')).toBe(null);
  expect(await t.say('sly half everyone has met it')).not.toMatch(/everyone/);
  await t.play('skip writing');
  expect(t.over()).toBe(true);
  expect(t.state().mine).toBeFalsy();
});
