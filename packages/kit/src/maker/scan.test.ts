import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { buildKit, type GameSource, type KitBuild, packGame } from '../compile';
import { prepareTurn } from '../runtime/ahead';
import { ExecError, replayMoves, sandboxRules } from '../runtime/rules';
import { newSeed } from '../runtime/seed';
import { checkGame, readPlaythrough, type ScanOptions } from './index';

let kit: KitBuild;
let box: Executor;
beforeAll(async () => {
  kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  box = await createSandbox();
});

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>';
const game = (extra = "bot: () => ['inc'],", description = 'Count up.'): GameSource => ({
  'game.tsx': `
import { defineGame } from 'zolvery';
export const game = defineGame({ name: 'Counter', description: '${description}', setup: ({ content }) => ({ n: 0, c: content ?? null }), moves: { inc(s) { s.n++; } }, end: (s) => (s.n >= 3 ? { winners: [0] } : null), ${extra} });
export default function View() { return <p>hi</p>; }`,
  'rules.md': 'Count to three.',
  'icon.svg': ICON,
});

async function scan(files: GameSource, o: ScanOptions = {}) {
  const { report } = await checkGame(files, kit, box, { scan: { matches: 4, ...o } });
  return {
    ok: report.ok,
    all: report.checks,
    of: (id: string) => report.checks.find((c) => c.id === id)?.status,
  };
}
const config = { seed: newSeed(), day: '2026-03-01', seats: [{ name: 'Ada', bot: null }] };
const moves = Array.from({ length: 3 }, () => ({ seat: 0, move: ['inc'] as [string] }));

it('passes a complete game and leaves ordinary checks alone', async () => {
  const r = await scan(game());
  expect(r.all.filter((c) => c.status !== 'pass' && c.status !== 'skip')).toEqual([]);
  expect(r.of('seeds')).toBe('pass');
  const plain = await checkGame(game(), kit, box);
  expect(plain.report.checks.some((c) => c.id === 'listing')).toBe(false);
});

it('blocks missing listing details, links, hidden characters, and taken names', async () => {
  const { 'icon.svg': _, ...bare } = game();
  expect((await scan(bare)).of('listing')).toBe('fail');
  expect((await scan(game(undefined, 'See example.com'))).of('text')).toBe('fail');
  expect((await scan({ ...game(), 'rules.md': 'Hi\u200b' })).of('text')).toBe('fail');
  expect((await scan({ ...game(), 'rules.md': 'From https://a.test' })).of('text')).toBe('warn');
  expect((await scan(game(), { taken: ['c o u n t e r!'] })).of('name')).toBe('fail');
  expect((await scan(game(), { taken: ['Counter'], remix: true })).of('name')).toBe('warn');
});

it('keeps real-time games out', async () => {
  const r = await scan({
    ...game(),
    'game.tsx': `import { defineGame } from 'zolvery';
export const game = defineGame({ name: 'Wave', setup: () => ({ x: 0 }), moves: {},
  realtime: { rate: 60, maxSteps: 700, tick(s) { s.x++; }, sample: (s, { step }) => (step % 100 ? null : 1) } });
export default function View() { return null; }`,
  });
  expect(r.of('fit'), JSON.stringify(r.all)).toBe('fail');
  expect(r.of('listing')).toBeUndefined();
});

it('replays a playthrough of a game without a bot', async () => {
  expect((await scan(game(''))).of('playthrough')).toBe('fail');
  expect((await scan(game(''), { playthrough: { config, moves } })).of('playthrough')).toBe('pass');
  const wrong = [{ seat: 0, move: ['nope'] as [string] }];
  expect((await scan(game(''), { playthrough: { config, moves: wrong } })).ok).toBe(false);

  const { manifest } = await packGame(game(''), kit, box);
  expect(readPlaythrough({ config, moves }, manifest).config.seats[0].name).toBe('Player 1');
  expect(() => readPlaythrough({ config, moves: [] }, manifest)).toThrow();
  expect(() =>
    readPlaythrough({ config, moves: [{ seat: 4, move: ['inc'] }] }, manifest),
  ).toThrow();
});

it('looks at daily puzzles', async () => {
  const daily = (content: string) =>
    game(
      `bot: () => ['inc'], daily: { content: ${content} }, boards: { d: { title: 'D', period: 'day', score: () => 1 } },`,
    );
  expect((await scan(daily('({ day }) => day'))).of('daily')).toBe('pass');
  expect((await scan(daily('() => 1'))).of('daily')).toBe('warn');
  expect((await scan(daily("'authored'"))).of('daily')).toBe('fail');
  const content = [{ day: '2026-03-01', content: 5 }];
  expect((await scan(daily("'authored'"), { content })).of('daily')).toBe('pass');
});

it('replays many moves in few sandbox runs', async () => {
  const long = game('');
  long['game.tsx'] = String(long['game.tsx']).replace('s.n >= 3', 's.n >= 100');
  const { rules: program } = await packGame(long, kit, box);
  let runs = 0;
  let most = 100;
  const rules = sandboxRules(
    {
      run(p, args) {
        runs++;
        if (Array.isArray(args[1]) && args[1].length > most) throw new ExecError('budget', 'Long');
        return box.run(p, args);
      },
    },
    program,
  );
  const start = await rules.call('start', config);
  const all = Array.from({ length: 100 }, () => moves[0]);
  runs = 0;
  const whole = await replayMoves(rules, start, all);
  expect(runs).toBeLessThan(10);
  expect(whole.played).toBe(100);
  expect(whole.match).toEqual((await replayMoves({ call: rules.call }, start, all)).match);

  most = 10;
  const part = await replayMoves(rules, start, [...all.slice(0, 40), { seat: 0, move: ['nope'] }]);
  expect(part).toMatchObject({ played: 40, match: { seq: 40 }, refused: 'Unknown move' });
});

it('runs a move and the answer to it in one sandbox run', async () => {
  const duel = game(
    "seats: 2, turn: (s) => s.n % 2, bot: (s, { random }) => ['inc', random.int(1, 9)],",
  );
  duel['game.tsx'] = String(duel['game.tsx'])
    .replace('inc(s) { s.n++; }', 'inc(s, k) { s.n++; s.c = k ?? 0; }')
    .replace('s.n >= 3', 's.n >= 5');
  const { rules: program } = await packGame(duel, kit, box);
  let runs = 0;
  let tight = false;
  const rules = sandboxRules(
    {
      run(p, args) {
        runs++;
        if (tight && args.length === 3) throw new ExecError('budget', 'Long');
        return box.run(p, args);
      },
    },
    program,
  );
  const start = await rules.call('start', {
    ...config,
    seats: [...config.seats, { name: 'Bo', bot: 'easy' }],
  });
  const round = async (given: typeof rules, match = start, bots = 0) => {
    const r = await prepareTurn(given, { match, move: { seat: 0, move: ['inc'] }, bots });
    const step = await r.call('move', { match, seat: 0, move: ['inc'] });
    if (!step.ok) throw new Error(step.reason);
    const move = (await r.call('bot', { match: { ...step.match }, seat: 1 }))!;
    const back = await r.call('move', { match: step.match, seat: 1, move });
    if (!back.ok) throw new Error(back.reason);
    return back.match;
  };
  const plain = await round(rules);
  runs = 0;
  expect(await round(rules, start, 1)).toEqual(plain);
  expect(runs).toBe(1);
  const tried = async (match: typeof start, name: string) =>
    (await prepareTurn(rules, { match, move: { seat: 0, move: [name] }, bots: 1 })).call('move', {
      match,
      seat: 0,
      move: [name],
    });
  expect(await tried(start, 'nope')).toMatchObject({ ok: false });
  const later = await round(rules, plain, 1);
  expect(later).toEqual(await round(rules, plain));
  expect(await tried(later, 'inc')).toMatchObject({ match: { result: { winners: [0] } } });
  tight = true;
  expect(await round(rules, start, 1)).toEqual(plain);
  runs = 0;
  expect(await round(rules, start, 1)).toEqual(plain);
  expect(runs).toBe(3);
});

it('warns about audio of its own', async () => {
  const with_ = (view: string) => ({
    ...game(),
    'game.tsx': (game()['game.tsx'] as string).replace('<p>hi</p>', view),
  });
  expect((await scan(game())).of('sound')).toBeUndefined();
  expect((await scan(with_('<audio />'))).of('sound')).toBe('warn');
  expect((await scan(with_('<p onClick={() => new AudioContext()} />'))).of('sound')).toBe('warn');
  expect((await scan(with_("<p onClick={() => new Audio('')} />"))).of('sound')).toBe('warn');
  const own =
    "bot: () => ['inc'], settings: { fx: { type: 'toggle', label: 'Sound effects', default: true } },";
  expect((await scan(game(own))).of('sound')).toBe('warn');
});
