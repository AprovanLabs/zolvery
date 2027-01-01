import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { bankAt, bankSize, contentAt, contentFor, isRight, PER_DAY } from './clues';
import { game } from './game';
import { advise, clueProblem, giveaway } from './words';

const sample = (word: string) => ({
  entry: { lines: ['A sly little line', 'A plainer little line'], reveal: word },
  secret: { word, also: [], clue: ['A sly little line', 'A plainer little line'] },
  group: word,
});
const three = [sample('anchor'), sample('kettle'), sample('violin')];
const clue = ['Nobody expects this one coming', 'You know exactly what it is'];

const judged = async (m: Awaited<ReturnType<typeof play>>) => ((await m.entries())[0] as any) ?? {};

it('hides the answer and the plain half until earned', async () => {
  const m = await play(game, { dealt: three });
  const seen = JSON.stringify(await m.view(0));
  expect(seen).not.toContain('anchor');
  expect(seen).not.toContain('plainer');
  expect(JSON.stringify(await m.view(null))).not.toContain('sly');
  await m.refused(['guess', 'cat']);
  await m.refused(['rate', 2]);
  await m.refused(['skip']);
  await m.move(['guess', 'zzzzzz']);
  const v = await m.view(0);
  expect(v.now!.clue).toHaveLength(2);
  expect(v.now!.first).toBe('a');
  expect(v.now!.answer).toBe('');
  await m.refused(['guess', 'zzzzzz']);
  await m.refused(['open']);
});

it('scores clues by how they were solved and rated', async () => {
  const m = await play(game, { dealt: three });
  await m.move(['guess', 'anchor']);
  await m.refused(['rate', 4]);
  await m.move(['rate', 2]);
  await m.move(['open']);
  await m.move(['guess', 'ketlte']);
  await m.move(['rate', 3]);
  await m.move(['pass']);
  await m.move(['rate', 1]);
  await m.refused(['write', { pick: 7, clue }]);
  await m.move(['write', { pick: 1, clue }]);
  expect(m.result!.label).toBe('Solved 2 of 3');
  const e = await judged(m);
  expect(e.judged).toEqual([2, 5, 0]);
  expect(e.entry.lines).toEqual(clue);
  expect(e.entry.preview).toBe(clue[0]);
  expect(e.entry.reveal.toLowerCase()).toBe(m.state.choices[1].word);
});

it('deals one player’s clue to another', async () => {
  const a = await play(game, { player: 'a' });
  await a.autoplay();
  const e = await judged(a);
  const b = await play(game, {
    player: 'b',
    day: '2026-01-02',
    dealt: [{ entry: e.entry, secret: e.secret, group: e.group }],
  });
  expect(b.state.rounds[0].example).toBe(false);
  expect((await b.view(0)).now!.clue).toEqual([e.secret.clue[0]]);
  await b.move(['open']);
  await b.move(['guess', e.secret.word]);
  await b.move(['rate', 2]);
  await b.autoplay();
  expect((await judged(b)).judged[0]).toBe(4);
});

it('gives players words of their own', async () => {
  const seen = new Set<string>();
  for (const player of ['a', 'b', 'c', 'd'])
    seen.add((await play(game, { player })).state.choices.map((c) => c.word).join());
  expect(seen.size).toBeGreaterThan(1);
});

it('lets a player skip writing and keep their judgments', async () => {
  const m = await play(game, { dealt: three });
  for (let i = 0; i < 3; i++) {
    await m.move(['pass']);
    await m.move(['rate', 3]);
  }
  await m.move(['skip']);
  const e = await judged(m);
  expect(e.entry).toBeNull();
  expect(e.judged).toEqual([2, 2, 2]);
});

it('ends a challenge after its one clue', async () => {
  const m = await play(game, { dealt: [three[0]], challenge: true, content: 'ignored' });
  await m.move(['guess', 'anchor']);
  expect(m.result!.winners).toEqual([0]);
  const v = await m.view(0);
  expect(v.now!.answer).toBe('anchor');
  expect(v.choices).toEqual([]);
  expect(v.now!.clue).toHaveLength(2);
  expect((await judged(m)).entry ?? null).toBeNull();

  const a = await play(game, { player: 'a' });
  await a.autoplay();
  const { entry, secret } = await judged(a);
  const shared = await play(game, {
    player: 'b',
    day: '2026-03-01',
    daily: false,
    dealt: [{ entry, secret }],
    challenge: true,
  });
  expect(shared.state.rounds).toHaveLength(1);
  expect(JSON.stringify(await shared.view(0))).not.toContain(secret.clue[1]);
  await shared.move(['guess', 'q'.repeat(secret.word.length)]);
  expect(shared.result).toBeFalsy();
  await shared.move(['guess', secret.word]);
  expect(shared.result!.label).toBe('Solved');
  await shared.refused(['write', { pick: 0, clue }]);

  const lost = await play(game, { dealt: [three[0]], challenge: true, content: 'ignored' });
  await lost.autoplay();
  expect(lost.result!.label).toBe('Stumped this time');
});

it('ends after judging when the player already entered', async () => {
  const m = await play(game, { dealt: three, entered: true });
  for (let i = 0; i < 3; i++) {
    await m.move(['pass']);
    await m.move(['rate', 3]);
  }
  expect(m.result!.label).toBe('Solved 0 of 3');
  const e = await judged(m);
  expect(e.entry).toBeNull();
  expect(e.judged).toEqual([2, 2, 2]);
});

it('copes with an empty deal and unreadable entries', async () => {
  const empty = await play({ ...game, boards: {} } as unknown as typeof game);
  expect((await empty.view(0)).choices).toHaveLength(3);
  await empty.autoplay();
  expect(empty.result!.label).toBe('Clue written');

  const gone = await play(game, { dealt: [], challenge: true });
  expect(gone.result!.label).toBe('No clue to solve');

  const odd = await play(game, { dealt: [{ entry: 'What am I?' }, three[0]] });
  expect(odd.state.rounds).toHaveLength(2);
  await odd.move(['guess', 'anchor']);
  await odd.move(['rate', 3]);
  await odd.autoplay();
  expect((await judged(odd)).judged.slice(0, 2)).toEqual([null, 3]);
});

it('keeps practice off the board and away from today', async () => {
  const m = await play(game, { daily: false });
  const today = await play(game);
  const words = contentFor(today.match.day).words.map((w) => w.word);
  expect(m.state.choices.some((c) => words.includes(c.word))).toBe(false);
  await m.autoplay();
  expect(m.state.house).toHaveLength(2);
  expect((await judged(m)).entry ?? null).toBeNull();
});

it('checks written clues and coaches the writer', () => {
  const p = { word: 'umbrella', also: [], obvious: ['rain'] };
  expect(clueProblem(['My umbrellas are here', clue[1]], p)).toContain('gives away');
  expect(giveaway('spell u m b r e l l a', p)).toBe('umbrella');
  expect(giveaway('a light house', { word: 'lighthouse', also: [] })).toBeTruthy();
  expect(clueProblem(['Too short', clue[1]], p)).toContain('at least');
  expect(clueProblem([clue[0], clue[0]], p)).toContain('different');
  expect(clueProblem('nope', p)).toBeTruthy();
  expect(advise(['Keeps the rain off', ''], p).tone).toBe('hold');
  expect(advise(['', ''], p).tone).toBeUndefined();
  expect(advise(clue, p).tone).toBe('good');
  expect(isRight('money', { word: 'honey', also: [] })).toBe(false);
  expect(isRight('hnoey', { word: 'honey', also: [] })).toBe(true);
});

it('reads uploaded content and refuses bad shapes', async () => {
  const m = await play(game, { content: { words: [{ word: 'gazebo' }] } });
  expect(m.state.choices[0].word).toBe('gazebo');
  await m.autoplay();
  expect((await judged(m)).secret.word).toBe('gazebo');
  await expect(play(game, { content: { words: ['gazebo'] } })).rejects.toThrow();
});

const PARTS = 24;
for (let part = 0; part < PARTS; part++)
  it(`has sound built-in clues, part ${part + 1}`, () => {
    for (let i = part; i < bankSize(); i += PARTS) {
      const c = bankAt(i);
      expect(clueProblem(c.clue, c), c.word).toBeNull();
      expect(advise(c.clue, c).tone, c.word).toBe('good');
    }
  });

it('never asks for a clue to a word just solved', () => {
  for (let d = 0; d < 40; d++) {
    const c = contentAt(d * 3);
    const words = new Set([...c.words, ...c.examples].map((w) => w.word));
    expect(words.size).toBe(c.words.length + c.examples.length);
  }
});

it('offers fresh words for at least 120 days', async () => {
  const m = await play(game);
  expect(m.manifest.daily!.distinct).toBeGreaterThanOrEqual(120);
  const seen = new Set<string>();
  for (let d = 0; d < 120; d++) for (const w of contentAt(d).words) seen.add(w.word);
  expect(seen.size).toBe(120 * PER_DAY);
});
