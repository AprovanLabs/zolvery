import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { expect, it } from 'vitest';
import { buildKit } from '../compile';
import { checkGame } from './index';

const src = fileURLToPath(new URL('..', import.meta.url));
const game = `
import { arena, Board, defineGame, EntryForm, readText, SceneView, sceneTrack, type Dealt } from 'zolvery';
const table = arena({ width: 200, height: 300, radius: 8, holes: [{ at: [100, 280], r: 20 }] });
const scene = (t: number[]) => ({ width: 200, height: 300, accent: 'sea' as const, time: 3,
  shapes: [{ circle: [100, 20, 8] as [number, number, number], fill: 'accent' as const, move: sceneTrack(t) }] });
interface S { dealt: Dealt[]; word: string; clue: string[] | null; scores: number[] }
export const game = defineGame({
  name: 'Riddle Test',
  description: 'Solve riddles and write one.',
  daily: { content: ({ day }) => ({ day }) },
  setup: ({ dealt, personal }): S => ({ dealt, word: personal.pick(['cat', 'dog']), clue: null, scores: [] }),
  moves: {
    rate(s, n: number) { s.scores.push(n); },
    write(s, t: string[]) { s.clue = t.map((x) => readText(x)); },
  },
  view: (s) => ({ left: s.dealt.length - s.scores.length, word: s.word }),
  end: (s) => (s.clue ? { winners: [0], label: 'Riddle sent' } : null),
  bot: (v) => (v.left ? ['rate', 2] : ['write', ['It purrs', 'A pet']]),
  boards: { today: {
    title: 'Riddles', period: 'day', when: (_, f) => f.daily,
    votes: { style: 'play', range: [1, 3], judging: { after: true } },
    entry: (s) => ({ lines: s.clue!, reveal: s.word, scene: scene(table.drop([100, 20]).track) }),
    prompt: () => 'Pets',
    examples: () => [{ entry: 'It barks', secret: 'dog' }, { entry: 'It meows', secret: 'cat' }],
    deal: { count: 2, secret: (s) => s.word, judge: (s) => s.scores },
  } },
});
export default function View({ move }) {
  return <Board accent="sea"><SceneView scene={scene([0, 0, 0])} />
    <EntryForm rows={2} meter advice={() => 'Write'} parts={[{ label: 'One' }, { label: 'Two' }]} onSend={(t) => move('write', t)} /></Board>;
}`;

it('checks a creative game in the sandbox', async () => {
  const r = await checkGame(
    {
      'game.tsx': game,
      'rules.md': 'Solve a riddle.',
      'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>',
    },
    await buildKit(src),
    await createSandbox(),
    { scan: { matches: 3 } },
  );
  expect(r.report.problems).toEqual([]);
});
