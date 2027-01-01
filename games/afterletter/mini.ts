import { defineMini, MINI_INPUT, type MiniPart, type MiniShape } from 'zolvery';
import {
  after,
  isVowel,
  LONGEST,
  POINTS,
  points,
  SHORTEST,
  TURNS,
  type Turn,
  total,
} from './words';

const up = (s: string) => s.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const said = (t: Turn) => (t.word ? `${up(t.word)} ${points(t.word)}` : 'skipped');

export default defineMini<{ rack: string; goal: number; turns: Turn[] }>({
  accent: 'sea',
  things: {
    skip: {
      icon: 'pass',
      about: ['scores nothing', 'moves every letter on one step'],
      aliases: ['cycle letters', 'shift all'],
    },
  },
  view({ rack, goal, turns }, { result }) {
    const score = total(turns);
    const last: Turn | undefined = turns[turns.length - 1];
    const left = TURNS - turns.length;
    const final = left === 1;
    const gap = score - goal;
    const bar = `${score}/${goal}`;
    const played = turns.length > 0 && `played: ${turns.map(said).join(', ')}`;

    if (result)
      return {
        score: bar,
        prompt:
          gap > 0
            ? `${pts(gap)} past the goal`
            : gap === 0
              ? 'Right on the goal'
              : `${pts(-gap)} short of the goal`,
        a11y: `${pts(score)} against a goal of ${goal}`,
        parts: [
          {
            a11y: 'Your words',
            scene: {
              width: 300,
              height: 150,
              accent: 'sea',
              shapes: turns.flatMap((t, i): MiniShape[] => {
                const x = (i % 2) * 152;
                const y = Math.floor(i / 2) * 52;
                return [
                  {
                    rect: [x + 1, y + 1, 146, 44, 12],
                    fill: t.word ? 'tint' : 'soft',
                    line: t.word ? 'ink' : 'faint',
                    width: 2,
                  },
                  {
                    text: t.word ? up(t.word) : 'Skipped',
                    at: [x + 58, y + 23],
                    size: 17,
                    fill: t.word ? 'ink' : 'muted',
                  },
                  { text: `+${points(t.word)}`, at: [x + 124, y + 23], size: 15, fill: 'deep' },
                ];
              }),
              spots: turns.map((t, i) => ({
                r: [(i % 2) * 152, Math.floor(i / 2) * 52, 148, 46] as [
                  number,
                  number,
                  number,
                  number,
                ],
                label: said(t),
                a11y: {
                  label: t.word ? `${t.word}, ${pts(points(t.word))}` : `Turn ${i + 1} skipped`,
                  value: points(t.word),
                },
              })),
            },
          },
        ],
      };

    const parts: MiniPart[] = [
      {
        a11y: 'Your letters',
        keys: {
          layout: 'rack',
          cols: 5,
          keys: [...rack].map((l) => ({
            key: up(l),
            sub: final ? undefined : `>${up(after(l))}`,
            tone: isVowel(l) ? ('accent' as const) : undefined,
            a11y: {
              label: up(l),
              about: [isVowel(l) && 'vowel', !final && `becomes ${up(after(l))} when used`],
            },
          })),
        },
      },
      {
        id: 'act',
        a11y: 'Actions',
        choices: {
          cols: 2,
          look: 'chips',
          items: [
            { id: 'skip', label: 'Skip' },
            { id: 'play', label: 'Play', main: true, a11y: 'Play the word' },
          ],
        },
      },
    ];
    const did = !last ? '' : last.word ? `${up(last.word)} +${points(last.word)}. ` : 'Skipped. ';
    return {
      score: bar,
      prompt: last
        ? `${did}${final ? 'Last word' : `${left} words left`}`
        : 'Spell a word. Used letters move on',
      a11y: {
        label: `Turn ${turns.length + 1} of ${TURNS}. ${pts(score)}, goal ${goal}`,
        about: [
          played,
          '3 to 7 letters score 2, 4, 7, 11, and 16 points',
          !final && 'each letter used moves on: A E I O U, or B C D F G H L M N P R S T',
        ],
      },
      parts,
      moves: [
        {
          enter: {
            length: LONGEST,
            min: SHORTEST,
            as: 'indexes',
            move: ['play', MINI_INPUT],
            submit: 'act:play',
            label: POINTS.map((p) => (p ? `Play +${p}` : 'Play')),
            a11y: {
              label: 'Spell a word',
              about: ['three to seven letters', !final && 'each letter used moves on one step'],
              icon: 'word',
            },
          },
        },
        { to: 'act:skip', move: ['skip'], a11y: { label: 'Skip this turn', thing: 'skip' } },
      ],
    };
  },
});
