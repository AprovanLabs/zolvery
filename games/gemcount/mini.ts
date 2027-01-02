import {
  defineMini,
  type MiniMove,
  type Move,
  miniSteps,
  miniWordAnswer,
  type Steps,
} from 'zolvery';
import {
  type Board,
  boardOf,
  caught,
  collected,
  dictionary,
  done,
  gemAt,
  gemCells,
  LONGEST,
  type Path,
  type Puzzle,
  problem,
  SHORTEST,
  spell,
  trace,
} from './gems';
import list from './words.txt';

const words = dictionary(list);
const up = (w: string) => w.toUpperCase();
const gems = (n: number) => `${n} ${n === 1 ? 'gem' : 'gems'}`;

/** Some common word that collects a gem, for tests. */
function someWord(s: Puzzle & Steps<Path>, left: number[]): string | undefined {
  const b: Board = boardOf(s.letters.length)!;
  const list = words.common;
  const top = Math.max(0, ...left.map((i) => gemAt(s.gems, i)));
  let work = 3000;
  const path: Path = [];
  const go = (i: number, w: string): string | undefined => {
    if (--work < 0 || path.includes(i)) return undefined;
    const word = w + s.letters[i];
    if (!list.begins(word)) return undefined;
    path.push(i);
    let got: string | undefined;
    if (list.has(word) && left.some((c) => gemAt(s.gems, c) === word.length && path.includes(c)))
      got = word;
    if (!got && word.length < top)
      for (const j of b.near[i]) {
        got = go(j, word);
        if (got) break;
      }
    path.pop();
    return got;
  };
  // Starts near a gem find one sooner.
  const starts = b.h.cells
    .slice()
    .sort((x, y) => b.h.distance(x, left[0]) - b.h.distance(y, left[0]));
  for (const i of starts) {
    const got = go(i, '');
    if (got) return got;
  }
  return undefined;
}

export default defineMini<Puzzle & Steps<Path>>({
  voiceOnly: true,
  accent: 'sea',
  view(s, { result }) {
    const b = boardOf(s.letters.length)!;
    const got = collected(s);
    const all = gemCells(s.gems);
    const left = all.filter((i) => !got[i]);
    const have = all.length - left.length;
    const n = s.steps.length;
    const add = (p: Path): Move => ['step', [[n, [p]]]];
    const gain = (p: Path, before = got) => caught(s.gems, p).filter((i) => !before[i]).length;
    const played = s.steps.map((p) => up(spell(s.letters, p)));

    const x = (i: number) => b.h.col(i) + b.h.row(i) / 2;
    const x0 = Math.min(...b.h.cells.map(x));
    const at = b.h.cells.map((i) => [x(i) - x0 + 0.5, b.h.row(i) * 0.87 + 0.5] as const);
    const parts = [
      {
        a11y: 'Letters',
        track: {
          places: {
            width: Math.max(...at.map((p) => p[0])) + 0.5,
            height: Math.max(...at.map((p) => p[1])) + 0.5,
            at,
          },
          upright: true,
          cells: b.h.cells.map((i) => {
            const g = gemAt(s.gems, i);
            const l = up(s.letters[i]);
            return {
              text: l,
              a11y: `${l}, row ${b.h.row(i) + 1}${g ? `, gem ${g}${got[i] ? ' collected' : ''}` : ''}`,
            };
          }),
        },
      },
    ];

    const over = !!result || done(s);
    const moves: MiniMove[] = [];
    if (!over) {
      const sample = someWord(s, left);
      moves.push(
        miniWordAnswer<Path>({
          label: 'Spell a word',
          about: ['four to seven touching letters', 'collects gems numbered with its length'],
          min: SHORTEST,
          max: LONGEST,
          verbs: ['collect', 'trace'],
          // The same path a typed word takes.
          find(w) {
            const p = trace(s, w);
            if (!p) return `No touching letters spell ${up(w)}`;
            return problem(words, s, p) || [p];
          },
          result(p, w) {
            const k = gain(p);
            return {
              move: add(p),
              targets: p,
              a11y: {
                label: `Spell ${up(w)} for ${gems(k)}`,
                about: [`${w.length} letters`],
                icon: 'word',
              },
            };
          },
          sample,
        }),
      );
    }

    const last = n ? s.steps[n - 1] : null;
    const lastGain = last ? gain(last, collected({ ...s, steps: s.steps.slice(0, -1) })) : 0;
    const needs = left.map((i) => s.gems[i]).sort();
    return {
      score: `${have}/${all.length}`,
      prompt: over
        ? `${n} ${n === 1 ? 'word' : 'words'}, par ${s.par}`
        : 'Say a word to collect gems of its length',
      a11y: {
        label: `${have} of ${all.length} gems collected. ${n} ${n === 1 ? 'word' : 'words'} used, par ${s.par}`,
        about: [
          needs.length > 0 && `gems left need words of ${needs.join(', ')} letters`,
          n > 0 && `played: ${played.slice(-8).join(', ')}`,
        ],
      },
      parts,
      moves,
      cues: { path: { cells: b.size } },
      news:
        s.hints && last
          ? [{ move: ['hint'], says: `${played[n - 1]} collected ${gems(lastGain)}` }]
          : [],
      ...(over
        ? {}
        : miniSteps(s, {
            says: {
              undo: { label: n ? `Undo ${played[n - 1]}` : 'Undo', about: ['takes back 1 word'] },
              hint: {
                label: 'Get a hint',
                icon: 'word',
                about: ['adds the word that collects the most gems', 'counts as a hint'],
              },
            },
          })),
    };
  },
});
