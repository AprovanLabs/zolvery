import {
  defineMini,
  type MiniMove,
  type Move,
  miniGrid,
  miniHeads,
  miniHeld,
  miniIsAt,
  miniPlace,
  miniSteps,
  miniWordAnswer,
  type Steps,
} from 'zolvery';
import {
  crossed,
  dictionary,
  endOf,
  find,
  isPond,
  isTop,
  LIMIT,
  LONGEST,
  NEAR,
  type Path,
  SHORTEST,
  spell,
  TALL,
  trace,
  type Valley,
  valley,
  WIDE,
  walkerAt,
} from './valley';
import list from './words.txt';

const words = dictionary(list);
const up = (w: string) => w.toUpperCase();
const count = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;
const place = (i: number) => miniPlace(i, WIDE);

export default defineMini<Valley & Steps<Path>>({
  voiceOnly: true,
  accent: 'sky',
  view(s, { result, draft }) {
    const { letters, steps, par } = s;
    const at = walkerAt(s);
    const n = steps.length;
    const over = crossed(s);
    const walking = !result && !over && n < LIMIT;
    const held = walking ? miniHeld(draft) : '';
    const add = (p: Path): Move => ['step', [[n, [p]]]];
    const said = steps.map((p) => up(spell(letters, p)));
    const here = `${up(letters[at])} in ${place(at)}`;

    const moves: MiniMove[] = [];
    if (walking) {
      let sample = '';
      find(
        words.common,
        letters,
        NEAR[at],
        (_, w) => {
          sample = w;
          return true;
        },
        { left: 800 },
      );
      moves.push(
        miniWordAnswer<Path>({
          label: 'Spell a word',
          about: ['four to six touching letters from beside your walker'],
          hint: held ? `Say where ${up(held)} lands, like "row 2, column 3"` : undefined,
          min: SHORTEST,
          max: LONGEST,
          verbs: ['walk', 'trace'],
          rows: TALL,
          cols: WIDE,
          takes: ['side'],
          sides: { finish: 'up', goal: 'up' },
          hold: { draft },
          find(w) {
            const ways = trace(s, w);
            if (!ways.length) return `No letters from here spell ${up(w)}`;
            return words.has(w) ? ways : `${up(w)} isn't in the word list`;
          },
          fits: (p, w) =>
            miniIsAt(endOf(p), WIDE, w) && (!w.side || miniHeads(at, endOf(p), WIDE, w.side)),
          // Options share a start, so each is marked where it lands.
          result: (p, w, many) => ({
            move: add(p),
            targets: many ? [endOf(p)] : [at, ...p],
            travels: !many,
            a11y: {
              label: `Walk ${up(w)} to ${place(endOf(p))}`,
              ...(many ? { aliases: [place(endOf(p)), `to ${place(endOf(p))}`] } : {}),
              about: [`lands on ${up(letters[endOf(p)])}`, isTop(endOf(p)) && 'reaches the finish'],
              icon: 'move',
            },
          }),
          sample: sample || undefined,
        }),
      );
      if (held)
        moves.push({
          to: 'menu',
          label: 'Drop word',
          draft: {},
          quick: true,
          a11y: { label: `Drop ${up(held)}`, aliases: ['drop it', 'drop that'], icon: 'discard' },
        });
    }
    if (over && !result)
      moves.push({
        to: 'menu',
        label: 'Finish',
        move: ['finish'],
        a11y: {
          label: `Finish in ${count(n)}`,
          about: [`${n - par} over par`],
          aliases: ['finish', 'done', "i'm done"],
          icon: 'score',
        },
      });

    return {
      score: `${n}/${par}`,
      prompt: result
        ? `Crossed in ${count(n)}, par ${par}`
        : over
          ? `${n - par} over par. Finish, or undo and look for a shorter way`
          : n >= LIMIT
            ? 'That walk is too long. Undo a few words'
            : held
              ? `Say where ${up(held)} lands`
              : 'Say a word that starts beside your walker',
      a11y: {
        label: `${count(n)} taken, par ${par}. Your walker is on ${here}`,
        about: [
          !over && 'reach the top row by spelling words from beside your walker',
          n > 0 && `walked: ${said.slice(-8).join(', ')}`,
        ],
      },
      parts: [
        {
          a11y: 'Valley',
          ...miniGrid(TALL, WIDE, (i) => {
            if (isPond(letters, i)) return { a11y: `Pond, ${place(i)}` };
            const l = up(letters[i]);
            return {
              text: l,
              a11y: `${l}, ${place(i)}${i === at ? ', your walker' : ''}${isTop(i) ? ', finish' : ''}`,
            };
          }),
        },
      ],
      moves,
      ...(walking ? { draft: { name: 'word' } } : {}),
      cues: { path: { cells: valley.size, cols: WIDE } },
      news: s.hints && n ? [{ move: ['hint'], says: `Walked ${said[n - 1]} to ${here}` }] : [],
      ...(result
        ? {}
        : miniSteps(s, {
            says: {
              undo: { label: n ? `Undo ${said[n - 1]}` : 'Undo', about: ['takes back 1 word'] },
              hint: {
                label: 'Get a hint',
                icon: 'word',
                about: ['adds a word toward the top', 'counts as a hint'],
              },
            },
          })),
    };
  },
});
