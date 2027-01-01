import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { afterEach, expect, it, vi } from 'vitest';
import { buildKit, type GameSource } from 'zolvery/compile';
import { checkGame } from 'zolvery/maker';
import { type AssistJob, isRunning, metaProblem, type SourceFiles } from 'zolvery/platform';
import { templateFor } from 'zolvery/templates';
import discovery from '../discovery';
import { DISCOVERY } from '../discovery/service';
import { arena } from '../matches/testing';
import { fakePublishing, PASSED } from '../publish/testing';
import stats from '../stats';
import usage from '../usage';
import { assistFeature } from '.';
import { autoSummary, guessMeta, withAuto, withoutAuto } from './defaults';

const dice = templateFor('dice')!.files as Record<string, string>;
const view = (props: string, params = '{ state }') => ({
  'game.tsx': `export default function View(${params}: ViewProps<typeof game>) {
  return <Board><Seats ${props} /></Board>;
}`,
});

it('writes a summary from the scores the view shows', () => {
  expect(autoSummary(dice)).toContain('view?.scores');
  expect(autoSummary(dice)).toContain("unit: 'points'");
  const counted = autoSummary(
    view(
      `compact scores={state.counts} notes={state.counts.map((n) => (n === 1 ? 'Last card!' : 'cards'))}`,
    ),
  );
  expect(counted).toContain('view?.counts');
  expect(counted).toContain("unit: 'cards'");
  const goal = autoSummary(
    view(`scores={s.score.map((n) => \`\${n}/\${GOAL}\`)}`, '{ state: s, me }'),
  );
  expect(goal).toContain('view?.score;');
  expect(autoSummary(view('scores={[state.won[0], state.won[1]]} label="Tricks won"'))).toContain(
    "unit: 'tricks won'",
  );
  expect(autoSummary(view('scores={state.won} notes={notes}'))).not.toContain('unit');
  expect(autoSummary(view('scores={state.hands.map((h) => h.length)}'))).toBeNull();
  expect(autoSummary(view('scores={won}'))).toBeNull();
  expect(autoSummary(view(''))).toBeNull();
  expect(
    autoSummary({ 'game.tsx': `${dice['game.tsx']}\nconst x = { realtime: {} };` }),
  ).toBeNull();
});

it('keeps its own summary in step and leaves others alone', () => {
  const made = withAuto(dice, {}, true);
  expect(made['summary.ts']).toBeDefined();
  expect(withoutAuto(made)).toEqual(dice);
  const moved = { ...dice, 'game.tsx': dice['game.tsx'].replace('state.scores', 'state.points') };
  expect(withAuto(moved, made, false)['summary.ts']).toContain('view?.points');
  expect(withAuto({ 'game.tsx': 'x' }, made, false)).toEqual({ 'game.tsx': 'x' });
  expect(withAuto(dice, dice, false)).toBe(dice);
  const own = { ...dice, 'summary.ts': 'mine' };
  expect(withAuto(own, {}, true)).toBe(own);
  expect(withoutAuto(own)).toBe(own);
});

it('writes a summary that passes the checks', async () => {
  const kit = await buildKit(
    fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url)),
  );
  const box = await createSandbox();
  const r = await checkGame(withAuto(dice, {}, true) as GameSource, kit, box);
  expect(r.report.problems).toEqual([]);
  expect(r.report.ok).toBe(true);
});

it('guesses a listing', () => {
  const game = (imports: string, def: string, rules: string): SourceFiles => ({
    'game.tsx': `import { defineGame, ${imports} } from 'zolvery';\nexport const game = defineGame({ name: 'T', ${def} });`,
    'rules.md': rules,
  });
  const cases: [SourceFiles, string, object][] = [
    [dice, 'A dice game', { category: 'dice' }],
    [
      game('Hand, deck, CardTable', 'seats: 4', 'Follow suit. The highest card wins the trick.'),
      'A trick-taking card game',
      { category: 'cards', tags: ['trick-taking'] },
    ],
    [
      game('wordList, Keypad', 'daily: {}', 'Guess the hidden word in six tries.'),
      'A daily word game',
      { category: 'word', tags: ['word-guessing'], length: 'quick' },
    ],
    [
      game('sheetPuzzle, Grid', 'daily: {}', 'Each row and column holds every digit once.'),
      'A cozy sudoku puzzle',
      { category: 'logic', tags: ['grid-logic', 'relaxing'] },
    ],
    [
      game('useRealtime, Playfield', 'realtime: {}', 'Dodge the falling rocks.'),
      'An arcade game',
      { category: 'sports', tags: ['arcade'] },
    ],
    [
      game('hiddenRoles, Council', 'seats: [4, 8]', 'Find the traitor.'),
      'A spy game',
      { category: 'party', tags: ['social-deduction'] },
    ],
    [
      game('Grid, Token', 'seats: 2', 'Get four in a row to win.'),
      'Connect four',
      { category: 'board', tags: ['in-a-row'] },
    ],
  ];
  for (const [files, idea, want] of cases) {
    const got = guessMeta(files, idea);
    expect(got, idea).toMatchObject(want);
    expect(metaProblem(got)).toBeNull();
  }
  expect(guessMeta(game('Board', '', 'Tap it.'), 'Something')).toEqual({});
});

let s: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

it('adds both to a new game and keeps the summary from the model', async () => {
  const pub = fakePublishing();
  const answers: string[] = [];
  const seen: string[] = [];
  s = await arena(
    {},
    [],
    [
      pub.feature,
      stats,
      usage,
      discovery,
      assistFeature({
        model: 'test',
        quote: () => 10_000,
        async complete(r) {
          seen.push(r.turns[0].text);
          return { text: answers.shift() ?? 'Nothing.', cost: 100, truncated: false };
        },
      }),
    ],
  );
  const maker = s.as('maker');
  const run = async (path: string, body: object): Promise<AssistJob> => {
    const r = await maker(path, body);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return vi.waitFor(async () => {
      const j = (await maker(`/assist/jobs/${r.body.id}`)).body;
      if (isRunning(j)) throw new Error('running');
      return j;
    });
  };
  const whole = `SUMMARY: Made.\n${Object.entries(dice)
    .map(([p, f]) => `<<<WRITE ${p}\n${f.trimEnd()}\n>>>END`)
    .join('\n')}`;
  answers.push(whole);
  const made = await run('/assist/games', { prompt: 'A dice game' });
  expect(made.changes!.map((c) => c.path)).toContain('summary.ts');
  const found = s.app.services.get(DISCOVERY);
  expect((await found.get(made.game))!.proposed).toMatchObject({ category: 'dice' });
  await found.suggest(made.game, { category: 'word' });
  expect((await found.get(made.game))!.proposed).toMatchObject({ category: 'dice' });

  answers.push(
    'SUMMARY: Moved.\n<<<EDIT game.tsx\nscores={state.scores}\n=======\nscores={state.totals}\n>>>END',
  );
  const next = await run(`/assist/games/${made.game}`, { prompt: 'Move', seq: made.seq });
  expect(seen.at(-1)).not.toContain('summary.ts');
  expect(next.changes!.find((c) => c.path === 'summary.ts')?.after).toContain('view?.totals');

  pub.check = async (f) =>
    f['summary.ts']
      ? { ...PASSED, ok: false, problems: [{ message: 'Bad', file: 'summary.ts' }] }
      : PASSED;
  answers.push(whole);
  const plain = await run('/assist/games', { prompt: 'A dice game' });
  expect(plain.status).toBe('done');
  expect(plain.changes!.map((c) => c.path)).not.toContain('summary.ts');

  // A new game survives a mini view that its repair didn't fix.
  pub.check = async (f) =>
    f['mini.ts']
      ? { ...PASSED, ok: false, problems: [{ message: 'Bad', file: 'mini.ts' }] }
      : PASSED;
  const extra = '<<<WRITE mini.ts\nexport default 1;\n>>>END';
  answers.push(`${whole}\n${extra}`, extra.replace('1', '2'));
  const kept = await run('/assist/games', { prompt: 'A dice game with mini mode' });
  expect(kept.status).toBe('done');
  expect(kept.summary).toContain('left out mini mode');
  expect(kept.changes!.map((c) => c.path)).not.toContain('mini.ts');
  answers.push(`SUMMARY: Added.\n${extra}`, extra.replace('1', '2'));
  const only = await run(`/assist/games/${kept.game}`, { prompt: 'Add mini mode', seq: kept.seq });
  expect(only.status).toBe('failed');
});
